import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { point as turfPoint } from '@turf/helpers';
import type { Mode } from './Mode';
import type { ModeContext } from '../core/ModeContext';
import type { LibreDrawFeature, PolygonGeometry, Position } from '../types/features';
import type { NormalizedInputEvent } from '../types/input';
import type { EdgeRef, SetbackOperation } from '../types/operations';
import { computeEdgeBand } from '../operations/edgeBand';
import { setback } from '../operations/setback';
import { split } from '../operations/split';
import { getVertices } from '../utils/geometry';
import { computeEdgeOffsetLine, findNearestEdge } from '../utils/setback';

type SetbackState = 'idle' | 'selecting-edge' | 'previewing';

const HIT_THRESHOLD_MOUSE_PX = 18;
const HIT_THRESHOLD_TOUCH_PX = 24;
// Expand edge hit area when clicking slightly outside polygon in preview state.
const OUTSIDE_EDGE_HIT_BONUS_PX = 12;
const DEFAULT_SETBACK_DISTANCE_METERS = 10;

/**
 * Mode for edge setback operation.
 */
export class SetbackMode implements Mode {
  private context: ModeContext;
  private isActive = false;
  private state: SetbackState = 'idle';
  private selectedEdgeIndex = -1;
  /** Which operation runs at the previewed line; kept across activations. */
  operation: SetbackOperation = 'setback';
  /** The area to cut in square meters; `undefined` while the distance applies. */
  area: number | undefined;

  constructor(context: ModeContext) {
    this.context = context;
  }

  private get selectedFeatureId(): string | null {
    return this.context.selection.getSingleId() ?? null;
  }

  /**
   * The shared selection was cleared from outside (public API, a deleted
   * feature): abandon the half-finished operation on the old target.
   */
  onSelectionChange(selectedIds: string[]): void {
    if (selectedIds.length === 0 && this.state !== 'idle') {
      this.resetInteractionState(false);
    }
  }

  mapInteractions(): { dragPan: boolean; doubleClickZoom: boolean } {
    return {
      dragPan: false,
      doubleClickZoom: false,
    };
  }

  activate(): void {
    this.isActive = true;
    this.resetInteractionState(false);
  }

  deactivate(): void {
    this.isActive = false;
    this.resetInteractionState(true);
  }

  onPointerDown(event: NormalizedInputEvent): void {
    if (!this.isActive) return;

    if (this.state === 'idle') {
      this.handlePolygonSelection(event);
      return;
    }

    if (this.state === 'selecting-edge') {
      this.handleEdgeSelection(event);
      return;
    }

    if (this.state === 'previewing') {
      this.handlePreviewingClick(event);
    }
  }

  /** @returns The polygon a click would pick as the target, while none is picked. */
  hoverTarget(event: NormalizedInputEvent): string | undefined {
    if (!this.isActive || this.state !== 'idle') return undefined;
    return this.hitTest([event.lngLat.lng, event.lngLat.lat])?.id;
  }

  onPointerMove(event: NormalizedInputEvent): void {
    if (!this.isActive) return;

    if (this.state === 'selecting-edge') {
      this.updateHoveredEdgeHighlight(event);
    }
  }

  onPointerUp(_event: NormalizedInputEvent): void {
    // No-op
  }

  onDoubleClick(_event: NormalizedInputEvent): void {
    // No-op
  }

  onLongPress(_event: NormalizedInputEvent): void {
    // No-op
  }

  onKeyDown(key: string, _event: KeyboardEvent): void {
    if (!this.isActive) return;

    if (key === 'Escape') {
      this.resetInteractionState(true);
      return;
    }

    if (key === 'Enter') {
      this.executeSetback();
    }
  }

  /**
   * The edge picked on the map, while the mode previews it.
   * @returns The edge of the selected polygon (outer ring), or `undefined`
   *   before an edge is picked and after the setback runs or is cancelled.
   */
  getSelectedEdge(): EdgeRef | undefined {
    if (!this.isActive || this.state !== 'previewing' || this.selectedEdgeIndex < 0) {
      return undefined;
    }
    return { index: this.selectedEdgeIndex };
  }

