import type { Map as MaplibreMap } from 'maplibre-gl';
import type {
  LibreDrawFeature,
  FeatureCollection,
  LibreDrawEventMap,
  LibreDrawOptions,
  ToolbarOptions,
  SnapConfig,
  KeyboardOptions,
  InputMethod,
  LibreDrawLayer,
  Messages,
  EventOrigin,
  AddFeatureResult,
  FeatureValidationResult,
  OperationResult,
  UpdateFeaturePatch,
  EdgeRef,
  EdgeSplit,
  SetbackOperation,
  Position,
} from './types';
import type { Action, CoordinateRounder } from './types/features';
import {
  DeleteAction,
  CreateAction,
  UpdateAction,
  SplitAction,
  SetbackAction,
  UnionAction,
  CutAction,
  BatchAction,
} from './types/features';
import { EventBus } from './core/EventBus';
import { FeatureStore } from './core/FeatureStore';
import { HistoryManager } from './core/HistoryManager';
import { ModeManager } from './core/ModeManager';
import { SelectionManager } from './core/SelectionManager';
import type { ModeContext } from './core/ModeContext';
import type { ModeName } from './types/mode';
import { LibreDrawError } from './core/errors';
import { tryValidateFeature, tryValidateGeoJSON } from './validation/geojson';
import { updateFeature as updateFeatureOperation } from './operations/updateFeature';
import { rotate as rotateOperation } from './operations/rotate';
import { split as splitOperation } from './operations/split';
import { setback as setbackOperation } from './operations/setback';
import { union as unionOperation } from './operations/union';
import { cut as cutOperation } from './operations/cut';
import { reshape as reshapeOperation } from './operations/reshape';
import { IdleMode } from './modes/IdleMode';
import { DrawPolygonMode } from './modes/DrawPolygonMode';
import { DrawRectangleMode } from './modes/DrawRectangleMode';
import { DrawAngledRectangleMode } from './modes/DrawAngledRectangleMode';
import { DrawPointMode } from './modes/DrawPointMode';
import { DrawLineMode } from './modes/DrawLineMode';
import { SelectMode } from './modes/SelectMode';
import { SplitMode } from './modes/SplitMode';
import { SetbackMode } from './modes/SetbackMode';
import { UnionMode } from './modes/UnionMode';
import { RotateMode } from './modes/RotateMode';
import { CutMode } from './modes/CutMode';
import { ReshapeMode } from './modes/ReshapeMode';
import type { MapInteractionConfig } from './modes/Mode';
import type { NormalizedInputEvent } from './types/input';
import { isDraftCapableMode } from './modes/Mode';
import { InputHandler } from './input/InputHandler';
import { ReticleInput } from './input/ReticleInput';
import { SourceManager } from './rendering/SourceManager';
import { RenderManager } from './rendering/RenderManager';
import { Toolbar } from './ui/Toolbar';
import { ReticleOverlay } from './ui/ReticleOverlay';
import { getBuiltinMessages, isBuiltinLocale, resolveMessages } from './ui/messages';
import { cloneFeature } from './utils/featureSnapshot';
import { type AreaMeasure, ellipsoidalArea, featureArea, sphericalArea } from './utils/area';
import {
  MAX_COORDINATE_PRECISION,
  createCoordinateRounder,
  isCoordinatePrecision,
} from './utils/precision';

function setHandlerEnabled(handler: { enable(): void; disable(): void }, enabled: boolean): void {
  if (enabled) {
    handler.enable();
  } else {
    handler.disable();
  }
}

/**
 * Modes that place points, and so the modes the center reticle drives.
 */
const DRAWING_MODES: ReadonlySet<ModeName> = new Set<ModeName>([
  'draw-point',
  'draw-line',
  'draw-polygon',
  'draw-rectangle',
  'draw-angled-rectangle',
]);

/**
 * Modes that pick a target polygon by tap and then draft on it; the center
 * reticle drives them only once the target is set.
 */
const TARGETED_DRAFT_MODES: ReadonlySet<ModeName> = new Set<ModeName>(['cut', 'reshape']);

/**
 * Initial setback distance in meters. The toolbar's input field starts at
 * the same value so the two never disagree before the first change.
 */
const DEFAULT_SETBACK_DISTANCE_METERS = 10;

/**
 * Runtime check for values that bypass the type (plain JS callers, casts).
 */
function isInputMethod(value: unknown): value is InputMethod {
  return value === 'tap' || value === 'reticle';
}

/**
 * The `id` an input object declares, if it is a string. Used to label a
 * rejected `addFeatures` entry without trusting anything else about it.
 */
function readInputId(input: unknown): string | undefined {
  if (input === null || typeof input !== 'object') return undefined;
  const id = (input as { id?: unknown }).id;
  return typeof id === 'string' ? id : undefined;
}

/**
 * LibreDraw - A MapLibre GL JS polygon drawing and editing library.
 *
 * This is the main facade class that wires together all internal modules
 * (event bus, feature store, history, modes, input, rendering, toolbar)
 * and exposes a clean public API.
 *
 * @example
 * ```ts
 * const draw = new LibreDraw(map, { toolbar: true });
 * draw.setMode('draw-polygon');
 * draw.on('create', (e) => console.log('Created:', e.feature));
 * ```
 */
export class LibreDraw {
  private map: MaplibreMap;
  private eventBus: EventBus;
  private featureStore: FeatureStore;
  private historyManager: HistoryManager;
  private modeManager: ModeManager;
  private inputHandler: InputHandler;
  private sourceManager: SourceManager;
  private renderManager: RenderManager;
  private toolbar: Toolbar | null = null;
  private reticleInput: ReticleInput;
  private reticleOverlay: ReticleOverlay;
  private inputMethod: InputMethod;
  /** Rounds every stored coordinate to `coordinatePrecision`. */
  private round: CoordinateRounder;
  /** Dependencies handed to modes; also the OperationContext for operations. */
  private modeContext: ModeContext;
  private selection: SelectionManager;
  private selectMode: SelectMode;
  private setbackMode: SetbackMode;
  private rotateMode: RotateMode;
  private unionMode: UnionMode;
  private cutMode: CutMode;
  private reshapeMode: ReshapeMode;
  private snapConfig: SnapConfig;
  private messages: Messages;
  private destroyed = false;
  private inputEnabled = false;
  /**
   * Map interaction state when LibreDraw was created. Box zoom is restored
   * by every mode that does not use Shift; all three are restored by
   * {@link destroy}.
   */
  private mapDragPanEnabled: boolean;
  private mapDoubleClickZoomEnabled: boolean;
  private mapBoxZoomEnabled: boolean;
  /**
   * Origin stamped on every event emitted while a public method runs.
   * `'user'` at rest; `asApi()` switches it to `'api'` for the duration of
   * a call so modes and the toolbar never have to know who triggered them.
   */
  private eventOrigin: EventOrigin = 'user';
  /**
   * Distance the setback mode previews and applies. Owned here rather than
   * by the toolbar's input field so it exists without the toolbar and can
   * be read and set through the public API; the field only displays it.
   */
  private setbackDistance = DEFAULT_SETBACK_DISTANCE_METERS;
  /** Whether editing a shared polygon vertex edits every polygon at it. */
  private topologicalEditing: boolean;
  /** Computes the area returned by {@link getArea}. */
  private measureArea: AreaMeasure;

  // The latest mouse move whose hover is not applied yet: hover is worked
  // out once per frame, not on every move.
  private pendingHoverEvent: NormalizedInputEvent | null = null;

  private clearHover = (): void => {
    this.pendingHoverEvent = null;
    this.renderManager.setHovered(undefined);
  };

  private handleStyleData = (): void => {
    if (this.destroyed || !this.map.isStyleLoaded()) return;
    if (this.renderManager.isReadyForCurrentStyle()) return;

    this.renderManager.initialize();
    this.renderAllFeatures();

    this.renderManager.clearVertices();
    this.modeManager.getCurrentMode()?.refreshFromStore?.();
  };

