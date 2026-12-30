import type { PolygonGeometry } from './features';
import type { LibreDrawLayer } from './layers';
import type { Locale, Messages } from './messages';

/**
 * Configuration for snap behavior.
 */
export interface SnapConfig {
  /** Whether snapping is enabled. Defaults to true. */
  enabled?: boolean;
  /** Snap distance threshold in pixels. Defaults to 10; values below 1 are clamped to 1. */
  threshold?: number;
}

/**
 * Position of the toolbar control on the map.
 */
export type ToolbarPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/**
 * Configuration for which toolbar controls to display.
 */
export interface ToolbarControls {
  drawPoint?: boolean;
  drawLine?: boolean;
  drawPolygon?: boolean;
  drawRectangle?: boolean;
  drawAngledRectangle?: boolean;
  /** Toggle between tap input and the center reticle (`InputMethod`). */
  inputMethod?: boolean;
  select?: boolean;
  split?: boolean;
  setback?: boolean;
  union?: boolean;
  rotate?: boolean;
  cut?: boolean;
  reshape?: boolean;
  delete?: boolean;
  undo?: boolean;
  redo?: boolean;
}

/**
 * Configuration options for the toolbar.
 */
export interface ToolbarOptions {
  position?: ToolbarPosition;
  controls?: ToolbarControls;
}

/**
 * Configuration for keyboard shortcuts.
 */
export interface KeyboardOptions {
  /**
   * Whether Ctrl/Cmd+Z (undo), Ctrl/Cmd+Shift+Z and Ctrl+Y (redo)
   * are handled. Defaults to true.
   */
  undoRedo?: boolean;
}

/**
 * How the drawing modes, and cut / reshape once a target is selected,
 * take a point.
 *
 * - `'tap'`: a click or tap on the map places the point (default).
 * - `'reticle'`: the point is placed at a crosshair fixed at the center of
 *   the map by an "Add point" button; the map is moved underneath it.
 */
export type InputMethod = 'tap' | 'reticle';

/**
 * Options for creating a LibreDraw instance.
 */
export interface LibreDrawOptions {
  /** Whether to show the toolbar, or toolbar configuration options. */
  toolbar?: boolean | ToolbarOptions;
  /**
   * Whether to enable keyboard shortcuts, or shortcut configuration.
   * Defaults to true. Shortcuts only fire while the map has focus
   * (clicking the map focuses it). Escape / Delete / Backspace / Enter
   * handling inside the active mode is not affected by this option; while
   * a text field inside the map (such as a toolbar input) has focus,
   * Delete, Backspace and Enter belong to that field.
   */
  keyboard?: boolean | KeyboardOptions;
  /** Maximum number of undo/redo history entries. Defaults to 100. */
  historyLimit?: number;
  /**
   * MapLibre layer definitions to draw with instead of `DEFAULT_LAYERS`,
   * in drawing order. Each reads one of the sources in `SOURCE_IDS`. They
   * replace the defaults entirely and survive a `map.setStyle()`. Can be
   * changed later with `setLayers()`.
   */
  layers?: LibreDrawLayer[];
  /** Whether to enable snapping, or snap configuration options. Defaults to true. */
  snap?: boolean | SnapConfig;
  /** Language of the toolbar and its popups. Defaults to `'en'`. */
  locale?: Locale;
  /** Overrides for individual UI strings, merged onto the selected locale. */
  messages?: Partial<Messages>;
  /**
   * Number of decimal places every stored longitude / latitude is rounded
   * to: an integer from 0 to 15, or `false` to keep coordinates as they
   * are. Defaults to 8 (about 1.1 mm). Drawn, edited, and API input
   * features are all rounded before validation, and a shape that rounding
   * makes invalid is refused. Drafts, drag previews, and rotate previews
   * are rounded only when they are committed. Cannot be changed later.
   */
  coordinatePrecision?: number | false;
  /**
   * Whether moving, inserting, or deleting a vertex of a polygon in `select`
   * mode also edits every other polygon with a vertex at exactly the same
   * position, keeping shared boundaries shared. Defaults to `false`. Can be
   * changed later with `setTopologicalEditing()`.
   */
  topologicalEditing?: boolean;
  /**
   * How the drawing modes take a point. Defaults to `'tap'`.
   * Can be changed later with `setInputMethod()`.
   */
  inputMethod?: InputMethod;
  /**
   * How `getArea()` computes the area, in place of the default spherical
   * calculation (`@turf/area`, mean Earth radius 6,371,008.8 m).
   *
   * `'ellipsoid'` measures on the GRS80 ellipsoid, for areas of surveyed
   * land. A function computes the area itself, in square meters; for example
   * in a projected coordinate system. It receives a copy of
   * the stored Polygon geometry: rounded to `coordinatePrecision` once
   * committed, unrounded during a drag or a rotate preview. Its return
   * value is returned as is, and anything it throws propagates. Cannot be
   * changed later.
   */
  measureArea?: 'ellipsoid' | ((geometry: PolygonGeometry) => number);
}
