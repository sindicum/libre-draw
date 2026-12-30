import type { EventInput, LibreDrawEventMap } from '../types/events';
import type { Action, CoordinateRounder, LibreDrawFeature, Position } from '../types/features';
import type { SnapConfig } from '../types/options';
import type { AreaMeasure } from '../utils/area';
import type { ViewportBounds } from '../utils/snap';
import type { SelectionManager } from './SelectionManager';

/**
 * Shared dependencies injected into modes.
 */
export interface ModeContext {
  store: {
    add(feature: LibreDrawFeature): LibreDrawFeature;
    update(id: string, feature: LibreDrawFeature): void;
    remove(id: string): LibreDrawFeature | undefined;
    getById(id: string): LibreDrawFeature | undefined;
    getAll(): LibreDrawFeature[];
  };
  history: {
    push(action: Action): void;
  };
  /**
   * The selection shared by every mode. Modes select and deselect through
   * it; rendering and the `selectionchange` event follow automatically.
   */
  selection: SelectionManager;
  events: {
    emit<K extends keyof LibreDrawEventMap>(type: K, payload: EventInput<K>): void;
  };
  render: {
    renderFeatures(): void;
    renderPreview(coordinates: Position[], options?: { fill?: boolean }): void;
    clearPreview(): void;
    renderEdgeHighlight(coordinates: Position[]): void;
    clearEdgeHighlight(): void;
    renderVertices(
      vertices: Position[],
      midpoints: Position[],
      highlightIndex?: number,
      midpointHighlightIndex?: number
    ): void;
    clearVertices(): void;
    setSelectedIds(ids: string[]): void;
    renderSnapIndicator(position: Position): void;
    clearSnapIndicator(): void;
    renderRotationCenter(position: Position): void;
    clearRotationCenter(): void;
  };
  getScreenPoint(lngLat: { lng: number; lat: number }): { x: number; y: number };
  setDragPan(enabled: boolean): void;
  getSetbackDistance(): number;
  /** Computes areas as `getArea()` does. */
  measureArea: AreaMeasure;
  getSnapConfig(): SnapConfig;
  getViewportBounds(): ViewportBounds;
  /**
   * Rounds coordinates to the instance's precision. Modes round a shape
   * when they commit it, never while it is a draft or a drag preview.
   */
  round: CoordinateRounder;
  /**
   * Whether editing a vertex of a polygon also edits the vertices of other
   * polygons at exactly the same position. Absent means off.
   */
  isTopologicalEditing?(): boolean;
}