  /**
   * Create a new LibreDraw instance attached to a MapLibre GL JS map.
   *
   * Initializes all internal modules and sets up map integration.
   * It may be created before the map's style has loaded, and every method
   * works at once: the store, history, events, selection, modes, and
   * `setLayers()` do not wait for the map, and the toolbar is shown. Until
   * the style loads nothing is drawn and pointer input on the map is
   * ignored; on load the sources and the layers set so far are added and
   * every feature in the store is drawn.
   *
   * @param map - The MapLibre GL JS map instance to draw on.
   * @param options - Configuration options. Defaults to toolbar enabled,
   *   100-action history limit, snap enabled with 10px threshold
   *   (`snap.threshold` below 1 is clamped to 1), keyboard shortcuts
   *   enabled, English UI strings, tap input, and a 10 m setback distance.
   *
   * @throws {LibreDrawError} If `options.locale` is not a bundled locale.
   * @throws {LibreDrawError} If `options.inputMethod` is not `'tap'` or `'reticle'`.
   *
   * @example Default settings:
   * ```ts
   * const draw = new LibreDraw(map);
   * ```
   *
   * @example With options:
   * ```ts
   * const draw = new LibreDraw(map, {
   *   toolbar: { position: 'top-right' },
   *   historyLimit: 50,
   *   snap: { threshold: 15 },
   * });
   * ```
   *
   * @example Disable snapping:
   * ```ts
   * const draw = new LibreDraw(map, { snap: false });
   * ```
   *
   * @example Disable the undo / redo keyboard shortcuts:
   * ```ts
   * const draw = new LibreDraw(map, { keyboard: false });
   * ```
   *
   * @example Japanese UI:
   * ```ts
   * const draw = new LibreDraw(map, { locale: 'ja' });
   * ```
   *
   * @example Place points with the center reticle instead of taps:
   * ```ts
   * const draw = new LibreDraw(map, { inputMethod: 'reticle' });
   * ```
   *
   * @example Override individual strings (merged onto the selected locale):
   * ```ts
   * const draw = new LibreDraw(map, { messages: { setbackExecute: 'Run' } });
   * ```
   */
  constructor(map: MaplibreMap, options: LibreDrawOptions = {}) {
    this.map = map;
    this.mapDragPanEnabled = map.dragPan.isEnabled();
    this.mapDoubleClickZoomEnabled = map.doubleClickZoom.isEnabled();
    this.mapBoxZoomEnabled = map.boxZoom.isEnabled();

    // Core modules
    this.eventBus = new EventBus(() => this.eventOrigin);
    this.featureStore = new FeatureStore();
    this.historyManager = new HistoryManager(options.historyLimit ?? 100);
    this.modeManager = new ModeManager();

    // Snap configuration
    this.snapConfig = this.normalizeSnapConfig(options.snap);

    // UI strings (validated even in headless mode so a typo surfaces early)
    // Only an omitted locale falls back to English; null and other values are rejected.
    const locale = options.locale === undefined ? 'en' : options.locale;
    if (!isBuiltinLocale(locale)) {
      throw new LibreDrawError(`Unsupported locale: ${String(locale)}. Use 'en' or 'ja'.`);
    }
    this.messages = resolveMessages(getBuiltinMessages(locale), options.messages);

    const inputMethod = options.inputMethod === undefined ? 'tap' : options.inputMethod;
    if (!isInputMethod(inputMethod)) {
      throw new LibreDrawError(
        `Unsupported input method: ${String(inputMethod)}. Use 'tap' or 'reticle'.`
      );
    }
    this.inputMethod = inputMethod;

    const precision = options.coordinatePrecision === undefined ? 8 : options.coordinatePrecision;
    if (!isCoordinatePrecision(precision)) {
      throw new LibreDrawError(
        `Unsupported coordinate precision: ${String(precision)}. Use an integer from 0 to ${MAX_COORDINATE_PRECISION} or false.`
      );
    }
    this.round = createCoordinateRounder(precision);
    this.topologicalEditing = options.topologicalEditing === true;

    const { measureArea = sphericalArea } = options;
    if (measureArea !== 'ellipsoid' && typeof measureArea !== 'function') {
      throw new LibreDrawError(
        `Unsupported measureArea: ${String(measureArea)}. Use 'ellipsoid' or a function.`
      );
    }
    this.measureArea = measureArea === 'ellipsoid' ? ellipsoidalArea : measureArea;

    // Rendering
    this.sourceManager = new SourceManager(map);
    this.renderManager = new RenderManager(map, this.sourceManager, options.layers);

    // The one selection every mode reads and writes. Each change redraws the
    // highlight, emits 'selectionchange', updates the rotate angle input and
    // the union execute button, and lets the active mode adjust; modes never
    // repeat these side effects.
    this.selection = new SelectionManager((selectedIds) => {
      this.renderManager.setSelectedIds(selectedIds);
      this.renderAllFeatures();
      this.eventBus.emit('selectionchange', { selectedIds });
      this.toolbar?.setRotateSelection(
        this.modeManager.getMode() === 'rotate' && selectedIds.length > 0
      );
      this.toolbar?.setUnionSelectionCount(selectedIds.length);
      this.modeManager.getCurrentMode()?.onSelectionChange?.(selectedIds);
      // Cut and reshape modes draft (and so hand over to the reticle) only
      // while they have a target, which is the selection.
      if (TARGETED_DRAFT_MODES.has(this.modeManager.getMode())) {
        this.syncInteractionsAndReticle();
      }
    });

    // Mode setup
    const modeContext: ModeContext = {
      store: {
        add: (feature) => this.featureStore.add(feature),
        update: (id, feature) => this.featureStore.update(id, feature),
        remove: (id) => this.featureStore.remove(id),
        getById: (id) => this.featureStore.getById(id),
        getAll: () => this.featureStore.getAll(),
      },
      history: {
        push: (action) => {
          this.historyManager.push(action);
          this.notifyHistoryChange();
        },
      },
      selection: this.selection,
      events: {
        emit: (type, payload) => {
          this.eventBus.emit(type, payload);
          // The reticle's undo / finish buttons follow the draft.
          if (type === 'draftchange') this.syncReticleActions();
        },
      },
      render: {
        renderFeatures: () => this.renderAllFeatures(),
        renderPreview: (coords, options) => this.renderManager.renderPreview(coords, options),
        clearPreview: () => this.renderManager.clearPreview(),
        renderEdgeHighlight: (coords) => this.renderManager.renderEdgeHighlight(coords),
        clearEdgeHighlight: () => this.renderManager.clearEdgeHighlight(),
        renderVertices: (vertices, midpoints, highlightIndex, midpointHighlightIndex) =>
          this.renderManager.renderVertices(
            vertices,
            midpoints,
            highlightIndex,
            midpointHighlightIndex
          ),
        clearVertices: () => this.renderManager.clearVertices(),
        setSelectedIds: (ids) => this.renderManager.setSelectedIds(ids),
        renderSnapIndicator: (pos) => this.renderManager.renderSnapIndicator(pos),
        clearSnapIndicator: () => this.renderManager.clearSnapIndicator(),
        renderRotationCenter: (pos) => this.renderManager.renderRotationCenter(pos),
        clearRotationCenter: () => this.renderManager.clearRotationCenter(),
      },
      getScreenPoint: (lngLat) => {
        const pt = map.project([lngLat.lng, lngLat.lat]);
        return { x: pt.x, y: pt.y };
      },
      setDragPan: (enabled) => {
        if (enabled) {
          map.dragPan.enable();
        } else {
          map.dragPan.disable();
        }
      },
      getSetbackDistance: () => this.setbackDistance,
      getSnapConfig: () => this.snapConfig,
      isTopologicalEditing: () => this.topologicalEditing,
      getViewportBounds: () => {
        const bounds = map.getBounds();
        return {
          west: bounds.getWest(),
          south: bounds.getSouth(),
          east: bounds.getEast(),
          north: bounds.getNorth(),
        };
      },
      round: this.round,
      measureArea: this.measureArea,
    };

    this.modeContext = modeContext;

    const drawPointMode = new DrawPointMode(modeContext);
    const drawLineMode = new DrawLineMode(modeContext);
    const drawPolygonMode = new DrawPolygonMode(modeContext);
    const drawRectangleMode = new DrawRectangleMode(modeContext);
    const drawAngledRectangleMode = new DrawAngledRectangleMode(modeContext);
    this.selectMode = new SelectMode(modeContext);
    const splitMode = new SplitMode(modeContext);
    this.unionMode = new UnionMode(modeContext);
    this.setbackMode = new SetbackMode(modeContext);
    this.rotateMode = new RotateMode(modeContext);
    this.cutMode = new CutMode(modeContext);
    this.reshapeMode = new ReshapeMode(modeContext);

    // Register modes
    this.modeManager.registerMode('idle', new IdleMode());
    this.modeManager.registerMode('draw-point', drawPointMode);
    this.modeManager.registerMode('draw-line', drawLineMode);
    this.modeManager.registerMode('draw-polygon', drawPolygonMode);
    this.modeManager.registerMode('draw-rectangle', drawRectangleMode);
    this.modeManager.registerMode('draw-angled-rectangle', drawAngledRectangleMode);
    this.modeManager.registerMode('select', this.selectMode);
    this.modeManager.registerMode('split', splitMode);
    this.modeManager.registerMode('union', this.unionMode);
    this.modeManager.registerMode('setback', this.setbackMode);
    this.modeManager.registerMode('rotate', this.rotateMode);
    this.modeManager.registerMode('cut', this.cutMode);
    this.modeManager.registerMode('reshape', this.reshapeMode);

    // Mode change event
    this.modeManager.setOnModeChange((mode, previousMode) => {
      this.eventBus.emit('modechange', { mode, previousMode });
      this.renderManager.setHovered(undefined);
      if (this.toolbar) {
        this.toolbar.setActiveMode(mode);
      }

      this.syncInteractionsAndReticle();
    });

    const initialMode = this.modeManager.getCurrentMode();
    if (initialMode) {
      this.applyMapInteractions(initialMode.mapInteractions());
    }

    // Input handling. Shortcuts are a thin adapter over undo / redo; they
    // call the internal variants so the resulting events are stamped
    // origin: 'user'. They are wired only when enabled so KeyboardInput
    // never has to consult configuration. The boolean result lets the key
    // event fall through to the host page when there is nothing to undo.
    const keyboard = this.normalizeKeyboardConfig(options.keyboard);
    this.inputHandler = new InputHandler(
      map,
      () => this.modeManager.getCurrentMode(),
      keyboard.undoRedo
        ? {
            onUndo: () => this.performUndo(),
            onRedo: () => this.performRedo(),
          }
        : undefined,
      () => this.isReticleActive(),
      (event) => this.updateHover(event)
    );

    // Center reticle: while it drives a drawing mode, map movement and the
    // "Add point" button feed the mode instead of the pointer. The overlay
    // does not depend on the toolbar, so it also works with toolbar: false.
    this.reticleInput = new ReticleInput(
      map,
      () => this.modeManager.getCurrentMode(),
      () => this.isReticleActive()
    );
    // The buttons call the modes directly (not the public methods) so
    // their events are stamped origin: 'user', like the toolbar's.
    this.reticleOverlay = new ReticleOverlay(
      map,
      {
        onAddPoint: () => this.reticleInput.addPoint(),
        onUndoVertex: () => {
          const mode = this.modeManager.getCurrentMode();
          if (isDraftCapableMode(mode) && mode.undoLastVertex()) {
            this.reticleInput.syncPreview();
          }
        },
        onFinish: () => {
          const mode = this.modeManager.getCurrentMode();
          if (isDraftCapableMode(mode)) mode.finishDrawing();
        },
      },
      this.messages
    );

    // Toolbar
    if (options.toolbar !== false) {
      const toolbarOpts: ToolbarOptions =
        typeof options.toolbar === 'object' ? options.toolbar : {};
      this.createToolbar(toolbarOpts);
    }

    // Initialize when map is ready
    map.on('styledata', this.handleStyleData);
    map.on('mouseout', this.clearHover);
    if (map.isStyleLoaded()) {
      this.initialize();
    } else {
      map.once('load', () => {
        this.initialize();
      });
    }
  }

