import type { LibreDrawFeature } from './features';
import type { ModeName } from './mode';

/**
 * Where a change came from.
 *
 * - `'api'`: a public `LibreDraw` method was running (application code, an
 *   AI / MCP bridge, a script). Includes everything those methods trigger,
 *   such as `finishDrawing()` completing a draft.
 * - `'user'`: pointer, touch, toolbar, or keyboard input on the map.
 *
 * Every event payload carries this so a listener that mirrors changes to an
 * external store can skip the ones it caused itself.
 */
export type EventOrigin = 'api' | 'user';

/**
 * Payload as passed by an emitter: the event without `origin`, which the
 * event bus attaches on delivery.
 */
export type EventInput<K extends keyof LibreDrawEventMap> = Omit<LibreDrawEventMap[K], 'origin'>;

/**
 * Event payload for feature creation.
 */
export interface CreateEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  feature: LibreDrawFeature;
}

/**
 * Event payload for feature update.
 */
export interface UpdateEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  feature: LibreDrawFeature;
  oldFeature: LibreDrawFeature;
}

/**
 * Event payload for feature deletion.
 */
export interface DeleteEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  feature: LibreDrawFeature;
}

/**
 * Event payload for split operation.
 */
export interface SplitEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  features: [LibreDrawFeature, LibreDrawFeature];
}

/**
 * Reason why a split operation failed.
 *
 * - `same-points`: the two points of the split line coincide
 * - `insufficient-vertices`: the target has too few vertices to split
 * - `has-holes`: the target Polygon has an inner ring
 * - `invalid-intersection-count`: the line does not cross the outer ring exactly twice
 * - `self-intersecting-result`: a part would be self-intersecting
 * - `invalid-result`: a part failed validation (rounding at the coordinate limits, or a part
 *   thinner than the coordinate precision), or the edge to split from is too short
 *
 * A minor version may add values (removing one is a breaking change), so
 * the type also accepts any other string: handle values you do not know.
 */
export type SplitFailReason =
  | 'same-points'
  | 'insufficient-vertices'
  | 'has-holes'
  | 'invalid-intersection-count'
  | 'self-intersecting-result'
  | 'invalid-result'
  | (string & {});

/**
 * Event payload for a failed split operation.
 */
export interface SplitFailedEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  reason: SplitFailReason;
  featureId: string;
}

/**
 * Reasons a setback operation can fail.
 *
 * - `has-holes`: the target Polygon has an inner ring, or the edge is not
 *   on the outer ring
 * - `invalid-result`: the offset line cannot be built, it does not divide the
 *   polygon in two (the distance reaches past the opposite side; the line,
 *   which reaches past each end of the edge by the edge's own length, does
 *   not cross both sides of the polygon; or no line cuts off the given
 *   area), the remaining part failed validation, or it rounds back to the
 *   original outline (a distance below the coordinate precision)
 *
 * A minor version may add values (removing one is a breaking change), so
 * the type also accepts any other string: handle values you do not know.
 */
export type SetbackFailReason = 'has-holes' | 'invalid-result' | (string & {});

/**
 * Event payload for successful setback operation.
 */
export interface SetbackEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  feature: LibreDrawFeature;
  edgeIndex: number;
  /** Distance in meters; when an area was given, the one it came to. */
  distance: number;
  /** The area given in square meters. Absent when a distance was given. */
  area?: number;
}

/**
 * Event payload for failed setback operation.
 */
export interface SetbackFailedEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  reason: SetbackFailReason;
  featureId: string;
}

/**
 * Reasons a union operation can fail.
 *
 * - `not-polygon`: one of the targets is not a Polygon
 * - `has-holes`: a target has an inner ring, or the merged shape would enclose a hole
 * - `disjoint`: the targets do not all connect, so the result would be a MultiPolygon
 * - `invalid-result`: the geometry engine produced no usable polygon
 *
 * A minor version may add values (removing one is a breaking change), so
 * the type also accepts any other string: handle values you do not know.
 */
export type UnionFailReason =
  'not-polygon' | 'has-holes' | 'disjoint' | 'invalid-result' | (string & {});

/**
 * Event payload for a successful union operation.
 *
 * `originalFeatures` are the source polygons (two or more) in the order
 * they were given; the result inherits the properties of the first one.
 */
export interface UnionEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  originalFeatures: LibreDrawFeature[];
  feature: LibreDrawFeature;
}

/**
 * Event payload for a failed union operation.
 */
export interface UnionFailedEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  reason: UnionFailReason;
  /** The ids of every polygon that was to be merged, in the order given. */
  featureIds: string[];
}

/**
 * Event payload for a successful cut.
 *
 * `features` are the pieces that remain. When there is one piece it keeps
 * the original's id (a new hole or a notch), so `features[0].id` equals
 * `originalFeature.id`; when the cut split the polygon apart, each piece
 * has a fresh id and a copy of the original's properties.
 */
export interface CutEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  features: LibreDrawFeature[];
}

/**
 * Reasons a cut can fail.
 *
 * - `no-overlap`: the cutter does not overlap the polygon (it misses it,
 *   only touches it, or lies inside one of its holes)
 * - `empty-result`: the cutter covers the whole polygon
 * - `invalid-result`: the geometry engine failed, or a piece failed validation
 *
 * A minor version may add values (removing one is a breaking change), so
 * the type also accepts any other string: handle values you do not know.
 */
export type CutFailReason = 'no-overlap' | 'empty-result' | 'invalid-result' | (string & {});

/**
 * Event payload for a failed cut.
 */
export interface CutFailedEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  reason: CutFailReason;
  featureId: string;
}

