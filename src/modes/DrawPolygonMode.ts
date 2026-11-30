import type { DraftCapableMode } from './Mode';
import type { NormalizedInputEvent } from '../types/input';
import type { LibreDrawFeature, Position } from '../types/features';
import { CreateAction } from '../types/features';
import {
  wouldNewVertexCauseIntersection,
  wouldClosingCauseIntersection,
} from '../validation/intersection';
import { cloneFeature } from '../utils/featureSnapshot';
import type { ModeContext } from '../core/ModeContext';
import { findSnapTarget } from '../utils/snap';
import { createFeatureId } from '../utils/id';
import { LONG_PRESS_MS, clickTolerance, pointerTravel } from '../input/gestures';
import { findDraftVertexTarget, finishRadius, type DraftVertexTarget } from './draftVertexTarget';
import { roundingRejection } from '../validation/geojson';

/**
 * Minimum number of vertices required to form a polygon.
 */
const MIN_VERTICES = 3;

/**
 * Options for a {@link DrawPolygonMode} used as the drafting part of
 * another mode.
 */
export interface DrawPolygonModeOptions {
  /**
   * Called with the closed ring instead of creating a feature when the
   * draft is finished. Its result becomes the result of the finish
   * (`finishDrawing()`); the draft is cleared either way.
   */
  onComplete?: (ring: Position[]) => boolean;
}

/**
 * Drawing mode for creating new polygons.
 *
 * Each **click or tap** — a pointer down followed by a pointer up that has
 * not travelled beyond the per-input-type tolerance — places a vertex. The
 * polygon is finalized when:
 * - The user clicks or taps on the first vertex or on the last placed vertex
 *   (with at least 3 vertices), or
 * - `finishDrawing()` is called programmatically.
 *
 * Finishing is position-based rather than timing-based: a double click at a
 * new location places one vertex and then lands on it, so it finishes too,
 * while two slow taps on the same spot finish instead of stacking vertices.
 *
 * Nothing is placed on pointer down, so a long press — which TouchInput
 * reports as a pointer down, a late pointer up and then the long press —
 * only ever removes the last vertex (undo last point), wherever the finger
 * lands. Escape or `cancelDrawing()` cancels the entire drawing.
 */
export class DrawPolygonMode implements DraftCapableMode {
  private vertices: Position[] = [];
  private isActive = false;
  private context: ModeContext;

  /**
   * Where and when the current pointer interaction started, and whether it
   * started on a draft vertex (the finish gesture), or `null` when no
   * pointer is down. Used to tell a click/tap from a drag or a long press.
   */
  private pointerDown: {
    point: { x: number; y: number };
    time: number;
    draftTarget: DraftVertexTarget | null;
  } | null = null;

  /** Set once the pointer has travelled beyond the click/tap tolerance. */
  private isDragging = false;

  private onComplete: ((ring: Position[]) => boolean) | undefined;

  constructor(context: ModeContext, options: DrawPolygonModeOptions = {}) {
    this.context = context;
    this.onComplete = options.onComplete;
  }

  mapInteractions(): { dragPan: boolean; doubleClickZoom: boolean } {
    return {
      dragPan: false,
      doubleClickZoom: false,
    };
  }

  activate(): void {
    this.isActive = true;
    this.vertices = [];
    this.resetPointer();
  }

  deactivate(): void {
    this.isActive = false;
    this.vertices = [];
    this.resetPointer();
    this.context.render.clearPreview();
    this.context.render.clearVertices();
    this.context.render.clearSnapIndicator();
    // Notify listeners regardless of prior state so UIs can reset on exit.
    this.context.events.emit('draftchange', { vertexCount: 0 });
  }

  onPointerDown(event: NormalizedInputEvent): void {
    if (!this.isActive) return;

    // Vertices are placed on pointer up. Whether this press started on the
    // first or last draft vertex is decided here, at the press position,
    // so a wobble before release cannot turn a finish into a new vertex.
    this.pointerDown = {
      point: event.point,
      time: Date.now(),
      draftTarget: this.findDraftTarget(event),
    };
    this.isDragging = false;
  }