  /**
   * Set the active drawing mode.
   *
   * Switching modes deactivates the current mode (clearing any
   * in-progress state) and activates the new mode. A `'modechange'`
   * event is emitted on every transition.
   *
   * @param mode - `'idle'` (no interaction), `'draw-point'` / `'draw-line'` /
   *   `'draw-polygon'` / `'draw-rectangle'` / `'draw-angled-rectangle'` (create features),
   *   `'select'` (select/edit existing features), `'split'`, `'union'`,
   *   `'setback'`, `'rotate'`, `'cut'`, or `'reshape'`.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   * @throws {LibreDrawError} If `mode` is not one of the names above
   *   (`Unknown mode: <name>`). The current mode stays active and no
   *   `'modechange'` is emitted.
   *
   * @example
   * ```ts
   * draw.setMode('draw-polygon');
   * draw.on('modechange', (e) => {
   *   console.log(`${e.previousMode} -> ${e.mode}`);
   * });
   * ```
   */
  setMode(mode: ModeName): void {
    this.assertNotDestroyed();
    this.asApi(() => this.modeManager.setMode(mode));
  }

  /**
   * Get the current drawing mode.
   *
   * @returns The active mode name (e.g. `'idle'`, `'draw-polygon'`, `'draw-rectangle'`, `'select'`).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * if (draw.getMode() === 'draw-polygon') {
   *   console.log('Currently drawing');
   * }
   * ```
   */
  getMode(): ModeName {
    this.assertNotDestroyed();
    return this.modeManager.getMode();
  }

  /**
   * Get all features as an array.
   *
   * Returns every feature (points, lines, and polygons) in the store, in
   * the order they were added.
   * Each call returns deep copies: changing them does not change the
   * store or the map. Change a feature with {@link updateFeature}.
   *
   * @returns An array of all {@link LibreDrawFeature} objects.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const features = draw.getFeatures();
   * console.log(`${features.length} features on the map`);
   * ```
   */
  getFeatures(): LibreDrawFeature[] {
    this.assertNotDestroyed();
    return this.featureStore.getAll();
  }

  /**
   * Export all features as a GeoJSON FeatureCollection.
   *
   * Returns a standard GeoJSON FeatureCollection containing every feature
   * (points, lines, and polygons) in the store.
   * Each call returns deep copies: changing them does not change the
   * store or the map. Change a feature with {@link updateFeature}.
   *
   * @returns A GeoJSON {@link FeatureCollection}.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const geojson = draw.toGeoJSON();
   * console.log(JSON.stringify(geojson));
   * // { "type": "FeatureCollection", "features": [...] }
   * ```
   */
  toGeoJSON(): FeatureCollection {
    this.assertNotDestroyed();
    return this.featureStore.toGeoJSON();
  }

  /**
   * Replace all features in the store with the given GeoJSON FeatureCollection.
   *
   * Validates the whole input first (all or nothing), then clears the
   * store, the selection, and the history, and re-renders the map. Each
   * feature is validated as given and again after its coordinates are
   * rounded to `coordinatePrecision`; the rounded features are stored. No
   * `'create'` / `'delete'` events are emitted for the replaced features:
   * this is a reload, not an edit. Undo/redo history is reset after this
   * call.
   *
   * @param geojson - A GeoJSON FeatureCollection containing Point,
   *   LineString, or Polygon features.
   * @returns `{ ok: true, created, deleted }` with the new features in
   *   `created` and the previous ones in `deleted`, or
   *   `{ ok: false, reason: 'invalid-geojson', message }` when the input is
   *   not a FeatureCollection or one of its features fails validation
   *   (`message` reads `Invalid feature at index i: …`). On failure the
   *   committed features stay as they were (a drag in progress is still
   *   cancelled).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const result = draw.setFeatures({
   *   type: 'FeatureCollection',
   *   features: [{
   *     type: 'Feature',
   *     geometry: {
   *       type: 'Polygon',
   *       coordinates: [[[0,0],[10,0],[10,10],[0,10],[0,0]]]
   *     },
   *     properties: {}
   *   }]
   * });
   * if (!result.ok) console.warn(result.reason);
   * ```
   */
  setFeatures(geojson: unknown): OperationResult {
    this.assertNotDestroyed();
    // Like every method that changes features, cancel a drag even when the
    // call then fails.
    this.cancelInteraction();
    const validated = tryValidateGeoJSON(geojson, this.round);
    if (!validated.valid) {
      return { ok: false, reason: validated.reason, message: validated.message };
    }
    // getAll() already returns clones, so the result cannot alias the store.
    const previous = this.featureStore.getAll();
    const created = this.asApi(() => {
      // Cleared before the swap so that a mode restoring an uncommitted
      // preview (rotate) writes into the old data, never over the new.
      this.resetSelectionState();
      this.featureStore.setAll(validated.features);
      this.historyManager.clear();
      this.renderAllFeatures();
      this.notifyHistoryChange();
      return this.featureStore.getAll();
    });
    return { ok: true, created, updated: [], deleted: previous };
  }

  /**
   * Add features to the store from an array of GeoJSON Feature objects.
   *
   * Every feature is validated first and reported individually: invalid
   * entries (bad geometry, or an `id` that already exists in the store or
   * appears earlier in the array) come back as `{ valid: false, reason }`
   * and only the valid ones are added. Nothing is thrown for the input.
   * The added features form a **single undoable step** (one `undo()`
   * removes every feature added by this call), and a `'create'` event
   * fires for each added feature. Unlike {@link setFeatures}, existing
   * features and history are kept. There is no all-or-nothing option: to
   * get one, check each input with {@link validateFeature} and its id with
   * {@link getFeatureById} (and against the other inputs) before calling.
   *
   * Each feature is validated as given and again after its coordinates are
   * rounded to `coordinatePrecision`, and the rounded feature is stored. A
   * feature that only rounding breaks is `invalid-feature` with a `message`
   * starting `Invalid after rounding the coordinates:`.
   *
   * @param features - An array of GeoJSON Feature objects with Point,
   *   LineString, or Polygon geometry. Features without an `id` get a
   *   generated UUID.
   * @returns One {@link AddFeatureResult} per input feature, in input order.
   *   Valid entries carry the id the feature has in the store.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const results = draw.addFeatures([{
   *   type: 'Feature',
   *   geometry: {
   *     type: 'Polygon',
   *     coordinates: [[[0,0],[5,0],[5,5],[0,5],[0,0]]]
   *   },
   *   properties: { name: 'Zone A' }
   * }]);
   * results.forEach((r, i) => {
   *   if (!r.valid) console.warn(`feature ${i} rejected (${r.reason}): ${r.message}`);
   * });
   * draw.undo(); // removes every feature added above
   * ```
   */
  addFeatures(features: unknown[]): AddFeatureResult[] {
    this.assertNotDestroyed();
    // Cancelled even when every entry is then rejected.
    this.cancelInteraction();

    // Validate everything first so the valid entries can be added as
    // exactly one history step (or none when nothing passed).
    const results: AddFeatureResult[] = [];
    const accepted: { index: number; feature: LibreDrawFeature }[] = [];
    // FeatureStore.add() overwrites an existing id, so ids already in the
    // store or earlier in the array are rejected up front.
    const seenIds = new Set<string>();
    features.forEach((input, index) => {
      const validation = tryValidateFeature(input, this.round);
      if (!validation.valid) {
        results.push({
          valid: false,
          id: readInputId(input),
          reason: validation.reason,
          message: validation.message,
        });
        return;
      }
      const { feature } = validation;
      if (feature.id && (seenIds.has(feature.id) || this.featureStore.getById(feature.id))) {
        results.push({
          valid: false,
          id: feature.id,
          reason: 'duplicate-id',
          message: `Feature already exists: ${feature.id}`,
        });
        return;
      }
      if (feature.id) seenIds.add(feature.id);
      // Placeholder; the id is filled in once the store has assigned one.
      results.push({ valid: true, id: feature.id });
      accepted.push({ index, feature });
    });

    if (accepted.length === 0) return results;

    this.asApi(() => {
      const added = accepted.map(({ index, feature }) => {
        const stored = this.featureStore.add(feature);
        results[index] = { valid: true, id: stored.id };
        return stored;
      });
      this.historyManager.push(new BatchAction(added.map((feature) => new CreateAction(feature))));
      for (const feature of added) {
        this.eventBus.emit('create', { feature: cloneFeature(feature) });
      }
      this.renderAllFeatures();
      this.notifyHistoryChange();
    });
    return results;
  }

  /**
   * Check whether an object would be accepted by {@link addFeatures} /
   * {@link setFeatures}, without adding it and without throwing.
   *
   * Applies the same rules (Feature envelope, geometry type, coordinate
   * ranges, ring closure, self-intersection, holes inside the outer ring
   * without crossing or nesting) to the object as given and to its copy
   * rounded to `coordinatePrecision`. A feature that only rounding breaks
   * fails with a `message` starting `Invalid after rounding the
   * coordinates:`. Duplicate ids are not checked here because they depend
   * on the store's contents at add time.
   *
   * @param feature - The object to validate.
   * @returns `{ valid: true, feature }` with a normalized copy rounded to
   *   `coordinatePrecision` (the feature `addFeatures` would store), or
   *   `{ valid: false, reason: 'invalid-feature', message }` with the same
   *   message `addFeatures` would report for it.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const result = draw.validateFeature(candidate);
   * if (!result.valid) {
   *   showError(result.message);
   * }
   * ```
   */
  validateFeature(feature: unknown): FeatureValidationResult {
    this.assertNotDestroyed();
    return tryValidateFeature(feature, this.round);
  }

  /**
   * Get the IDs of currently selected features.
   *
   * Every mode shares one selection: select mode may hold several
   * features, union the polygons picked for the merge, rotate / split /
   * setback / cut / reshape at most their one target, and drawing modes
   * none (switching modes clears the selection). IDs are returned in the
   * order they were selected, in a new array each call.
   *
   * @returns An array of selected feature IDs.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.on('selectionchange', (e) => {
   *   const ids = draw.getSelectedFeatureIds();
   *   console.log('Selected:', ids);
   * });
   * ```
   */
  getSelectedFeatureIds(): string[] {
    this.assertNotDestroyed();
    return this.selection.getSelectedIds();
  }

