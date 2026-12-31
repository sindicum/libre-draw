import { cloneFeature } from '../utils/featureSnapshot';

/**
 * A geographic coordinate pair [longitude, latitude].
 */
export type Position = [number, number];

/**
 * Rounds coordinates to the instance's `coordinatePrecision`. Both
 * functions return new values and leave their argument untouched.
 */
export interface CoordinateRounder {
  position(position: Position): Position;
  feature(feature: LibreDrawFeature): LibreDrawFeature;
}

/**
 * GeoJSON Point geometry.
 */
export interface PointGeometry {
  type: 'Point';
  coordinates: Position;
}

/**
 * GeoJSON Polygon geometry.
 */
export interface PolygonGeometry {
  type: 'Polygon';
  coordinates: Position[][];
}

/**
 * GeoJSON LineString geometry.
 */
export interface LineStringGeometry {
  type: 'LineString';
  coordinates: Position[];
}

/**
 * Union of supported GeoJSON geometry types.
 */
export type LibreDrawGeometry = PointGeometry | LineStringGeometry | PolygonGeometry;

/**
 * Arbitrary key-value properties attached to a feature.
 */
export interface FeatureProperties {
  [key: string]: unknown;
}

/**
 * A GeoJSON Feature used internally by LibreDraw.
 * Supports Point, LineString, and Polygon geometry types.
 */
export interface LibreDrawFeature {
  id: string;
  type: 'Feature';
  geometry: LibreDrawGeometry;
  properties: FeatureProperties;
}

/**
 * A GeoJSON FeatureCollection containing LibreDraw features.
 */
export interface FeatureCollection {
  type: 'FeatureCollection';
  features: LibreDrawFeature[];
}

/**
 * The type of history action.
 */
export type ActionType =
  'create' | 'update' | 'delete' | 'split' | 'setback' | 'union' | 'cut' | 'batch';

/**
 * A reversible action that can be applied and reverted on a FeatureStore.
 */
export interface Action {
  type: ActionType;
  apply(store: FeatureStoreInterface): void;
  revert(store: FeatureStoreInterface): void;
}

/**
 * Minimal interface for the FeatureStore used by actions.
 * This avoids circular imports between types and core modules.
 */
export interface FeatureStoreInterface {
  add(feature: LibreDrawFeature): void;
  update(id: string, feature: LibreDrawFeature): void;
  remove(id: string): void;
  getById(id: string): LibreDrawFeature | undefined;
}

/**
 * Action that represents the creation of a new feature.
 */
export class CreateAction implements Action {
  public readonly type: ActionType = 'create';
  public readonly feature: LibreDrawFeature;

  constructor(feature: LibreDrawFeature) {
    this.feature = cloneFeature(feature);
  }

  apply(store: FeatureStoreInterface): void {
    store.add(this.feature);
  }

  revert(store: FeatureStoreInterface): void {
    store.remove(this.feature.id);
  }
}

/**
 * Action that represents the update of an existing feature.
 */
export class UpdateAction implements Action {
  public readonly type: ActionType = 'update';
  public readonly id: string;
  public readonly oldFeature: LibreDrawFeature;
  public readonly newFeature: LibreDrawFeature;

  constructor(id: string, oldFeature: LibreDrawFeature, newFeature: LibreDrawFeature) {
    this.id = id;
    this.oldFeature = cloneFeature(oldFeature);
    this.newFeature = cloneFeature(newFeature);
  }

  apply(store: FeatureStoreInterface): void {
    store.update(this.id, this.newFeature);
  }

  revert(store: FeatureStoreInterface): void {
    store.update(this.id, this.oldFeature);
  }
}

/**
 * Action that represents the deletion of a feature.
 */
export class DeleteAction implements Action {
  public readonly type: ActionType = 'delete';
  public readonly feature: LibreDrawFeature;

  constructor(feature: LibreDrawFeature) {
    this.feature = cloneFeature(feature);
  }

  apply(store: FeatureStoreInterface): void {
    store.remove(this.feature.id);
  }

  revert(store: FeatureStoreInterface): void {
    store.add(this.feature);
  }
}

/**
 * Action that represents splitting one feature into two features.
 */
export class SplitAction implements Action {
  public readonly type: ActionType = 'split';
  public readonly originalFeature: LibreDrawFeature;
  public readonly featureA: LibreDrawFeature;
  public readonly featureB: LibreDrawFeature;

  constructor(
    originalFeature: LibreDrawFeature,
    featureA: LibreDrawFeature,
    featureB: LibreDrawFeature
  ) {
    this.originalFeature = cloneFeature(originalFeature);
    this.featureA = cloneFeature(featureA);
    this.featureB = cloneFeature(featureB);
  }

  apply(store: FeatureStoreInterface): void {
    store.remove(this.originalFeature.id);
    store.add(this.featureA);
    store.add(this.featureB);
  }