  /**
   * Called by UI when setback distance changes.
   */
  onDistanceChange(distance: number): void {
    this.area = undefined;
    if (!this.isActive || this.state !== 'previewing') return;
    this.updateOffsetPreview(distance);
  }

  /**
   * Called by UI when the area changes. It replaces the distance until the
   * distance changes again.
   */
  onAreaChange(area: number): void {
    this.area = area;
    if (!this.isActive || this.state !== 'previewing') return;
    this.updateOffsetPreview();
  }

  /**
   * Run the chosen operation with the given distance.
   */
  executeFromUi(distance: number): void {
    this.area = undefined;
    this.executeSetback(distance);
  }

  /**
   * Run the chosen operation with the given area.
   */
  executeAreaFromUi(area: number): void {
    this.area = area;
    this.executeSetback();
  }

  /** Select the target polygon at the pointer location and enter edge-selection state. */
  private handlePolygonSelection(event: NormalizedInputEvent): void {
    const hit = this.hitTest([event.lngLat.lng, event.lngLat.lat]);
    if (!hit) {
      this.resetInteractionState(true);
      return;
    }

    this.selectFeature(hit.id);
    this.state = 'selecting-edge';
  }

  /** Choose an edge under the pointer and switch to previewing state. */
  private handleEdgeSelection(event: NormalizedInputEvent): void {
    const feature = this.getSelectedFeature();
    if (!feature) {
      this.resetInteractionState(true);
      return;
    }

    const vertices = getVertices(feature);
    const threshold = this.getThreshold(event);
    const hit = findNearestEdge(vertices, event.point, threshold, this.context.getScreenPoint);

    if (!hit) return;

    this.selectedEdgeIndex = hit.edgeIndex;
    this.state = 'previewing';

    this.renderSelectedEdgeHighlight(feature, this.selectedEdgeIndex);
    this.updateOffsetPreview();
  }

  /** Update hovered edge highlight while waiting for edge selection. */
  private updateHoveredEdgeHighlight(event: NormalizedInputEvent): void {
    const feature = this.getSelectedFeature();
    if (!feature) return;

    const vertices = getVertices(feature);
    const threshold = this.getThreshold(event);
    const hit = findNearestEdge(vertices, event.point, threshold, this.context.getScreenPoint);

    if (!hit) {
      this.context.render.clearEdgeHighlight();
      return;
    }

    this.renderSelectedEdgeHighlight(feature, hit.edgeIndex);
  }

  /** Handle clicks in previewing state (edge switch or outside-click reset). */
  private handlePreviewingClick(event: NormalizedInputEvent): void {
    const feature = this.getSelectedFeature();
    if (!feature) {
      this.resetInteractionState(true);
      return;
    }

    const vertices = getVertices(feature);
    const clickPoint = turfPoint([event.lngLat.lng, event.lngLat.lat]);
    const insidePolygon = booleanPointInPolygon(clickPoint, feature.geometry as PolygonGeometry);
    const threshold = this.getThreshold(event) + (insidePolygon ? 0 : OUTSIDE_EDGE_HIT_BONUS_PX);

    const hit = findNearestEdge(vertices, event.point, threshold, this.context.getScreenPoint);
    if (hit) {
      this.selectedEdgeIndex = hit.edgeIndex;
      this.renderSelectedEdgeHighlight(feature, this.selectedEdgeIndex);
      this.updateOffsetPreview();
      return;
    }

    if (!insidePolygon) {
      this.resetInteractionState(true);
      return;
    }
  }