  /**
   * Get a feature by its ID.
   *
   * Each call returns deep copies: changing them does not change the
   * store or the map. Change a feature with {@link updateFeature}.
   *
   * @param id - The unique identifier of the feature.
   * @returns The feature, or `undefined` if not found.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const feature = draw.getFeatureById('abc-123');
   * if (feature) {
   *   console.log(feature.geometry.coordinates);
   * }
   * ```
   */
  getFeatureById(id: string): LibreDrawFeature | undefined {
    this.assertNotDestroyed();
    return this.featureStore.getById(id);
  }

  /**
   * Get the area of a stored polygon in square meters, holes subtracted.
   *
   * The area is computed from the stored coordinates, on a sphere with the
   * mean Earth radius (`@turf/area`) unless the `measureArea` option selects
   * the GRS80 ellipsoid or supplies another calculation. Committed shapes are rounded to
   * `coordinatePrecision`; during a drag or a rotate preview the store holds
   * the uncommitted shape on screen, which is rounded only when it is
   * committed, so the area is that of the unrounded shape. Nothing is
   * cached: call it again after an `update`, `undo`, or other change to get
   * the new area.
   *
   * @param id - The unique identifier of the feature.
   * @returns The area in square meters, or `undefined` if the feature is
   *   not found or is not a Polygon.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   * @throws Anything the `measureArea` option throws.
   *
   * @example
   * ```ts
   * const area = draw.getArea('abc-123');
   * if (area !== undefined) {
   *   console.log(`${(area / 10000).toFixed(2)} ha`);
   * }
   * ```
   */
  getArea(id: string): number | undefined {
    this.assertNotDestroyed();
    return featureArea(this.featureStore.getById(id), this.measureArea);
  }

  /**
   * Delete a feature by its ID.
   *
   * Removes the feature from the store, records a {@link DeleteAction}
   * in the history (making it undoable), and emits a `'delete'` event.
   * If the feature is currently selected, that id is removed from the
   * selection; other selected features stay selected.
   *
   * @param id - The unique identifier of the feature to delete.
   * @returns The deleted feature, or `undefined` if not found.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const deleted = draw.deleteFeature('abc-123');
   * if (deleted) {
   *   draw.undo(); // restores the deleted feature
   * }
   * ```
   */
  deleteFeature(id: string): LibreDrawFeature | undefined {
    this.assertNotDestroyed();
    return this.asApi(() => this.removeFeature(id));
  }

  /**
   * Replace a feature's geometry and/or properties.
   *
   * The change is validated like {@link addFeatures} input, recorded as
   * one undoable step, and reported with an `'update'` event
   * (`origin: 'api'`). `properties` is a full replacement, not a merge.
   * A feature that is selected keeps its selection; vertex handles and the
   * rotation base follow the new shape.
   *
   * @param id - The feature to change.
   * @param patch - `{ geometry?, properties? }`; see {@link UpdateFeaturePatch}.
   * @returns `{ ok: true, updated: [feature] }`, or `{ ok: false, reason }`
   *   with `'not-found'`, `'geometry-type-mismatch'`, `'empty-patch'`, or
   *   `'invalid-feature'` (the validation message is in `message`). On
   *   failure the committed features stay as they were (a drag in progress
   *   is still cancelled).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const result = draw.updateFeature('abc-123', { properties: { crop: 'wheat' } });
   * if (!result.ok) console.warn(result.reason);
   * ```
   */
  updateFeature(id: string, patch: UpdateFeaturePatch): OperationResult {
    this.assertNotDestroyed();
    const result = this.asEdit(() => updateFeatureOperation(this.modeContext, id, patch));
    if (result.ok) this.syncAfterExternalChange();
    return result;
  }

  /**
   * Rotate a Polygon or LineString around its area centroid.
   *
   * Same computation as the rotate mode (screen-space rotation in Web
   * Mercator, positive angles clockwise). Recorded as one undoable step and
   * reported with a `'rotate'` event (`origin: 'api'`); undo / redo report
   * `'update'`. If the feature is selected in rotate mode, the next
   * interactive rotation starts from the new shape.
   *
   * @param id - The feature to rotate.
   * @param angleDeg - Relative angle in degrees, positive clockwise.
   * @returns `{ ok: true, updated: [feature] }`, or `{ ok: false, reason }`
   *   with `'not-found'`, `'not-rotatable'` (Point), `'no-rotation'`
   *   (0, a multiple of 360, a non-finite angle, or an angle so small that
   *   the rotated shape rounds back to the current one), or, when the rotated
   *   shape fails validation (near the antimeridian or the poles it can
   *   leave the coordinate range), the same code as the `'editrejected'`
   *   event it also emits, with the validation message in `message`.
   *   On failure the committed features stay as they were (a drag in
   *   progress is still cancelled).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.rotate('abc-123', 90);
   * draw.undo(); // back to the original orientation
   * ```
   */
  rotate(id: string, angleDeg: number): OperationResult {
    this.assertNotDestroyed();
    const result = this.asEdit(() => rotateOperation(this.modeContext, id, angleDeg));
    if (result.ok) this.syncAfterExternalChange();
    return result;
  }

  /**
   * Split a Polygon or LineString along the line through two points, or a
   * Polygon along a line parallel to one of its edges.
   *
   * Same computation as the [`split` mode]: a Polygon is cut where the
   * extended line crosses its outer ring exactly twice, a LineString at its
   * first crossing. With `{ edge, distance }` or `{ edge, area }` a Polygon is
   * cut along the line {@link setback} uses, and the part along the edge comes first in
   * `created`. The two parts get fresh ids and a copy of the original's
   * properties. Recorded as one undoable step and reported with a `'split'`
   * event (`origin: 'api'`); a geometric failure also emits `'splitfailed'`
   * as the mode does. If the original is selected, the selection is dropped.
   *
   * @param id - The feature to split.
   * @param line - Two positions `[start, end]` defining the split line, or an
   *   {@link EdgeSplit}: the edge, and the distance inward from it in meters or
   *   the area between the edge and the line in square meters.
   * @returns `{ ok: true, created: [a, b], deleted: [original] }`, or
   *   `{ ok: false, reason }` with `'not-found'`, `'not-splittable'` (a
   *   Point), or a {@link SplitFailReason} (a part that fails validation
   *   is `'invalid-result'`); with an edge, `'not-polygon'`,
   *   `'invalid-edge'`, `'invalid-distance'`, `'invalid-area'` or
   *   `'invalid-amount'` in place of `'not-splittable'`. On failure the committed features
   *   stay as they were (a drag in progress is still cancelled).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const result = draw.split('abc-123', [
   *   [139.70, 35.65],
   *   [139.72, 35.67],
   * ]);
   * if (result.ok) console.log(result.created.map((f) => f.id)); // two new ids
   *
   * draw.split('def-456', { edge: { index: 2 }, distance: 10 }); // 10 m from edge 2
   * draw.split('ghi-789', { edge: { index: 2 }, area: 200 }); // 200 m² along edge 2
   * ```
   */
  split(id: string, line: [Position, Position] | EdgeSplit): OperationResult {
    this.assertNotDestroyed();
    const result = this.asEdit(() => splitOperation(this.modeContext, id, line));
    if (result.ok) this.syncAfterExternalChange();
    return result;
  }

  /**
   * Move one edge of a Polygon inward, by a distance in meters or by the
   * area to cut off.
   *
   * Same computation as the [`setback` mode]: the ring is split along the
   * offset line and the band on the edge's side is discarded. The result
   * gets a fresh id and a copy of the original's properties. Recorded as
   * one undoable step and reported with a `'setback'` event
   * (`origin: 'api'`); a geometric failure also emits `'setbackfailed'` as
   * the mode does. Works without the toolbar: the amount is a parameter,
   * not the input field's value.
   *
   * @param id - The Polygon to set back.
   * @param edge - The edge to move; see {@link EdgeRef}. Only the outer
   *   ring is supported.
   * @param amount - Offset distance in meters, greater than zero, measured on
   *   the ground at a right angle to the edge; or `{ area }`, the area to cut
   *   off in square meters, measured as {@link getArea} does (a
   *   `measureArea` function is called repeatedly to find the line).
   * @returns `{ ok: true, created: [result], deleted: [original] }`, or
   *   `{ ok: false, reason }` with `'not-found'`, `'not-polygon'`,
   *   `'invalid-edge'`, `'invalid-distance'`, `'invalid-area'`,
   *   `'invalid-amount'`, `'has-holes'`, or `'invalid-result'` (also when no
   *   line cuts off the area, or the result rounds back to the original
   *   outline). On failure the committed features
   *   stay as they were (a drag in progress is still cancelled).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.setback('abc-123', { index: 2 }, 10); // edge 2, 10 m inward
   * draw.setback('def-456', { index: 2 }, { area: 200 }); // cuts off 200 m²
   * draw.undo();
   * ```
   */
  setback(id: string, edge: EdgeRef, amount: number | { area: number }): OperationResult {
    this.assertNotDestroyed();
    const result = this.asEdit(() => setbackOperation(this.modeContext, id, edge, amount));
    if (result.ok) this.syncAfterExternalChange();
    return result;
  }

  /**
   * Merge two or more Polygons into one.
   *
   * Same computation as the [`union` mode]: all polygons are merged at
   * once, the merged polygon gets a fresh id and a copy of the first
   * polygon's properties, and only a single Polygon without holes counts as
   * success. If any polygon does not connect to the others, nothing is
   * merged. Recorded as one undoable step and reported with a `'union'`
   * event (`origin: 'api'`); a geometric failure also emits `'unionfailed'`
   * as the mode does.
   *
   * @param ids - Two or more distinct feature ids (duplicates are ignored),
   *   in the order that decides whose properties survive.
   * @returns `{ ok: true, created: [merged], deleted: [...sources] }`, or
   *   `{ ok: false, reason }` with `'unsupported-count'`, `'not-found'`, or a
   *   {@link UnionFailReason}. On failure the committed features
   *   stay as they were (a drag in progress is still cancelled).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const result = draw.union(['a', 'b', 'c']);
   * if (!result.ok) console.warn(result.reason); // e.g. 'disjoint'
   * ```
   */
  union(ids: string[]): OperationResult {
    this.assertNotDestroyed();
    const result = this.asEdit(() => unionOperation(this.modeContext, ids));
    if (result.ok) this.syncAfterExternalChange();
    return result;
  }

