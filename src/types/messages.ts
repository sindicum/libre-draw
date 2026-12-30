/**
 * Built-in UI languages.
 */
export type Locale = 'en' | 'ja';

/**
 * Every user-visible string in the toolbar and its popups.
 *
 * All keys are required so that a bundled locale cannot silently miss one;
 * consumers override a subset through `LibreDrawOptions.messages`.
 */
export interface Messages {
  // Toolbar button titles (also used as aria-label)
  toolbarDrawPoint: string;
  toolbarDrawLine: string;
  toolbarDrawPolygon: string;
  toolbarDrawRectangle: string;
  toolbarDrawAngledRectangle: string;
  /** Toggle between tap input and the center reticle. */
  toolbarInputMethod: string;
  toolbarSelect: string;
  toolbarSplit: string;
  toolbarUnion: string;
  toolbarSetback: string;
  toolbarRotate: string;
  toolbarCut: string;
  toolbarReshape: string;
  toolbarDelete: string;
  toolbarUndo: string;
  toolbarRedo: string;

  // Setback distance popup
  /** aria-label of the field while it takes a distance. */
  setbackDistanceInput: string;
  /** aria-label of the field while it takes an area. */
  setbackAreaInput: string;
  /** aria-label of the choice between meters and square meters. */
  setbackUnitInput: string;
  /** Visible text of the execute button. */
  setbackExecute: string;
  /** aria-label of the execute button. */
  setbackExecuteLabel: string;
  /** aria-label of the choice between cutting the band off and splitting. */
  setbackOperationInput: string;
  /** Choice that discards the band along the edge. */
  setbackOperationSetback: string;
  /** Choice that keeps both parts. */
  setbackOperationSplit: string;

  // Rotation angle popup
  /** aria-label of the angle field. */
  rotateAngleInput: string;
  /** Visible text of the execute button. */
  rotateExecute: string;
  /** aria-label of the execute button. */
  rotateExecuteLabel: string;

  // Union execute popup
  /** Visible text of the execute button. */
  unionExecute: string;
  /** aria-label of the execute button. */
  unionExecuteLabel: string;

  // Center reticle action bar
  /** Visible text and aria-label of the button that places a point at the reticle. */
  reticleAddPoint: string;
  /** Visible text and aria-label of the button that takes back the last point. */
  reticleUndoVertex: string;
  /** Visible text and aria-label of the button that finishes the line or polygon. */
  reticleFinish: string;
}