  onPointerMove(event: NormalizedInputEvent): void {
    if (!this.isActive) return;

    if (this.pointerDown !== null) {
      // The pointer is held down: this is a drag, not a hover. Leave the
      // preview and the snap indicator where they are.
      if (pointerTravel(this.pointerDown.point, event.point) > clickTolerance(event.inputType)) {
        this.isDragging = true;
      }
      return;
    }

    if (this.vertices.length === 0) {
      // Nothing to preview yet, but the first click snaps too, so show
      // where it would land.
      this.applySnap(event.lngLat);
      return;
    }

    // A draft vertex under the pointer takes priority over store snapping.
    const draftTarget = this.findDraftTarget(event);
    if (draftTarget) {
      this.context.render.renderSnapIndicator(draftTarget.position);
      this.context.render.renderPreview(this.buildPreviewCoordinates(draftTarget.position), {
        fill: true,
      });
      return;
    }

    // Apply snap and show/hide indicator
    const snapTarget = this.findSnap(event.lngLat);
    if (snapTarget) {
      this.context.render.renderSnapIndicator(snapTarget.position);
      const snappedPos: Position = snapTarget.position;
      const previewCoords = this.buildPreviewCoordinates(snappedPos);
      this.context.render.renderPreview(previewCoords, { fill: true });
    } else {
      this.context.render.clearSnapIndicator();
      this.updatePreview(event);
    }
  }

  onPointerUp(event: NormalizedInputEvent): void {
    if (!this.isActive) return;

    const down = this.pointerDown;
    const wasDragging = this.isDragging;
    this.resetPointer();

    if (down === null) return;
    // The pointer moved: a drag is neither a vertex nor a finish.
    if (wasDragging || pointerTravel(down.point, event.point) > clickTolerance(event.inputType)) {
      return;
    }
    // TouchInput fires pointer up right before a long press; that release
    // belongs to the long press (undo last point), not to a tap.
    if (event.inputType === 'touch' && Date.now() - down.time >= LONG_PRESS_MS) return;

    if (down.draftTarget) {
      // Landing on the first or last draft vertex is the finish gesture.
      // Never place a vertex there, even when the draft is too short to
      // finish: a duplicate or a spike back onto the start is never wanted.
      this.tryFinalize();
      return;
    }

    this.placeVertex(event);
  }

  onDoubleClick(event: NormalizedInputEvent): void {
    if (!this.isActive) return;

    // Finishing is handled by the second click landing on the vertex the
    // first click placed (see onPointerDown / onPointerUp). Only keep the
    // map from handling the double click.
    event.originalEvent.preventDefault();
    event.originalEvent.stopPropagation();
  }

  onLongPress(_event: NormalizedInputEvent): void {
    if (!this.isActive) return;
    this.resetPointer();
    this.undoLastVertex();
  }

  onKeyDown(key: string, _event: KeyboardEvent): void {
    if (!this.isActive) return;

    if (key === 'Escape') {
      this.cancelDrawing();
    }
  }

  /**
   * Finalize the current draft into a polygon feature.
   */
  finishDrawing(): boolean {
    if (!this.isActive) return false;
    return this.tryFinalize();
  }

  /**
   * Discard the current draft. Mode remains active.
   */
  cancelDrawing(): void {
    if (!this.isActive) return;
    this.vertices = [];
    this.resetPointer();
    this.context.render.clearPreview();
    this.context.render.clearVertices();
    this.context.render.clearSnapIndicator();
    this.emitDraftChange();
  }

  /**
   * @returns The number of vertices in the current draft (0 when inactive).
   */
  getDraftVertexCount(): number {
    return this.isActive ? this.vertices.length : 0;
  }

  /**
   * Remove the last placed vertex (undo last point).
   * @returns `true` when a vertex was removed.
   */
  undoLastVertex(): boolean {
    if (!this.isActive || this.vertices.length === 0) return false;
    this.vertices.pop();
    // The indicator may point at the vertex just removed.
    this.context.render.clearSnapIndicator();
    if (this.vertices.length === 0) {
      this.context.render.clearPreview();
    } else {
      this.context.render.renderPreview(this.buildPreviewCoordinates(), { fill: true });
    }
    this.renderDraftVertices();
    this.emitDraftChange();
    return true;
  }

  /**
   * @returns Whether the draft meets the conditions {@link finishDrawing} checks.
   */
  canFinishDrawing(): boolean {
    return (
      this.isActive &&
      this.vertices.length >= MIN_VERTICES &&
      !wouldClosingCauseIntersection(this.vertices)
    );
  }

  /**
   * Place a vertex at the (possibly snapped) position of a click or tap.
   * Refused with an `editrejected` event when the new edge would cross an
   * existing one.
   */
  private placeVertex(event: NormalizedInputEvent): void {
    const snappedPos = this.applySnap(event.lngLat);
    const newVertex: Position = [snappedPos.lng, snappedPos.lat];

    if (wouldNewVertexCauseIntersection(this.vertices, newVertex)) {
      this.context.events.emit('editrejected', {
        action: 'add-vertex',
        reason: 'self-intersection',
      });
      return;
    }

    this.vertices.push(newVertex);
    const previewCoords = this.buildPreviewCoordinates(newVertex);
    this.context.render.renderPreview(previewCoords, { fill: true });
    this.renderDraftVertices();
    this.emitDraftChange();
  }