  /**
   * Cut the area of a ring out of a Polygon.
   *
   * Same computation as the [`cut` mode]: a cutter inside the polygon
   * makes a hole, one across its boundary makes a notch, and one that cuts
   * it apart leaves several pieces. One remaining piece keeps the
   * polygon's id; several pieces get fresh ids and a copy of its
   * properties each. Existing holes are kept (and grow or merge where the
   * cutter meets them). Recorded as one undoable step and reported with a
   * `'cut'` event (`origin: 'api'`); a geometric failure also emits
   * `'cutfailed'` as the mode does. If the polygon is selected, the
   * selection is dropped when it is replaced.
   *
   * @param id - The Polygon to cut.
   * @param cutter - The ring to cut out, as positions; the closing position
   *   may be omitted. It needs three distinct vertices and must not cross
   *   itself.
   * @returns `{ ok: true, updated: [piece] }` when one piece remains,
   *   `{ ok: true, created: [...pieces], deleted: [original] }` when the
   *   polygon was cut apart, or `{ ok: false, reason }` with `'not-found'`,
   *   `'not-polygon'`, `'invalid-cutter'`, or a {@link CutFailReason}.
   *   On failure the committed features stay as they were (a drag in
   *   progress is still cancelled).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const result = draw.cut('abc-123', [
   *   [139.700, 35.660],
   *   [139.702, 35.660],
   *   [139.702, 35.662],
   *   [139.700, 35.662],
   * ]);
   * if (result.ok) console.log(result.updated[0]?.geometry.coordinates.length); // 2: a hole
   * ```
   */
  cut(id: string, cutter: Position[]): OperationResult {
    this.assertNotDestroyed();
    const result = this.asEdit(() => cutOperation(this.modeContext, id, cutter));
    if (result.ok) this.syncAfterExternalChange();
    return result;
  }

  /**
   * Replace part of a Polygon's outer ring with a line.
   *
   * Same computation as the [`reshape` mode]: the line must cross the
   * outer ring exactly twice, and the ring between the two crossings is
   * replaced by the line. A line running outside the polygon adds area; one
   * running inside removes it, keeping the larger piece. The ends of the
   * line beyond the crossings are ignored, and may also end exactly on the
   * ring. The polygon keeps its id, properties, and holes (which must still
   * fit inside). Recorded as one undoable step and reported with a
   * `'reshape'` event (`origin: 'api'`); undo and redo report `'update'`.
   * A geometric failure also emits `'reshapefailed'` as the mode does.
   *
   * @param id - The Polygon to reshape.
   * @param line - The new stretch of boundary, as at least two positions.
   * @returns `{ ok: true, updated: [reshaped] }`, or `{ ok: false, reason }`
   *   with `'not-found'`, `'not-polygon'`, `'invalid-line'`, or a
   *   {@link ReshapeFailReason}. On failure the committed features
   *   stay as they were (a drag in progress is still cancelled).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * // Push the east side of a square out to a point.
   * const result = draw.reshape('abc-123', [
   *   [139.701, 35.6605],
   *   [139.704, 35.661],
   *   [139.701, 35.6615],
   * ]);
   * if (!result.ok) console.warn(result.reason);
   * ```
   */
  reshape(id: string, line: Position[]): OperationResult {
    this.assertNotDestroyed();
    const result = this.asEdit(() => reshapeOperation(this.modeContext, id, line));
    if (result.ok) this.syncAfterExternalChange();
    return result;
  }

  /**
   * Programmatically select a feature by its ID.
   *
   * Switches to select mode if not already active. When no feature has
   * that id nothing happens: the mode and the selection stay as they are
   * and no event is emitted.
   *
   * @param id - The unique identifier of the feature to select.
   * @returns `true` if the feature was selected, `false` if no feature
   *   has that id.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * if (draw.selectFeature('abc-123')) {
   *   console.log(draw.getSelectedFeatureIds()); // ['abc-123']
   *   console.log(draw.getMode()); // 'select'
   * }
   * ```
   */
  selectFeature(id: string): boolean {
    this.assertNotDestroyed();

    // Checked before entering select mode so an unknown id changes nothing.
    if (!this.featureStore.getById(id)) {
      return false;
    }

    this.asApi(() => {
      if (this.modeManager.getMode() !== 'select') {
        this.modeManager.setMode('select');
      }
      this.selectMode.selectFeature(id);
    });
    return true;
  }

  /**
   * Programmatically select several features at once.
   *
   * Switches to select mode if not already active and replaces the
   * selection with `ids` (duplicates are ignored). Point, LineString and
   * Polygon features can be mixed. With more than one feature selected no
   * vertex handles are shown; a drag moves them all and Delete removes them
   * all. When `ids` is empty or any id is unknown nothing happens: the mode
   * and the selection stay as they are and no event is emitted.
   *
   * @param ids - The unique identifiers of the features to select.
   * @returns `true` if the features were selected, `false` if `ids` is
   *   empty or contains an id with no feature.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * if (draw.selectFeatures(['a', 'b'])) {
   *   console.log(draw.getSelectedFeatureIds()); // ['a', 'b']
   * }
   * ```
   */
  selectFeatures(ids: string[]): boolean {
    this.assertNotDestroyed();

    // Checked before entering select mode so a bad list changes nothing.
    if (ids.length === 0 || ids.some((id) => !this.featureStore.getById(id))) {
      return false;
    }

    this.asApi(() => {
      if (this.modeManager.getMode() !== 'select') {
        this.modeManager.setMode('select');
      }
      this.selectMode.selectFeatures(ids);
    });
    return true;
  }

  /**
   * Clear the current feature selection.
   *
   * Deselects all features, removes vertex handles, and emits
   * a `'selectionchange'` event. In rotate mode this also discards any
   * uncommitted rotation preview, in split / setback mode the
   * half-finished operation on the target, and in cut / reshape mode the
   * cutter or the line being drafted. No-op if nothing is selected.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.selectFeature('abc-123');
   * draw.clearSelection();
   * console.log(draw.getSelectedFeatureIds()); // []
   * ```
   */
  clearSelection(): void {
    this.assertNotDestroyed();
    this.asApi(() => this.selection.clear());
  }

  /**
   * Finalize the in-progress draft of the active drawing mode.
   *
   * On success, a feature is added to the store, a `'create'` event fires,
   * and a `'draftchange'` event with `vertexCount: 0` is emitted. The mode
   * remains active so the user can start a new draft.
   *
   * In `'cut'` mode, finishing closes the cutter and runs the cut instead
   * of adding a feature: a `'cut'` event fires on success, a `'cutfailed'`
   * event on failure. The cutter is discarded either way; the selection is
   * cleared on success and the target stays selected on failure. In
   * `'reshape'` mode, finishing runs the reshape with the line in the same
   * way (`'reshape'` / `'reshapefailed'`).
   *
   * In `'draw-rectangle'` and `'draw-angled-rectangle'` modes this always
   * returns `false`: the rectangle is only defined once its last point
   * (the second corner, or the third point that sets the width) is clicked.
   *
   * @returns `true` if the draft was finalized (in `'cut'` / `'reshape'`
   *   mode: if the operation succeeded), `false` if it could not be
   *   (non-drawing mode, insufficient vertices, or a polygon whose closing
   *   would produce a self-intersection).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.setMode('draw-polygon');
   * // ... user clicks to add vertices ...
   * if (draw.finishDrawing()) {
   *   draw.setMode('idle');
   * }
   * ```
   */
  finishDrawing(): boolean {
    this.assertNotDestroyed();
    const mode = this.modeManager.getCurrentMode();
    if (!isDraftCapableMode(mode)) return false;
    return this.asApi(() => mode.finishDrawing());
  }

  /**
   * Discard the in-progress draft of the active drawing mode.
   *
   * Clears the preview, resets the vertex list, and emits a `'draftchange'` event with
   * `vertexCount: 0`. The mode remains active; to exit drawing use
   * {@link setMode} afterwards. In `'cut'` and `'reshape'` modes it
   * discards the cutter or the line and keeps the target selected. In
   * other modes, and in `'cut'` / `'reshape'` before a target is selected,
   * this is a no-op.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.cancelDrawing(); // discard in-progress polygon
   * ```
   */
  cancelDrawing(): void {
    this.assertNotDestroyed();
    const mode = this.modeManager.getCurrentMode();
    if (!isDraftCapableMode(mode)) return;
    this.asApi(() => mode.cancelDrawing());
  }

  /**
   * Get the number of vertices in the current draft.
   *
   * @returns The draft vertex count for the active drawing mode (in
   *   `'cut'` / `'reshape'` mode: of the cutter or the line; `1` while a
   *   rectangle's first corner is placed), or `0` when no drawing mode is
   *   active or no target is selected yet.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.on('draftchange', () => {
   *   const count = draw.getDraftVertexCount();
   *   console.log(`draft has ${count} vertices`);
   * });
   * ```
   */
  getDraftVertexCount(): number {
    this.assertNotDestroyed();
    const mode = this.modeManager.getCurrentMode();
    if (!isDraftCapableMode(mode)) return 0;
    return mode.getDraftVertexCount();
  }

  /**
   * Choose how the drawing modes take a point.
   *
   * - `'tap'` (default): a click or tap on the map places the point.
   * - `'reticle'`: while a drawing mode (`'draw-point'`, `'draw-line'`,
   *   `'draw-polygon'`, `'draw-rectangle'`, `'draw-angled-rectangle'`) is
   *   active, a crosshair is shown at the center of the map and an
   *   "Add point" button at the bottom. The map pans freely, clicks and taps
   *   on it place nothing, and the button places a point at the crosshair
   *   under the same rules as a tap (snapping; the first or last vertex
   *   finishes). In `'cut'` and `'reshape'` modes the target is picked by
   *   click or tap, and the crosshair drafts the cutter or the line once a
   *   target is selected. Other modes keep working with taps and clicks.
   *
   * The setting is kept across mode changes. Changing it while drawing keeps
   * the draft.
   *
   * @param method - `'tap'` or `'reticle'`.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   * @throws {LibreDrawError} If `method` is not `'tap'` or `'reticle'`
   *   (`Unsupported input method: <value>`). The current method stays.
   *
   * @example
   * ```ts
   * draw.setInputMethod('reticle');
   * draw.setMode('draw-polygon');
   * ```
   */
  setInputMethod(method: InputMethod): void {
    this.assertNotDestroyed();
    if (!isInputMethod(method)) {
      throw new LibreDrawError(
        `Unsupported input method: ${String(method)}. Use 'tap' or 'reticle'.`
      );
    }
    this.applyInputMethod(method);
  }