/**
 * Event payload for a successful reshape.
 *
 * `feature` keeps `originalFeature`'s id: the outer ring between the two
 * crossings of the line is replaced by the line. Undo and redo of a
 * reshape report plain `update` events, because the history stores it as
 * a 1 -> 1 feature replacement.
 */
export interface ReshapeEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  feature: LibreDrawFeature;
}

/**
 * Reasons a reshape can fail.
 *
 * - `invalid-intersection-count`: the line does not cross the outer ring exactly twice
 * - `self-intersecting-result`: the new outer ring would cross itself
 *   (the line crosses itself)
 * - `ring-intersection`: the new outer ring would cross a hole
 * - `hole-outside`: a hole would end up outside the new outer ring
 * - `invalid-result`: the new outer ring is degenerate (no area), or the
 *   result failed validation
 *
 * A minor version may add values (removing one is a breaking change), so
 * the type also accepts any other string: handle values you do not know.
 */
export type ReshapeFailReason =
  | 'invalid-intersection-count'
  | 'self-intersecting-result'
  | 'ring-intersection'
  | 'hole-outside'
  | 'invalid-result'
  | (string & {});

/**
 * Event payload for a failed reshape.
 */
export interface ReshapeFailedEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  reason: ReshapeFailReason;
  featureId: string;
}

/**
 * Event payload for a committed rotation.
 *
 * `angle` is the rotation applied by this step in degrees, positive clockwise
 * on screen. Undo and redo of a rotation report plain `update` events,
 * because the history stores it as a 1 -> 1 feature replacement.
 */
export interface RotateEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  feature: LibreDrawFeature;
  angle: number;
}

/**
 * Event payload for selection changes.
 */
export interface SelectionChangeEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  selectedIds: string[];
}

/**
 * Event payload for mode changes.
 */
export interface ModeChangeEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  mode: ModeName;
  previousMode: ModeName;
}

/**
 * Event payload for draft (in-progress drawing) vertex count changes.
 *
 * Fires whenever the draft of the active drawing mode, or the cutter /
 * line of cut / reshape mode, mutates: vertex added, vertex removed
 * (long press, `undoLastVertex()`, the reticle's undo button), draft
 * finalized, draft cancelled, or mode exited.
 */
export interface DraftChangeEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  vertexCount: number;
}

/**
 * Event payload for history changes.
 *
 * Fires whenever the undo / redo stacks change: an action is recorded
 * (a drawing is finished, an edit is committed, `addFeatures()` /
 * `deleteFeature()` and the editing methods), `undo()` / `redo()` move
 * an action across the stacks, or `setFeatures()` resets the history.
 * Carries what `canUndo()` / `canRedo()` return after the change, so a
 * custom UI can set its undo / redo buttons from the payload alone.
 */
export interface HistoryChangeEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * The edit an `editrejected` event refused.
 *
 * - `add-vertex`: a vertex added while drawing a polygon (or a cut's cutter)
 * - `close`: closing the polygon or rectangle being drawn
 * - `finish`: finishing the line being drawn
 * - `move-vertex`: dragging a vertex of the selected feature
 * - `delete-vertex`: deleting a vertex of the selected feature
 * - `rotate`: a rotation, in rotate mode or through `rotate()`
 *
 * A minor version may add values (removing one is a breaking change), so
 * the type also accepts any other string: handle values you do not know.
 */
export type EditRejectedAction =
  'add-vertex' | 'close' | 'finish' | 'move-vertex' | 'delete-vertex' | 'rotate' | (string & {});

/**
 * Why an `editrejected` event refused an edit.
 *
 * - `self-intersection`: a ring would cross itself
 * - `ring-intersection`: two rings of the polygon would cross
 * - `hole-outside`: a hole would lie outside the outer ring
 * - `hole-nested`: a hole would lie inside another hole
 * - `out-of-range`: the rotated shape would leave the coordinate range
 *   (near the antimeridian or the poles)
 * - `invalid-result`: the shape failed validation for another reason, such as
 *   rounding to `coordinatePrecision` flattening it or merging two
 *   consecutive vertices
 *
 * A minor version may add values (removing one is a breaking change), so
 * the type also accepts any other string: handle values you do not know.
 */
export type EditRejectedReason =
  | 'self-intersection'
  | 'ring-intersection'
  | 'hole-outside'
  | 'hole-nested'
  | 'out-of-range'
  | 'invalid-result'
  | (string & {});

/**
 * Event payload for an edit that was refused, leaving the feature or the
 * draft unchanged.
 *
 * A vertex drag reports at most once per drag, however often the pointer
 * moves through invalid positions.
 */
export interface EditRejectedEvent {
  /** Where the change came from. See {@link EventOrigin}. */
  origin: EventOrigin;
  action: EditRejectedAction;
  reason: EditRejectedReason;
  /**
   * The edited feature; with topological editing, the polygon that would
   * break, which may be one sharing the edited vertex. Absent while drawing,
   * where there is no feature yet.
   */
  featureId?: string;
}

/**
 * Map of all LibreDraw event types to their payloads.
 */
export interface LibreDrawEventMap {
  create: CreateEvent;
  update: UpdateEvent;
  delete: DeleteEvent;
  split: SplitEvent;
  splitfailed: SplitFailedEvent;
  setback: SetbackEvent;
  setbackfailed: SetbackFailedEvent;
  union: UnionEvent;
  unionfailed: UnionFailedEvent;
  cut: CutEvent;
  cutfailed: CutFailedEvent;
  reshape: ReshapeEvent;
  reshapefailed: ReshapeFailedEvent;
  rotate: RotateEvent;
  selectionchange: SelectionChangeEvent;
  modechange: ModeChangeEvent;
  draftchange: DraftChangeEvent;
  historychange: HistoryChangeEvent;
  editrejected: EditRejectedEvent;
}