  /**
   * Forget the current pointer interaction.
   */
  private resetPointer(): void {
    this.pointerDown = null;
    this.isDragging = false;
  }

  /**
   * Build the preview coordinate ring for rendering,
   * including cursor position if available.
   */
  private buildPreviewCoordinates(cursorPos?: Position): Position[] {
    const coords = [...this.vertices];
    if (cursorPos) {
      coords.push(cursorPos);
    }
    // Close the ring for preview
    if (coords.length > 0) {
      coords.push([...coords[0]] as Position);
    }
    return coords;
  }

  /**
   * Update the preview rendering with the current cursor position.
   */
  private updatePreview(event: NormalizedInputEvent): void {
    const cursorPos: Position = [event.lngLat.lng, event.lngLat.lat];
    const previewCoords = this.buildPreviewCoordinates(cursorPos);
    this.context.render.renderPreview(previewCoords, { fill: true });
  }

  /**
   * Attempt to finalize the current draft.
   * @returns `true` when a feature was created (or the `onComplete` hook
   *   succeeded), `false` on validation failure.
   */
  private tryFinalize(): boolean {
    if (this.vertices.length < MIN_VERTICES) return false;
    if (wouldClosingCauseIntersection(this.vertices)) {
      this.context.events.emit('editrejected', { action: 'close', reason: 'self-intersection' });
      return false;
    }

    // Close the ring
    const ring: Position[] = [...this.vertices, [...this.vertices[0]] as Position];

    let completed = true;
    if (this.onComplete) {
      completed = this.onComplete(ring);
    } else if (!this.createFeature(ring)) {
      return false;
    }

    // Reset state for next drawing and notify listeners.
    this.vertices = [];
    this.resetPointer();
    this.context.render.clearPreview();
    this.context.render.clearVertices();
    this.context.render.clearSnapIndicator();
    this.emitDraftChange();
    return completed;
  }

  /**
   * Add a polygon feature with the given closed ring, rounded, as one
   * history step. When rounding alone makes the ring invalid, nothing is
   * added, the close is reported as refused, and the draft stays.
   * @returns Whether the feature was added.
   */
  private createFeature(ring: Position[]): boolean {
    const feature: LibreDrawFeature = {
      id: createFeatureId(),
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
      properties: {},
    };
    const rejection = roundingRejection(feature, this.context.round);
    if (rejection) {
      this.context.events.emit('editrejected', { action: 'close', reason: rejection.reason });
      return false;
    }

    const stored = this.context.store.add(this.context.round.feature(feature));
    const action = new CreateAction(stored);
    this.context.history.push(action);
    this.context.events.emit('create', { feature: cloneFeature(stored) });
    this.context.render.renderFeatures();
    return true;
  }

  /**
   * Render the placed vertices as dots. Each click or tap gets visible
   * feedback of its own, which is the only feedback on touch: there is no
   * hover to drive the rubber-band preview.
   */
  private renderDraftVertices(): void {
    if (this.vertices.length === 0) {
      this.context.render.clearVertices();
      return;
    }
    this.context.render.renderVertices(this.vertices, []);
  }

  /**
   * Emit a draftchange event reflecting the current vertex count.
   */
  private emitDraftChange(): void {
    this.context.events.emit('draftchange', {
      vertexCount: this.vertices.length,
    });
  }

  /**
   * Find the first or last draft vertex under the pointer. Uses the raw
   * pointer position and works regardless of the snap `enabled` flag; only
   * the snap threshold feeds the radius.
   */
  private findDraftTarget(event: NormalizedInputEvent): DraftVertexTarget | null {
    const radius = finishRadius(event.inputType, this.context.getSnapConfig().threshold);
    return findDraftVertexTarget(event.point, this.vertices, this.context.getScreenPoint, radius, {
      includeFirst: true,
    });
  }

  /**
   * Find a snap target for the given position.
   */
  private findSnap(lngLat: { lng: number; lat: number }): ReturnType<typeof findSnapTarget> {
    const snapConfig = this.context.getSnapConfig();
    if (!snapConfig.enabled) return null;

    return findSnapTarget(lngLat, this.context.store.getAll(), this.context.getScreenPoint, {
      threshold: snapConfig.threshold ?? 10,
      viewportBounds: this.context.getViewportBounds(),
    });
  }

  /**
   * Apply snap to a position and return the (possibly snapped) geographic coordinates.
   */
  private applySnap(lngLat: { lng: number; lat: number }): { lng: number; lat: number } {
    const snapTarget = this.findSnap(lngLat);
    if (snapTarget) {
      this.context.render.renderSnapIndicator(snapTarget.position);
      return { lng: snapTarget.position[0], lat: snapTarget.position[1] };
    }
    this.context.render.clearSnapIndicator();
    return lngLat;
  }
}