  /**
   * Take back the last placed point of the in-progress draft, as a touch
   * long press does.
   *
   * - `'draw-polygon'` / `'draw-line'` / `'cut'` / `'reshape'`: removes the
   *   last vertex.
   * - `'draw-rectangle'`: discards the first corner.
   * - `'draw-angled-rectangle'`: removes the last base-edge point (2 → 1 → 0).
   *
   * Emits `'draftchange'` when a point was removed. The mode stays active.
   *
   * @returns `true` when a point was removed; `false` when the draft is
   *   empty or no drawing mode with a draft is active.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * undoButton.onclick = () => draw.undoLastVertex();
   * ```
   */
  undoLastVertex(): boolean {
    this.assertNotDestroyed();
    const mode = this.modeManager.getCurrentMode();
    if (!isDraftCapableMode(mode)) return false;
    const removed = this.asApi(() => mode.undoLastVertex());
    // Point the preview at the reticle again (no-op with tap input).
    if (removed) this.reticleInput.syncPreview();
    return removed;
  }

  /**
   * Get how the drawing modes take a point.
   *
   * @returns `'tap'` or `'reticle'`.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   */
  getInputMethod(): InputMethod {
    this.assertNotDestroyed();
    return this.inputMethod;
  }

  /**
   * Set the distance the setback mode previews and applies.
   *
   * This is the value behind the toolbar's distance field, so it also
   * works with `toolbar: false`; with the toolbar, the field shows the new
   * value. A preview in progress is redrawn with it. It replaces an area set
   * by {@link setSetbackArea}. The {@link setback} method takes its own
   * amount and is not affected.
   *
   * @param meters - Distance in meters, greater than zero.
   * @returns `true` if the distance was set, `false` if `meters` is not a
   *   finite positive number (nothing changes).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const draw = new LibreDraw(map, { toolbar: false });
   * draw.setSetbackDistance(25);
   * draw.setMode('setback'); // the preview and Enter use 25 m
   * ```
   */
  setSetbackDistance(meters: number): boolean {
    this.assertNotDestroyed();
    if (!Number.isFinite(meters) || meters <= 0) return false;
    this.setbackDistance = meters;
    this.toolbar?.setSetbackDistance(meters);
    this.setbackMode.onDistanceChange(meters);
    return true;
  }

  /**
   * Turn topological editing on or off.
   *
   * While it is on, moving, inserting, or deleting a vertex of the selected
   * polygon in `select` mode does the same to every other polygon with a
   * vertex at exactly the same position, so a shared boundary stays shared.
   * The change applies from the next vertex drag or delete; a drag in
   * progress keeps the setting it started with.
   *
   * @param enabled - `true` to edit shared vertices together.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * linkToggle.addEventListener('change', () => {
   *   draw.setTopologicalEditing(linkToggle.checked);
   * });
   * ```
   */
  setTopologicalEditing(enabled: boolean): void {
    this.assertNotDestroyed();
    this.topologicalEditing = enabled;
  }

  /**
   * Get whether topological editing is on.
   *
   * @returns `true` while shared polygon vertices are edited together
   *   (`false` until turned on by the `topologicalEditing` option or
   *   {@link setTopologicalEditing}).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   */
  getTopologicalEditing(): boolean {
    this.assertNotDestroyed();
    return this.topologicalEditing;
  }

  /**
   * Get the distance the setback mode previews and applies.
   *
   * @returns The last distance set, in meters, also while an area applies in
   *   its place ({@link getSetbackArea}). 10 until changed by
   *   {@link setSetbackDistance} or the toolbar's field.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * distanceField.value = String(draw.getSetbackDistance());
   * ```
   */
  getSetbackDistance(): number {
    this.assertNotDestroyed();
    return this.setbackDistance;
  }

  /**
   * Set the area the setback mode previews and cuts, in place of the distance.
   *
   * The area applies until {@link setSetbackDistance} or the toolbar sets a
   * distance again. It is the value behind the toolbar's field while its
   * unit is square meters, so it also works with `toolbar: false`. No line is
   * previewed while the picked edge cannot be moved to cut that area.
   *
   * @param squareMeters - Area on the edge's side of the line, in square
   *   meters, greater than zero; measured as {@link getArea} does.
   * @returns `true` if the area was set, `false` if `squareMeters` is not a
   *   finite positive number (nothing changes).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.setSetbackArea(200);
   * draw.setMode('setback'); // the preview and Enter cut 200 m²
   * ```
   */
  setSetbackArea(squareMeters: number): boolean {
    this.assertNotDestroyed();
    if (!Number.isFinite(squareMeters) || squareMeters <= 0) return false;
    this.toolbar?.setSetbackArea(squareMeters);
    this.setbackMode.onAreaChange(squareMeters);
    return true;
  }

  /**
   * Get the area the setback mode previews and cuts.
   *
   * @returns Area in square meters, or `undefined` while the mode uses the
   *   distance ({@link getSetbackDistance}).
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   */
  getSetbackArea(): number | undefined {
    this.assertNotDestroyed();
    return this.setbackMode.area;
  }

  /**
   * Choose what the setback mode does at the line it previews.
   *
   * - `'setback'` (default): discards the band along the edge, as
   *   {@link setback} does.
   * - `'split'`: keeps both parts, as {@link split} does with an edge and a
   *   distance, and emits `'split'` instead of `'setback'`.
   *
   * This is the choice in the toolbar's setback popup, so it also works with
   * `toolbar: false`; with the toolbar, the popup shows the new choice.
   *
   * @param operation - `'setback'` or `'split'`.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   * @throws {LibreDrawError} If `operation` is neither value. The current
   *   one stays.
   *
   * @example
   * ```ts
   * draw.setSetbackOperation('split');
   * draw.setMode('setback'); // Enter splits at the previewed line
   * ```
   */
  setSetbackOperation(operation: SetbackOperation): void {
    this.assertNotDestroyed();
    if (operation !== 'setback' && operation !== 'split') {
      throw new LibreDrawError(
        `Unsupported setback operation: ${String(operation)}. Use 'setback' or 'split'.`
      );
    }
    this.setbackMode.operation = operation;
    this.toolbar?.setSetbackOperation(operation);
  }

  /**
   * Get what the setback mode does at the line it previews.
   *
   * @returns `'setback'` until changed by {@link setSetbackOperation} or the
   *   toolbar's setback popup.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   */
  getSetbackOperation(): SetbackOperation {
    this.assertNotDestroyed();
    return this.setbackMode.operation;
  }

  /**
   * Get the edge the person picked in the setback mode.
   *
   * In `'setback'` mode the person clicks a polygon, then an edge, and the
   * mode previews the offset. This returns that edge so a UI of your own
   * can apply it with `setback(id, edge, amount)`, as the toolbar's
   * execute button does.
   *
   * @returns The picked edge of the selected polygon, or `undefined` when
   *   no edge is picked: outside setback mode, before the person picks one,
   *   and after the setback runs or is cancelled.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const edge = draw.getSetbackEdge();
   * const [id] = draw.getSelectedFeatureIds();
   * if (edge && id) draw.setback(id, edge, draw.getSetbackDistance());
   * ```
   */
  getSetbackEdge(): EdgeRef | undefined {
    this.assertNotDestroyed();
    if (this.modeManager.getMode() !== 'setback') return undefined;
    return this.setbackMode.getSelectedEdge();
  }

  /**
   * Replace the layers LibreDraw draws with.
   *
   * The current layers leave the map and the given definitions are added
   * on top of the map's layers, in array order. Each reads one of the
   * sources in {@link SOURCE_IDS}; pass {@link DEFAULT_LAYERS} to go back to
   * the default look. The definitions survive a `map.setStyle()`. LibreDraw
   * does not check them: MapLibre reports a bad definition with its
   * `error` event.
   *
   * @param layers - The layer definitions. The array is copied.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * import { DEFAULT_LAYERS, SOURCE_IDS } from '@sindicum/libre-draw';
   *
   * // Fill polygons by their own `color` property, in place of the default fill.
   * draw.setLayers(
   *   DEFAULT_LAYERS.map((layer) =>
   *     layer.id === 'libre-draw-fill'
   *       ? {
   *           id: 'parcel-fill',
   *           type: 'fill',
   *           source: SOURCE_IDS.FEATURES,
   *           filter: ['==', ['geometry-type'], 'Polygon'],
   *           paint: { 'fill-color': ['coalesce', ['get', 'color'], '#888'] },
   *         }
   *       : layer
   *   )
   * );
   * ```
   */
  setLayers(layers: LibreDrawLayer[]): void {
    this.assertNotDestroyed();
    this.renderManager.setLayers(layers);
  }

  /**
   * Undo the last action.
   *
   * Reverts the most recent action and updates the map rendering. If a
   * feature is selected and its geometry changes, vertex handles are
   * refreshed.
   *
   * @returns `true` if an action was undone, `false` if nothing to undo.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * if (draw.undo()) {
   *   console.log('Action undone');
   * }
   * ```
   */
  undo(): boolean {
    this.assertNotDestroyed();
    return this.asApi(() => this.performUndo());
  }

  /**
   * Redo the last undone action.
   *
   * Re-applies the most recently undone action. The redo stack is
   * cleared whenever a new action is performed.
   *
   * @returns `true` if an action was redone, `false` if nothing to redo.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.undo();
   * draw.redo(); // re-applies the undone action
   * ```
   */
  redo(): boolean {
    this.assertNotDestroyed();
    return this.asApi(() => this.performRedo());
  }

  /**
   * Whether {@link undo} would undo something.
   *
   * Reads the history without changing it. The same value arrives with
   * every `historychange` event, which is the way to keep an undo button
   * in sync; call this for a one-off check.
   *
   * @returns `true` if there is an action to undo.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * undoButton.disabled = !draw.canUndo();
   * ```
   */
  canUndo(): boolean {
    this.assertNotDestroyed();
    return this.historyManager.canUndo();
  }