  /**
   * Render the offset preview line using the area, or the current or
   * overridden setback distance. No line is shown for an area that cannot
   * be cut.
   */
  private updateOffsetPreview(distanceOverride?: number): void {
    const feature = this.getSelectedFeature();
    if (!feature || this.selectedEdgeIndex < 0) return;

    let distance = distanceOverride ?? this.getSetbackDistance();
    if (this.area !== undefined) {
      const edge = { index: this.selectedEdgeIndex };
      const divided = computeEdgeBand(this.context, feature.id, edge, { area: this.area });
      if (divided.type !== 'success') {
        this.context.render.clearPreview();
        return;
      }
      distance = divided.distance;
    }
    if (distance <= 0) return;

    try {
      const offsetLine = computeEdgeOffsetLine(
        getVertices(feature),
        this.selectedEdgeIndex,
        distance
      );
      this.context.render.renderPreview(offsetLine);
    } catch {
      this.context.render.clearPreview();
    }
  }

  /**
   * Run the chosen operation at the previewed line. On failure the
   * polygon stays selected and the mode goes back to picking an edge.
   */
  private executeSetback(distanceOverride?: number): void {
    if (!this.isActive || this.state !== 'previewing') return;

    const feature = this.getSelectedFeature();
    if (!feature || this.selectedEdgeIndex < 0) {
      this.resetInteractionState(true);
      return;
    }

    const area = this.area;
    const distance = distanceOverride ?? this.getSetbackDistance();
    if (area === undefined && distance <= 0) return;

    const edge = { index: this.selectedEdgeIndex };
    const result =
      this.operation === 'split'
        ? split(this.context, feature.id, area === undefined ? { edge, distance } : { edge, area })
        : setback(this.context, feature.id, edge, area === undefined ? distance : { area });
    if (!result.ok) {
      this.state = 'selecting-edge';
      this.selectedEdgeIndex = -1;
      this.context.render.clearPreview();
      this.context.render.clearEdgeHighlight();
      return;
    }

    this.context.render.renderFeatures();
    this.resetInteractionState(true);
  }

  /** Find the topmost polygon that contains the given geographic position. */
  private hitTest(position: Position): LibreDrawFeature | undefined {
    const clickPoint = turfPoint([position[0], position[1]]);
    const features = this.context.store.getAll();

    for (let i = features.length - 1; i >= 0; i--) {
      const f = features[i];
      if (f.geometry.type === 'Polygon' && booleanPointInPolygon(clickPoint, f.geometry)) {
        return f;
      }
    }

    return undefined;
  }

  /** Mark a feature as selected. */
  private selectFeature(id: string): void {
    this.context.selection.set([id]);
  }

  /** Clear current feature selection. */
  private clearSelection(): void {
    this.context.selection.clear();
  }

  /** Get the currently selected feature from the store. */
  private getSelectedFeature(): LibreDrawFeature | undefined {
    if (!this.selectedFeatureId) return undefined;
    return this.context.store.getById(this.selectedFeatureId);
  }

  /** Resolve edge endpoints from a feature and edge index. */
  private getEdgeCoordinates(feature: LibreDrawFeature, edgeIndex: number): [Position, Position] {
    const vertices = getVertices(feature);
    const next = (edgeIndex + 1) % vertices.length;
    return [vertices[edgeIndex], vertices[next]];
  }

  /** Render highlight for the given edge index. */
  private renderSelectedEdgeHighlight(feature: LibreDrawFeature, edgeIndex: number): void {
    const [start, end] = this.getEdgeCoordinates(feature, edgeIndex);
    this.context.render.renderEdgeHighlight([start, end]);
  }

  /** Read setback distance from context with numeric safety fallback. */
  private getSetbackDistance(): number {
    const distance = this.context.getSetbackDistance();
    return Number.isFinite(distance) ? distance : DEFAULT_SETBACK_DISTANCE_METERS;
  }

  /** Return pointer hit threshold by input device type. */
  private getThreshold(event: NormalizedInputEvent): number {
    return event.inputType === 'touch' ? HIT_THRESHOLD_TOUCH_PX : HIT_THRESHOLD_MOUSE_PX;
  }

  /** Reset mode interaction state and optionally clear feature selection. */
  private resetInteractionState(clearSelection: boolean): void {
    this.state = 'idle';
    this.selectedEdgeIndex = -1;
    this.context.render.clearPreview();
    this.context.render.clearEdgeHighlight();

    if (clearSelection) {
      this.clearSelection();
    }
  }
}