  revert(store: FeatureStoreInterface): void {
    store.remove(this.featureA.id);
    store.remove(this.featureB.id);
    store.add(this.originalFeature);
  }
}

/**
 * Action that represents applying setback to one feature (1 -> 1 replacement).
 */
export class SetbackAction implements Action {
  public readonly type: ActionType = 'setback';
  public readonly originalFeature: LibreDrawFeature;
  public readonly resultFeature: LibreDrawFeature;
  /** Index of the edge that was set back, so a redo can report it. */
  public readonly edgeIndex: number;
  /** Setback distance in meters, so a redo can report it. */
  public readonly distance: number;
  /** The area asked for, when the setback was given by area. */
  public readonly area: number | undefined;

  constructor(
    originalFeature: LibreDrawFeature,
    resultFeature: LibreDrawFeature,
    edgeIndex = -1,
    distance = 0,
    area?: number
  ) {
    this.originalFeature = cloneFeature(originalFeature);
    this.resultFeature = cloneFeature(resultFeature);
    this.edgeIndex = edgeIndex;
    this.distance = distance;
    this.area = area;
  }

  apply(store: FeatureStoreInterface): void {
    store.remove(this.originalFeature.id);
    store.add(this.resultFeature);
  }

  revert(store: FeatureStoreInterface): void {
    store.remove(this.resultFeature.id);
    store.add(this.originalFeature);
  }
}

/**
 * Action that represents merging two or more features into one (N -> 1
 * replacement).
 *
 * `apply` removes every source feature and adds the merged result; `revert`
 * removes the result and restores the sources in their original order.
 * Kept as a dedicated action (rather than a `BatchAction`) so that a redo
 * can report a `union` event carrying the original features.
 */
export class UnionAction implements Action {
  public readonly type: ActionType = 'union';
  /** The source features in the order they were merged; the first one's properties survive. */
  public readonly originalFeatures: LibreDrawFeature[];
  public readonly resultFeature: LibreDrawFeature;

  constructor(originalFeatures: readonly LibreDrawFeature[], resultFeature: LibreDrawFeature) {
    this.originalFeatures = originalFeatures.map(cloneFeature);
    this.resultFeature = cloneFeature(resultFeature);
  }

  apply(store: FeatureStoreInterface): void {
    for (const feature of this.originalFeatures) {
      store.remove(feature.id);
    }
    store.add(this.resultFeature);
  }

  revert(store: FeatureStoreInterface): void {
    store.remove(this.resultFeature.id);
    for (const feature of this.originalFeatures) {
      store.add(feature);
    }
  }
}

/**
 * Action that represents cutting an area out of a polygon (1 -> N
 * replacement).
 *
 * When one piece remains it keeps the original's id and replaces it in
 * place, so the feature keeps its position in the drawing order; when the
 * cut split the polygon apart, the original is removed and the pieces are
 * added. Kept as a dedicated action so that a redo can report a `cut`
 * event.
 */
export class CutAction implements Action {
  public readonly type: ActionType = 'cut';
  public readonly originalFeature: LibreDrawFeature;
  /** The pieces that remain after the cut. */
  public readonly resultFeatures: LibreDrawFeature[];

  constructor(originalFeature: LibreDrawFeature, resultFeatures: readonly LibreDrawFeature[]) {
    this.originalFeature = cloneFeature(originalFeature);
    this.resultFeatures = resultFeatures.map(cloneFeature);
  }

  /** Whether the single remaining piece replaces the original under its id. */
  get keepsId(): boolean {
    return (
      this.resultFeatures.length === 1 && this.resultFeatures[0].id === this.originalFeature.id
    );
  }

  apply(store: FeatureStoreInterface): void {
    if (this.keepsId) {
      store.update(this.originalFeature.id, this.resultFeatures[0]);
      return;
    }
    store.remove(this.originalFeature.id);
    for (const feature of this.resultFeatures) {
      store.add(feature);
    }
  }

  revert(store: FeatureStoreInterface): void {
    if (this.keepsId) {
      store.update(this.originalFeature.id, this.originalFeature);
      return;
    }
    for (const feature of this.resultFeatures) {
      store.remove(feature.id);
    }
    store.add(this.originalFeature);
  }
}

/**
 * Action that groups multiple actions into a single history step.
 *
 * `apply` runs the child actions in order; `revert` runs them in reverse
 * order so that later actions are undone before earlier ones. Used by
 * `addFeatures()` so that one API call maps to one undo/redo step.
 */
export class BatchAction implements Action {
  public readonly type: ActionType = 'batch';
  public readonly actions: readonly Action[];

  constructor(actions: readonly Action[]) {
    this.actions = [...actions];
  }

  apply(store: FeatureStoreInterface): void {
    for (const action of this.actions) {
      action.apply(store);
    }
  }

  revert(store: FeatureStoreInterface): void {
    for (let i = this.actions.length - 1; i >= 0; i--) {
      this.actions[i].revert(store);
    }
  }
}