  /**
   * Whether {@link redo} would redo something.
   *
   * Reads the history without changing it. The same value arrives with
   * every `historychange` event.
   *
   * @returns `true` if there is an undone action to redo.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * redoButton.disabled = !draw.canRedo();
   * ```
   */
  canRedo(): boolean {
    this.assertNotDestroyed();
    return this.historyManager.canRedo();
  }

  /**
   * Register an event listener.
   *
   * Supported events: `'create'`, `'update'`, `'delete'`, `'split'`,
   * `'splitfailed'`, `'setback'`, `'setbackfailed'`, `'union'`, `'unionfailed'`, `'cut'`,
   * `'cutfailed'`, `'reshape'`, `'reshapefailed'`, `'rotate'`, `'selectionchange'`,
   * `'modechange'`, `'draftchange'`, `'historychange'`, `'editrejected'`.
   *
   * @param type - The event type to listen for.
   * @param listener - The callback to invoke when the event fires.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * draw.on('create', (e) => console.log('Created:', e.feature.id));
   * draw.on('update', (e) => console.log('Updated:', e.feature.id));
   * draw.on('delete', (e) => console.log('Deleted:', e.feature.id));
   * draw.on('split', (e) => console.log('Split:', e.originalFeature.id));
   * draw.on('splitfailed', (e) => console.log('Split failed:', e.reason));
   * draw.on('union', (e) => console.log('Merged into:', e.feature.id));
   * draw.on('unionfailed', (e) => console.log('Union failed:', e.reason));
   * draw.on('selectionchange', (e) => console.log('Selected:', e.selectedIds));
   * draw.on('modechange', (e) => console.log(`${e.previousMode} -> ${e.mode}`));
   * draw.on('draftchange', (e) => console.log('Draft vertices:', e.vertexCount));
   * draw.on('historychange', (e) => console.log('Can undo:', e.canUndo));
   * ```
   */
  on<K extends keyof LibreDrawEventMap>(
    type: K,
    listener: (payload: LibreDrawEventMap[K]) => void
  ): void {
    this.assertNotDestroyed();
    this.eventBus.on(type, listener);
  }

  /**
   * Remove an event listener.
   *
   * The listener must be the same function reference passed to {@link on}.
   *
   * @param type - The event type to stop listening for.
   * @param listener - The callback to remove.
   *
   * @throws {LibreDrawError} If this instance has been destroyed.
   *
   * @example
   * ```ts
   * const handler = (e: CreateEvent) => console.log(e.feature);
   * draw.on('create', handler);
   * draw.off('create', handler);
   * ```
   */
  off<K extends keyof LibreDrawEventMap>(
    type: K,
    listener: (payload: LibreDrawEventMap[K]) => void
  ): void {
    this.assertNotDestroyed();
    this.eventBus.off(type, listener);
  }

  /**
   * Destroy the LibreDraw instance, cleaning up all resources.
   *
   * Removes all event listeners first, so nothing is emitted while the
   * instance is torn down; then leaves the active mode, removes all map
   * layers/sources, clears the history and feature store, and removes the
   * toolbar. Drag pan, double-click zoom and box zoom are put back to the
   * state they had when the instance was created. After calling destroy,
   * all other methods will throw {@link LibreDrawError}. Calling destroy
   * on an already-destroyed instance is a no-op.
   *
   * @example
   * ```ts
   * draw.destroy();
   * // draw.getFeatures(); // throws LibreDrawError
   * ```
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    this.map.off('styledata', this.handleStyleData);
    this.map.off('mouseout', this.clearHover);
    this.eventBus.removeAllListeners();
    this.modeManager.setMode('idle');
    this.restoreMapInteractions();
    this.inputHandler.destroy();
    this.reticleInput.destroy();
    this.reticleOverlay.destroy();
    this.renderManager.destroy();
    this.historyManager.clear();
    this.featureStore.clear();

    if (this.toolbar) {
      this.toolbar.destroy();
      this.toolbar = null;
    }
  }

  /**
   * Run `fn` with events stamped `origin: 'api'`.
   *
   * The previous value is restored afterwards (also on throw) so the call
   * is re-entrant: a public method invoked from inside a `'user'` event
   * listener stamps only its own events, and the remaining user-originated
   * events keep `'user'` once it returns.
   */
  private asApi<T>(fn: () => T): T {
    const previous = this.eventOrigin;
    this.eventOrigin = 'api';
    try {
      return fn();
    } finally {
      this.eventOrigin = previous;
    }
  }

  /**
   * {@link asApi} for a public method that changes the store: the drag or
   * preview in progress is cancelled first, so the call reads committed
   * shapes and no preview is left behind.
   */
  private asEdit<T>(fn: () => T): T {
    return this.asApi(() => {
      this.cancelInteraction();
      return fn();
    });
  }

  /**
   * Cancel the active mode's drag or preview, whichever feature it moves,
   * putting the committed shapes back without history or events. Every
   * change to the store from outside the mode goes through this first.
   */
  private cancelInteraction(): void {
    this.modeManager.getCurrentMode()?.cancelInteraction?.();
  }

  /**
   * Delete a feature without touching the event origin;
   * {@link deleteFeature} wraps this in `asApi`.
   */
  private removeFeature(id: string): LibreDrawFeature | undefined {
    // Cancelled first, also for an unknown id, so the history, the event,
    // and the return value never carry a preview.
    this.cancelInteraction();
    if (!this.featureStore.getById(id)) return undefined;

    this.selection.remove(id);
    const feature = this.featureStore.getById(id);
    if (!feature) return undefined;

    this.featureStore.remove(id);
    const action = new DeleteAction(feature);
    this.historyManager.push(action);
    this.eventBus.emit('delete', { feature: cloneFeature(feature) });
    this.renderAllFeatures();
    this.notifyHistoryChange();

    return feature;
  }

  /**
   * Undo without touching the event origin.
   * Shared by the public `undo()`, the toolbar button, and the shortcut.
   */
  private performUndo(): boolean {
    if (!this.historyManager.canUndo()) return false;
    this.cancelInteraction();
    const action = this.historyManager.undo(this.featureStore);
    if (action) {
      this.syncAfterExternalChange();
      this.notifyHistoryChange();
      this.emitUndoEvent(action);
    }
    return action !== null;
  }

  /**
   * Redo without touching the event origin.
   */
  private performRedo(): boolean {
    if (!this.historyManager.canRedo()) return false;
    this.cancelInteraction();
    const action = this.historyManager.redo(this.featureStore);
    if (action) {
      this.syncAfterExternalChange();
      this.notifyHistoryChange();
      this.emitRedoEvent(action);
    }
    return action !== null;
  }

  /**
   * Bring the screen and the active selection in line with the store after
   * it changed behind the modes' back (undo / redo, an operation called
   * from the API). Selection bases are re-read, never written back.
   */
  private syncAfterExternalChange(): void {
    this.renderAllFeatures();
    this.selection.retain((id) => this.featureStore.getById(id) !== undefined);
    this.modeManager.getCurrentMode()?.refreshFromStore?.();
  }

  /**
   * Initialize rendering and input handling after the map is ready.
   */
  private initialize(): void {
    if (this.destroyed) return;
    this.renderManager.initialize();
    if (!this.inputEnabled) {
      this.inputHandler.enable();
      this.reticleInput.enable();
      this.inputEnabled = true;
    }
    this.renderAllFeatures();
    this.syncReticle();
  }

  /**
   * Render all features from the store to the map.
   */
  private renderAllFeatures(): void {
    const features = this.featureStore.getAll();
    this.renderManager.render(features);
  }

  /**
   * Create the toolbar UI.
   */
  private createToolbar(options: ToolbarOptions): void {
    this.toolbar = new Toolbar(
      this.map,
      {
        onDrawPointClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'draw-point' ? 'idle' : 'draw-point');
        },
        onDrawLineClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'draw-line' ? 'idle' : 'draw-line');
        },
        onDrawPolygonClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'draw-polygon' ? 'idle' : 'draw-polygon');
        },
        onDrawRectangleClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'draw-rectangle' ? 'idle' : 'draw-rectangle');
        },
        onDrawAngledRectangleClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(
            current === 'draw-angled-rectangle' ? 'idle' : 'draw-angled-rectangle'
          );
        },
        onInputMethodClick: () => {
          this.applyInputMethod(this.inputMethod === 'reticle' ? 'tap' : 'reticle');
        },
        onSelectClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'select' ? 'idle' : 'select');
        },
        onSplitClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'split' ? 'idle' : 'split');
        },
        onUnionClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'union' ? 'idle' : 'union');
        },
        onUnionExecute: () => {
          this.unionMode.execute();
        },
        onSetbackClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'setback' ? 'idle' : 'setback');
        },
        // The input field is a view of the facade's distance: store the
        // typed value first so getSetbackDistance() returns it.
        onSetbackExecute: (distance) => {
          this.setbackDistance = distance;
          this.setbackMode.executeFromUi(distance);
        },
        onSetbackDistanceChange: (distance) => {
          this.setbackDistance = distance;
          this.setbackMode.onDistanceChange(distance);
        },
        onSetbackAreaExecute: (area) => {
          this.setbackMode.executeAreaFromUi(area);
        },
        onSetbackAreaChange: (area) => {
          this.setbackMode.onAreaChange(area);
        },
        onSetbackOperationChange: (operation) => {
          this.setbackMode.operation = operation;
        },
        onCutClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'cut' ? 'idle' : 'cut');
        },
        onReshapeClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'reshape' ? 'idle' : 'reshape');
        },
        onRotateClick: () => {
          const current = this.modeManager.getMode();
          this.modeManager.setMode(current === 'rotate' ? 'idle' : 'rotate');
        },
        onRotateExecute: (angle) => {
          this.rotateMode.executeFromUi(angle);
        },
        onRotateAngleChange: (angle) => {
          this.rotateMode.onAngleChange(angle);
        },
        // Toolbar buttons call the internal variants (not the public
        // methods) so their events are stamped origin: 'user'.
        onDeleteClick: () => {
          // One history step for the whole selection; no-op outside select mode.
          this.selectMode.deleteSelected();
        },
        onUndoClick: () => {
          this.performUndo();
        },
        onRedoClick: () => {
          this.performRedo();
        },
      },
      options,
      this.messages
    );

    // Set initial states
    this.toolbar.setActiveMode(this.modeManager.getMode());
    this.toolbar.setInputMethod(this.inputMethod);
    this.toolbar.setHistoryState(this.historyManager.canUndo(), this.historyManager.canRedo());
  }

  /**
   * Apply map interaction settings declared by the active mode.
   */
  private applyMapInteractions(config: MapInteractionConfig): void {
    // The reticle is aimed by moving the map, so the map always pans.
    setHandlerEnabled(this.map.dragPan, config.dragPan || this.isReticleActive());
    setHandlerEnabled(this.map.doubleClickZoom, config.doubleClickZoom);

    // Only switched off by modes that give Shift a meaning; everywhere else
    // the host's choice stands.
    setHandlerEnabled(this.map.boxZoom, config.boxZoom ?? this.mapBoxZoomEnabled);
  }

  /**
   * Put the map interactions back to the state recorded in the constructor.
   */
  private restoreMapInteractions(): void {
    setHandlerEnabled(this.map.dragPan, this.mapDragPanEnabled);
    setHandlerEnabled(this.map.doubleClickZoom, this.mapDoubleClickZoomEnabled);
    setHandlerEnabled(this.map.boxZoom, this.mapBoxZoomEnabled);
  }

  /**
   * Hover the feature a click at this mouse position would pick in the
   * active mode, so the highlight never disagrees with the click.
   */
  private updateHover(event: NormalizedInputEvent): void {
    const scheduled = this.pendingHoverEvent !== null;
    this.pendingHoverEvent = event;
    if (scheduled) return;
    requestAnimationFrame(() => {
      const latest = this.pendingHoverEvent;
      this.pendingHoverEvent = null;
      if (!latest || this.destroyed || !this.renderManager.isReadyForCurrentStyle()) return;
      this.renderManager.setHovered(this.modeManager.getCurrentMode()?.hoverTarget?.(latest));
    });
  }

  /**
   * Whether the center reticle drives the active mode: the reticle input
   * method is chosen and a drawing mode is active.
   */
  private isReticleActive(): boolean {
    if (this.inputMethod !== 'reticle') return false;
    const mode = this.modeManager.getMode();
    // Cut and reshape modes pick their target by tap; only the cutter or the
    // line is drafted with the reticle.
    return (
      DRAWING_MODES.has(mode) ||
      (mode === 'cut' && this.cutMode.isDrafting()) ||
      (mode === 'reshape' && this.reshapeMode.isDrafting())
    );
  }

  /**
   * Apply the active mode's map interactions and show or hide the reticle.
   * Runs on every mode change, and in cut and reshape modes on every
   * selection change (the target decides whether the reticle drives the mode).
   */
  private syncInteractionsAndReticle(): void {
    const mode = this.modeManager.getCurrentMode();
    if (mode) this.applyMapInteractions(mode.mapInteractions());
    this.syncReticle();
  }

  /**
   * Switch the input method (already validated) and bring the map
   * interactions, the reticle UI and the toolbar toggle in line.
   */
  private applyInputMethod(method: InputMethod): void {
    if (method === this.inputMethod) return;
    this.inputMethod = method;

    const mode = this.modeManager.getCurrentMode();
    if (mode) this.applyMapInteractions(mode.mapInteractions());
    this.toolbar?.setInputMethod(method);
    this.syncReticle();
  }

  /**
   * Show or hide the reticle UI for the current mode and input method, move
   * the preview to the reticle when it takes over, and set the buttons.
   */
  private syncReticle(): void {
    const active = this.isReticleActive();
    this.reticleOverlay.setVisible(active);
    if (!active) return;
    this.reticleInput.syncPreview();
    this.syncReticleActions();
  }

  /**
   * Enable the reticle's undo / finish buttons for the current draft. Kept
   * apart from {@link syncReticle} because it also runs on `draftchange`,
   * in the middle of a mode's own handler, where feeding the mode a pointer
   * move would re-enter it.
   */
  private syncReticleActions(): void {
    if (!this.isReticleActive()) return;
    const mode = this.modeManager.getCurrentMode();
    const draft = isDraftCapableMode(mode) ? mode : null;
    this.reticleOverlay.setActionState({
      canUndo: (draft?.getDraftVertexCount() ?? 0) > 0,
      canFinish: draft?.canFinishDrawing() ?? false,
    });
  }

  /**
   * Report a change of the undo / redo stacks: set the toolbar's buttons
   * and emit `historychange`. The one place both are updated, so a custom
   * UI listening to the event sees exactly what the toolbar sees.
   */
  private notifyHistoryChange(): void {
    const canUndo = this.historyManager.canUndo();
    const canRedo = this.historyManager.canRedo();
    this.toolbar?.setHistoryState(canUndo, canRedo);
    this.eventBus.emit('historychange', { canUndo, canRedo });
  }

  /**
   * Clear selection-related rendering and state.
   */
  private resetSelectionState(): void {
    this.selection.clear();
    this.renderManager.clearVertices();
    this.renderManager.clearEdgeHighlight();
    this.renderManager.clearPreview();
  }

  /**
   * Normalize the snap option into a SnapConfig object.
   */
  private normalizeSnapConfig(snap?: boolean | SnapConfig): SnapConfig {
    if (snap === false) return { enabled: false, threshold: 10 };
    if (snap === undefined || snap === true) return { enabled: true, threshold: 10 };
    return {
      enabled: snap.enabled ?? true,
      threshold: Math.max(1, snap.threshold ?? 10),
    };
  }

  /**
   * Normalize the keyboard option into a fully-resolved configuration.
   */
  private normalizeKeyboardConfig(keyboard?: boolean | KeyboardOptions): Required<KeyboardOptions> {
    if (keyboard === false) return { undoRedo: false };
    if (keyboard === undefined || keyboard === true) return { undoRedo: true };
    return { undoRedo: keyboard.undoRedo ?? true };
  }

  /**
   * Emit the appropriate event after an undo (revert) operation.
   * Undo reverses the action, so create→delete, delete→create, etc.
   */
  private emitUndoEvent(action: Action): void {
    if (action instanceof BatchAction) {
      // Children were reverted in reverse order; report them the same way.
      for (let i = action.actions.length - 1; i >= 0; i--) {
        this.emitUndoEvent(action.actions[i]);
      }
    } else if (action instanceof CreateAction) {
      this.eventBus.emit('delete', { feature: cloneFeature(action.feature) });
    } else if (action instanceof DeleteAction) {
      this.eventBus.emit('create', { feature: cloneFeature(action.feature) });
    } else if (action instanceof UpdateAction) {
      this.eventBus.emit('update', {
        feature: cloneFeature(action.oldFeature),
        oldFeature: cloneFeature(action.newFeature),
      });
    } else if (action instanceof SplitAction) {
      this.eventBus.emit('delete', { feature: cloneFeature(action.featureA) });
      this.eventBus.emit('delete', { feature: cloneFeature(action.featureB) });
      this.eventBus.emit('create', { feature: cloneFeature(action.originalFeature) });
    } else if (action instanceof SetbackAction) {
      this.eventBus.emit('delete', { feature: cloneFeature(action.resultFeature) });
      this.eventBus.emit('create', { feature: cloneFeature(action.originalFeature) });
    } else if (action instanceof UnionAction) {
      this.eventBus.emit('delete', { feature: cloneFeature(action.resultFeature) });
      for (const feature of action.originalFeatures) {
        this.eventBus.emit('create', { feature: cloneFeature(feature) });
      }
    } else if (action instanceof CutAction) {
      if (action.keepsId) {
        this.eventBus.emit('update', {
          feature: cloneFeature(action.originalFeature),
          oldFeature: cloneFeature(action.resultFeatures[0]),
        });
      } else {
        for (const feature of action.resultFeatures) {
          this.eventBus.emit('delete', { feature: cloneFeature(feature) });
        }
        this.eventBus.emit('create', { feature: cloneFeature(action.originalFeature) });
      }
    }
  }

  /**
   * Emit the appropriate event after a redo (re-apply) operation.
   * Redo re-applies the action, so create→create, delete→delete, etc.
   */
  private emitRedoEvent(action: Action): void {
    if (action instanceof BatchAction) {
      for (const child of action.actions) {
        this.emitRedoEvent(child);
      }
    } else if (action instanceof CreateAction) {
      this.eventBus.emit('create', { feature: cloneFeature(action.feature) });
    } else if (action instanceof DeleteAction) {
      this.eventBus.emit('delete', { feature: cloneFeature(action.feature) });
    } else if (action instanceof UpdateAction) {
      this.eventBus.emit('update', {
        feature: cloneFeature(action.newFeature),
        oldFeature: cloneFeature(action.oldFeature),
      });
    } else if (action instanceof SplitAction) {
      this.eventBus.emit('delete', { feature: cloneFeature(action.originalFeature) });
      this.eventBus.emit('split', {
        originalFeature: cloneFeature(action.originalFeature),
        features: [cloneFeature(action.featureA), cloneFeature(action.featureB)],
      });
    } else if (action instanceof SetbackAction) {
      this.eventBus.emit('setback', {
        originalFeature: cloneFeature(action.originalFeature),
        feature: cloneFeature(action.resultFeature),
        edgeIndex: action.edgeIndex,
        distance: action.distance,
        ...(action.area !== undefined && { area: action.area }),
      });
    } else if (action instanceof UnionAction) {
      this.eventBus.emit('union', {
        originalFeatures: action.originalFeatures.map(cloneFeature),
        feature: cloneFeature(action.resultFeature),
      });
    } else if (action instanceof CutAction) {
      this.eventBus.emit('cut', {
        originalFeature: cloneFeature(action.originalFeature),
        features: action.resultFeatures.map(cloneFeature),
      });
    }
  }

  /**
   * Assert that this instance has not been destroyed.
   * @throws LibreDrawError if destroyed.
   */
  private assertNotDestroyed(): void {
    if (this.destroyed) {
      throw new LibreDrawError('This LibreDraw instance has been destroyed.');
    }
  }
}
