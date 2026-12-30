# LibreDraw Class

The main facade class that provides point, line, and polygon drawing and editing functionality. Create an instance by passing a MapLibre GL JS map.

## Interactive Playground

Try the API methods directly. Use the mode buttons and action buttons to call LibreDraw methods and see the results in the log.

<ApiDemo />

## Constructor

### `new LibreDraw(map, options?)`

Create a new LibreDraw instance attached to a MapLibre GL JS map.

Initializes all internal modules and sets up map integration.

You can create it before the map's style has loaded (right after `new maplibregl.Map()`) and call any method at once: features, history, events, selection, modes, and [`setLayers()`](#setlayers-layers) all work immediately, and the toolbar is shown. Until the style loads, nothing is drawn on the map and pointer input on the map is ignored. When it loads, LibreDraw adds its sources and layers with the style set so far and draws every feature already in the store; after `map.setStyle()` it adds them again the same way.

**Parameters:**

| Name      | Type                                              | Required | Description                                                                                                                                                                                                                                                                  |
| --------- | ------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `map`     | `maplibregl.Map`                                  | Yes      | The MapLibre GL JS map instance to draw on                                                                                                                                                                                                                                   |
| `options` | [`LibreDrawOptions`](/api/types#libredrawoptions) | No       | Configuration options. Defaults: toolbar enabled, 100-action history limit, the layers in [`DEFAULT_LAYERS`](/api/types#default-layers), snapping enabled (10 px), keyboard shortcuts enabled, English UI strings, tap input, 10 m setback distance, topological editing off |

**Example:**

```ts
import * as maplibregl from 'maplibre-gl';
import { LibreDraw } from '@sindicum/libre-draw';

// On MapLibre v6 also call setWorkerUrl() once; see Getting Started
const map = new maplibregl.Map({
  container: 'map',
  style: 'https://demotiles.maplibre.org/style.json',
  center: [0, 0],
  zoom: 2,
});

// Default — toolbar enabled, 100 history limit
const draw = new LibreDraw(map);
```

Other configurations — each replaces the `new LibreDraw(map)` call above:

```ts
// With options
const draw = new LibreDraw(map, {
  toolbar: {
    position: 'top-right',
    controls: {
      drawPoint: true,
      drawLine: true,
      drawPolygon: true,
      select: true,
      split: true,
      cut: true,
      reshape: true,
      union: true,
      setback: true,
      rotate: true,
      delete: true,
      undo: true,
      redo: true,
    },
  },
  historyLimit: 50,
});
```

```ts
// Headless mode (no toolbar)
const draw = new LibreDraw(map, { toolbar: false });
```

```ts
// Keep the toolbar but turn off the undo / redo keyboard shortcuts
const draw = new LibreDraw(map, { keyboard: false });
```

```ts
// Japanese UI strings, with one label overridden
const draw = new LibreDraw(map, { locale: 'ja', messages: { setbackExecute: '適用' } });
```

```ts
// Place points with the center reticle instead of taps
const draw = new LibreDraw(map, { inputMethod: 'reticle' });
```

```ts
// Store coordinates to 6 decimal places (about 11 cm) instead of 8
const draw = new LibreDraw(map, { coordinatePrecision: 6 });
```

```ts
// Move the vertices adjacent polygons share together
const draw = new LibreDraw(map, { topologicalEditing: true });
```

```ts
// Measure getArea() on the GRS80 ellipsoid instead of a sphere
const draw = new LibreDraw(map, { measureArea: 'ellipsoid' });

// Compute getArea() with your own function (for example in a projected coordinate system)
const draw = new LibreDraw(map, { measureArea: (geometry) => projectedArea(geometry) });
```

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if `options.locale` is not `'en'` or `'ja'`, if `options.inputMethod` is not `'tap'` or `'reticle'`, if `options.coordinatePrecision` is not an integer from `0` to `15` or `false`, or if `options.measureArea` is given and is neither `'ellipsoid'` nor a function.

---

## Mode Management

### `setMode(mode)`

Set the active drawing mode.

Switching modes deactivates the current mode (clearing any in-progress state) and activates the new mode, emitting a `modechange` event. Passing the mode that is already active is a no-op: nothing is cleared and no event is emitted.

**Parameters:**

| Name   | Type                              | Description                                                                                                                                                                                  |
| ------ | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode` | [`ModeName`](/api/types#modename) | `'idle'`, `'draw-point'`, `'draw-line'`, `'draw-polygon'`, `'draw-rectangle'`, `'draw-angled-rectangle'`, `'select'`, `'split'`, `'union'`, `'setback'`, `'rotate'`, `'cut'`, or `'reshape'` |

**Returns:** `void`

**Throws:**

- [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.
- [`LibreDrawError`](/api/types#libredrawerror) if `mode` is not one of the names above (`Unknown mode: <name>`). The current mode stays active and no `modechange` is emitted.

**Example:**

```ts
draw.setMode('draw-point');

draw.on('modechange', (e) => {
  console.log(`${e.previousMode} → ${e.mode}`);
});
```

---

### `getMode()`

Get the current drawing mode.

**Returns:** [`ModeName`](/api/types#modename) — `'idle'`, `'draw-point'`, `'draw-line'`, `'draw-polygon'`, `'draw-rectangle'`, `'draw-angled-rectangle'`, `'select'`, `'split'`, `'union'`, `'setback'`, `'rotate'`, `'cut'`, or `'reshape'`.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
if (draw.getMode() === 'draw-polygon') {
  console.log('Currently drawing');
}
```

---

## Input Method

### `setInputMethod(method)`

Choose how the drawing modes (`'draw-point'`, `'draw-line'`, `'draw-polygon'`, `'draw-rectangle'`, `'draw-angled-rectangle'`) take a point.

- `'tap'` (default): a click or tap on the map places the point.
- `'reticle'`: while a drawing mode is active, a crosshair is shown at the center of the map and an **Add point** button at the bottom. The map pans freely (also in `'draw-polygon'` / `'draw-line'`), clicks and taps on it place nothing, and the button places a point at the crosshair under the same rules as a tap: snapping applies, and adding on the first or last vertex finishes the polygon or line. The preview and the snap indicator follow the crosshair as the map moves. In `'cut'` and `'reshape'` modes the target is picked by click or tap, and the crosshair drafts the cutter or the line once a target is selected. Other modes keep working with clicks and taps and show no crosshair.

The setting is kept across mode changes, and changing it while drawing keeps the draft. The toolbar's input method toggle calls the same switch and shows the current method as pressed, also after a call to this method. The crosshair and the action bar (**Undo point**, **Add point**, **Finish**) do not depend on the toolbar, so they are also shown with `toolbar: false`. See [Input methods](/guide/modes#input-methods).

**Parameters:**

| Name     | Type                                    | Description            |
| -------- | --------------------------------------- | ---------------------- |
| `method` | [`InputMethod`](/api/types#inputmethod) | `'tap'` or `'reticle'` |

**Returns:** `void`

**Throws:**

- [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.
- [`LibreDrawError`](/api/types#libredrawerror) if `method` is not `'tap'` or `'reticle'` (`Unsupported input method: <value>`). The current method stays.

**Example:**

```ts
draw.setInputMethod('reticle');
draw.setMode('draw-polygon');
```

---

### `getInputMethod()`

Get how the drawing modes take a point.

**Returns:** [`InputMethod`](/api/types#inputmethod) — `'tap'` or `'reticle'`.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

---

## Topological Editing

### `setTopologicalEditing(enabled)`

Turn topological editing on or off. While it is on, moving, inserting, or deleting a vertex of the selected polygon in `select` mode does the same to every other polygon with a vertex at exactly the same position, so a boundary drawn with snapping stays shared. The change applies from the next vertex drag or delete; a drag in progress keeps the setting it started with. There is no toolbar button for it: add your own toggle. See [Topological editing](/guide/modes#topological-editing).

**Parameters:**

| Name      | Type      | Description                              |
| --------- | --------- | ---------------------------------------- |
| `enabled` | `boolean` | `true` to edit shared vertices together. |

**Returns:** `void`

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
linkToggle.addEventListener('change', () => {
  draw.setTopologicalEditing(linkToggle.checked);
});
```

---

### `getTopologicalEditing()`

Get whether topological editing is on.

**Returns:** `boolean` — `false` until turned on by the `topologicalEditing` option or `setTopologicalEditing()`.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

---

## Setback Mode State

What the [`setback` mode](/guide/modes#setback-mode) previews when the person picks an edge on the map: the distance or area, which is the value behind the toolbar's field and so exists with `toolbar: false` too, and the picked edge. A UI of your own applies them with [`setback(id, edge, amount)`](#setback-id-edge-amount), as the toolbar's execute button does; that method takes its own arguments and does not read them by itself. The mode can also split the polygon at the previewed line instead of discarding the band along the edge: see [`setSetbackOperation()`](#setsetbackoperation-operation).

### `setSetbackDistance(meters)`

Set the setback mode's distance.

With the toolbar, the field shows the new value in meters. A preview in progress is redrawn with it. The distance replaces an area set by [`setSetbackArea()`](#setsetbackarea-squaremeters).

**Parameters:**

| Name     | Type     | Description                           |
| -------- | -------- | ------------------------------------- |
| `meters` | `number` | Distance in meters, greater than zero |

**Returns:** `boolean` — `true` if the distance was set, `false` if `meters` is not a finite positive number (nothing changes).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const draw = new LibreDraw(map, { toolbar: false });
draw.setSetbackDistance(25);
draw.setMode('setback'); // the preview and Enter use 25 m
```

---

### `getSetbackDistance()`

Get the setback mode's distance.

**Returns:** `number` — Distance in meters. `10` until changed by `setSetbackDistance()` or the toolbar's field. While an area applies ([`getSetbackArea()`](#getsetbackarea)), it is the last distance set.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

---

### `setSetbackArea(squareMeters)`

Set the area the setback mode previews and cuts, in place of the distance.

The area applies until `setSetbackDistance()` or the toolbar sets a distance again. With the toolbar, the field shows it in square meters. A preview in progress is redrawn; no line is shown while the picked edge cannot be moved to cut that area.

**Parameters:**

| Name           | Type     | Description                                                                                                          |
| -------------- | -------- | -------------------------------------------------------------------------------------------------------------------- |
| `squareMeters` | `number` | Area on the edge's side of the line in square meters, greater than zero, measured as [`getArea()`](#getarea-id) does |

**Returns:** `boolean` — `true` if the area was set, `false` if `squareMeters` is not a finite positive number (nothing changes).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.setSetbackArea(200);
draw.setMode('setback'); // the preview and Enter cut 200 m²
```

---

### `getSetbackArea()`

Get the area the setback mode previews and cuts.

**Returns:** `number | undefined` — Area in square meters, or `undefined` while the mode uses the distance.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

---

### `setSetbackOperation(operation)`

Choose what the setback mode does at the line it previews.

- `'setback'` (default): discards the band along the edge, as [`setback()`](#setback-id-edge-amount) does.
- `'split'`: keeps both parts, as [`split()`](#split-id-line) does with an edge. The mode then emits [`split`](/api/events#split) / [`splitfailed`](/api/events#splitfailed) instead of `setback` / `setbackfailed`.

With the toolbar, the setback popup shows the new choice.

**Parameters:**

| Name        | Type                                              | Description              |
| ----------- | ------------------------------------------------- | ------------------------ |
| `operation` | [`SetbackOperation`](/api/types#setbackoperation) | `'setback'` or `'split'` |

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed, or if `operation` is neither value (the current one stays).

**Example:**

```ts
draw.setSetbackOperation('split');
draw.setMode('setback'); // Enter splits at the previewed line
```

---

### `getSetbackOperation()`

Get what the setback mode does at the line it previews.

**Returns:** [`SetbackOperation`](/api/types#setbackoperation) — `'setback'` until changed by `setSetbackOperation()` or the toolbar's setback popup.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

---

### `getSetbackEdge()`

Get the edge the person picked in the setback mode.

In `'setback'` mode the person clicks a polygon, then an edge, and the mode previews the offset. This returns that edge so your UI can apply it with [`setback(id, edge, amount)`](#setback-id-edge-amount), as the toolbar's execute button does.

**Returns:** [`EdgeRef`](/api/types#edgeref) `| undefined` — The picked edge of the selected polygon (outer ring), or `undefined` when no edge is picked: outside setback mode, before the person picks one, and after the setback runs or is cancelled.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const edge = draw.getSetbackEdge();
const [id] = draw.getSelectedFeatureIds();
if (edge && id) draw.setback(id, edge, draw.getSetbackDistance());
```

---

## Feature Operations

### `getFeatures()`

Get all features as an array.

Returns all features (points, lines, and polygons) currently in the store, in the order they were added. Each call returns deep copies: changing the returned objects (coordinates, properties) does not change the store or the map. Change a feature with [`updateFeature()`](#updatefeature-id-patch) instead.

**Returns:** [`LibreDrawFeature[]`](/api/types#libredrawfeature)

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const features = draw.getFeatures();
console.log(`${features.length} features on the map`);
```

---

### `toGeoJSON()`

Export all features as a GeoJSON FeatureCollection.

Returns a standard GeoJSON FeatureCollection containing all features (points, lines, and polygons) currently in the store, suitable for serialization or integration with other GeoJSON-compatible tools. Each call returns deep copies: changing the returned objects (coordinates, properties) does not change the store or the map. Change a feature with [`updateFeature()`](#updatefeature-id-patch) instead.

**Returns:** [`FeatureCollection`](/api/types#featurecollection)

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const geojson = draw.toGeoJSON();
console.log(JSON.stringify(geojson));
// { "type": "FeatureCollection", "features": [...] }

// Save to server
fetch('/api/polygons', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(geojson),
});
```

---

### `setFeatures(geojson)`

Replace all features in the store with the given GeoJSON FeatureCollection.

Validates the whole input first (all or nothing): each feature is checked as given and again after its coordinates are rounded to [`coordinatePrecision`](/guide/getting-started#coordinate-precision), and the rounded features are stored. It then clears the current store, history, and selection (vertex handles and previews are removed; a `selectionchange` event fires if something was selected), and re-renders the map. **Undo/redo history is reset** after this call. No `create` / `delete` events are emitted for the replaced features: this is a reload, not an edit.

**Parameters:**

| Name      | Type      | Description                                                                       |
| --------- | --------- | --------------------------------------------------------------------------------- |
| `geojson` | `unknown` | A GeoJSON FeatureCollection containing Point, LineString, and/or Polygon features |

**Returns:** [`OperationResult`](/api/types#operationresult) — `{ ok: true, created, updated: [], deleted }` with the new features in `created` and the previous ones in `deleted`, or `{ ok: false, reason: 'invalid-geojson', message }` when the input is not a FeatureCollection or one of its features fails validation (`message` reads `Invalid feature at index i: …`). On failure the committed features stay as they were; a drag in progress is still cancelled (see [Calls during a drag](/guide/programmatic-api#calls-during-a-drag)).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const result = draw.setFeatures({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10],
            [0, 0],
          ],
        ],
      },
      properties: {},
    },
  ],
});
if (!result.ok) console.warn(result.reason);
```

---

### `addFeatures(features)`

Add features to the store from an array of GeoJSON Feature objects.

Every feature is validated first and reported individually: invalid entries come back as `{ valid: false, reason, message }` and only the valid ones are added. Nothing is thrown for the input. The added features form a **single undoable step** (one [`undo()`](#undo) removes every feature added by the call), and a `'create'` event fires for each added feature. Unlike [`setFeatures`](#setfeatures-geojson), existing features and history are kept. There is no all-or-nothing option: to get one, check each input with [`validateFeature`](#validatefeature-feature) (geometry) and [`getFeatureById`](#getfeaturebyid-id) (a duplicate id, also against the other inputs) before calling.

Each feature is checked as given and again after its coordinates are rounded to [`coordinatePrecision`](/guide/getting-started#coordinate-precision), and the rounded feature is stored. A feature that only rounding breaks is `invalid-feature` with a `message` starting `Invalid after rounding the coordinates:`.

**Parameters:**

| Name       | Type        | Description                                                                                                                         |
| ---------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `features` | `unknown[]` | An array of GeoJSON Feature objects with Point, LineString, and/or Polygon geometry. Features without an `id` get a generated UUID. |

**Returns:** [`AddFeatureResult[]`](/api/types#addfeatureresult) — one entry per input feature, in input order. Valid entries carry the id the feature has in the store; invalid entries carry the failure code in `reason` (`'invalid-feature'` or `'duplicate-id'`), the rejection text in `message`, and the input `id`, if it had one. A duplicate id (already in the store, or repeated earlier in the array) counts as invalid; the first occurrence within the array is the one that gets added.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.addFeatures([
  {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [5, 0],
          [5, 5],
          [0, 5],
          [0, 0],
        ],
      ],
    },
    properties: { name: 'Zone A' },
  },
]);

draw.undo(); // removes the feature added above

// Per-feature outcomes:
const results = draw.addFeatures(features);
results.forEach((r, i) => {
  if (!r.valid) console.warn(`feature ${i} rejected (${r.reason}): ${r.message}`);
});
```

---

### `validateFeature(feature)`

Check whether an object would be accepted by [`addFeatures`](#addfeatures-features) / [`setFeatures`](#setfeatures-geojson), without adding it and without throwing.

Applies the same rules (Feature envelope, geometry type, finite coordinates within range, ring closure, at least three distinct vertices per ring that are not all on one line, self-intersection, holes inside the outer ring without crossing or nesting) to the object as given and to its copy rounded to [`coordinatePrecision`](/guide/getting-started#coordinate-precision). A feature that only rounding breaks fails with a `message` starting `Invalid after rounding the coordinates:`. Duplicate ids are not checked here because they depend on the store's contents at add time.

**Parameters:**

| Name      | Type      | Description            |
| --------- | --------- | ---------------------- |
| `feature` | `unknown` | The object to validate |

**Returns:** [`FeatureValidationResult`](/api/types#featurevalidationresult) — `{ valid: true, feature }` with a normalized copy rounded to `coordinatePrecision` (the feature `addFeatures` would store), or `{ valid: false, reason: 'invalid-feature', message }` with the same message `addFeatures` reports for that feature.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const result = draw.validateFeature(candidate);
if (!result.valid) {
  showError(result.message);
}
```

---

### `getFeatureById(id)`

Get a feature by its ID.

Each call returns deep copies: changing the returned objects (coordinates, properties) does not change the store or the map. Change a feature with [`updateFeature()`](#updatefeature-id-patch) instead.

**Parameters:**

| Name | Type     | Description                          |
| ---- | -------- | ------------------------------------ |
| `id` | `string` | The unique identifier of the feature |

**Returns:** [`LibreDrawFeature`](/api/types#libredrawfeature) `| undefined`

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const feature = draw.getFeatureById('abc-123');
if (feature) {
  console.log(feature.geometry.coordinates);
}
```

---

### `getArea(id)`

Get the area of a stored polygon in square meters, with its holes subtracted.

The area is computed from the stored coordinates on a sphere with the mean Earth radius (6,371,008.8 m, [`@turf/area`](https://turfjs.org/docs/api/area)), unless the [`measureArea`](/api/types#libredrawoptions) option selects the GRS80 ellipsoid (`'ellipsoid'`) or supplies another calculation. Committed shapes are rounded to [`coordinatePrecision`](/api/types#libredrawoptions); during a drag or a rotate preview, the area is that of the uncommitted shape on screen, which is rounded when it is committed. Nothing is cached: call it again after a change. To keep a display up to date, call it from [`selectionchange`](/api/events#selectionchange) and [`historychange`](/api/events#historychange); see [Showing the area of a polygon](/guide/programmatic-api#showing-the-area-of-a-polygon).

**Parameters:**

| Name | Type     | Description                          |
| ---- | -------- | ------------------------------------ |
| `id` | `string` | The unique identifier of the feature |

**Returns:** `number | undefined` — the area in square meters, or `undefined` if the feature is not found or is not a Polygon (a LineString or a Point).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed. Anything the `measureArea` function throws propagates unchanged.

**Example:**

```ts
const area = draw.getArea('abc-123');
if (area !== undefined) {
  console.log(`${(area / 10000).toFixed(2)} ha`);
}
```

---

### `deleteFeature(id)`

Delete a feature by its ID.

Removes the feature from the store, records a delete action in the history (making it **undoable**), and emits a `delete` event. If the feature is currently selected, that id is removed from the selection; other selected features stay selected.

**Parameters:**

| Name | Type     | Description                                    |
| ---- | -------- | ---------------------------------------------- |
| `id` | `string` | The unique identifier of the feature to delete |

**Returns:** [`LibreDrawFeature`](/api/types#libredrawfeature) `| undefined` — the deleted feature, or `undefined` if not found.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const deleted = draw.deleteFeature('abc-123');
if (deleted) {
  console.log('Deleted:', deleted.id);
  draw.undo(); // restores the deleted feature
}
```

---

### `updateFeature(id, patch)`

Replace a feature's geometry and/or properties.

The change is validated like [`addFeatures`](#addfeatures-features) input, recorded as **one undoable step**, and reported with an [`update`](/api/events#update) event (`origin: 'api'`). `properties` is a full replacement, not a merge. A selected feature keeps its selection; vertex handles and the rotation base follow the new shape.

**Parameters:**

| Name    | Type                                                  | Description                                                                          |
| ------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `id`    | `string`                                              | The feature to change                                                                |
| `patch` | [`UpdateFeaturePatch`](/api/types#updatefeaturepatch) | `{ geometry?, properties? }`. Omit a field to keep it; `geometry` must keep its type |

**Returns:** [`OperationResult`](/api/types#operationresult) — `{ ok: true, updated: [feature] }`, or `{ ok: false, reason }` with `'not-found'`, `'geometry-type-mismatch'`, `'empty-patch'`, or `'invalid-feature'` with the validation message in `message` (see [`UpdateFeatureFailReason`](/api/types#updatefeaturefailreason)). On failure the committed features stay as they were; a drag in progress is still cancelled (see [Calls during a drag](/guide/programmatic-api#calls-during-a-drag)).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const result = draw.updateFeature('abc-123', { properties: { crop: 'wheat' } });
if (!result.ok) console.warn(result.reason);

// Move a polygon by rewriting its ring (same geometry type required):
const feature = draw.getFeatureById('abc-123');
if (feature?.geometry.type === 'Polygon') {
  const shifted = feature.geometry.coordinates.map((ring) =>
    ring.map(([lng, lat]) => [lng + 0.001, lat] as [number, number])
  );
  draw.updateFeature('abc-123', { geometry: { type: 'Polygon', coordinates: shifted } });
}
```

---

### `rotate(id, angleDeg)`

Rotate a Polygon or LineString around its area centroid.

Same computation as the [`rotate` mode](/guide/modes#rotate) (screen-space rotation in Web Mercator, positive angles clockwise). Recorded as one undoable step and reported with a [`rotate`](/api/events#rotate) event (`origin: 'api'`); undo and redo report [`update`](/api/events#update). If the feature is selected in rotate mode, the next interactive rotation starts from the new shape.

**Parameters:**

| Name       | Type     | Description                                   |
| ---------- | -------- | --------------------------------------------- |
| `id`       | `string` | The feature to rotate                         |
| `angleDeg` | `number` | Relative angle in degrees, positive clockwise |

**Returns:** [`OperationResult`](/api/types#operationresult) — `{ ok: true, updated: [feature] }`, or `{ ok: false, reason }` with `'not-found'`, `'not-rotatable'` (a Point), `'no-rotation'` (0, a multiple of 360, a non-finite angle, or an angle so small that the rotated shape rounds back to the current one; see [`RotateFailReason`](/api/types#rotatefailreason)), or, when the rotated shape fails validation (near the antimeridian or the poles it can leave the coordinate range), the same code as the [`editrejected`](/api/events#editrejected) event it also emits, with the validation message in `message`. On failure the committed features stay as they were; a drag in progress is still cancelled (see [Calls during a drag](/guide/programmatic-api#calls-during-a-drag)).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.rotate('abc-123', 90);
draw.rotate('abc-123', 90); // stacks: now 180° from the original
draw.undo(); // back to 90°
```

---

### `split(id, line)`

Split a Polygon or LineString along the line through two points, or a Polygon along a line parallel to one of its edges.

Same computation as the [`split` mode](/guide/modes#split): a Polygon is cut where the extended line crosses its outer ring exactly twice, a LineString at its first crossing. The two parts get fresh ids and a copy of the original's properties. Recorded as **one undoable step** and reported with a [`split`](/api/events#split) event (`origin: 'api'`); a geometric failure also emits [`splitfailed`](/api/events#splitfailed), as the mode does. If the original is selected, the selection is dropped.

With an edge, the line is the one [`setback()`](#setback-id-edge-amount) uses, and `created` holds the part along the edge first, then the rest. This form is for Polygons only. The conditions are those of [`setback()`](#setback-id-edge-amount); a line that does not divide the polygon in two is `'invalid-intersection-count'`.

**Parameters:**

| Name   | Type                                                                                     | Description                                                                                                                                                            |
| ------ | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`   | `string`                                                                                 | The feature to split                                                                                                                                                   |
| `line` | `[`[`Position`](/api/types#position)`, Position]` or [`EdgeSplit`](/api/types#edgesplit) | Two positions `[start, end]` defining the split line, or an edge with the distance inward from it in meters or the area between the edge and the line in square meters |

**Returns:** [`OperationResult`](/api/types#operationresult) — `{ ok: true, created: [a, b], deleted: [original] }`, or `{ ok: false, reason }` with `'not-found'`, `'not-splittable'` (a Point), with an edge `'not-polygon'`, `'invalid-edge'`, `'invalid-distance'`, `'invalid-area'` or `'invalid-amount'`, or a [`SplitFailReason`](/api/events#payload-splitfailedevent) (a part that fails validation is `'invalid-result'`; see [`SplitOperationFailReason`](/api/types#splitoperationfailreason)). On failure the committed features stay as they were; a drag in progress is still cancelled (see [Calls during a drag](/guide/programmatic-api#calls-during-a-drag)).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const result = draw.split('abc-123', [
  [139.7, 35.65],
  [139.72, 35.67],
]);
if (result.ok) {
  console.log(result.created.map((f) => f.id)); // two new ids
} else {
  console.warn(result.reason); // e.g. 'invalid-intersection-count'
}

// 10 m inward from edge 2; created[0] is the part along the edge
draw.split('def-456', { edge: { index: 2 }, distance: 10 });

// The part along edge 2 gets 200 m²
draw.split('ghi-789', { edge: { index: 2 }, area: 200 });
```

---

### `setback(id, edge, amount)`

Move one edge of a Polygon inward, by a distance in meters or by the area to cut off.

Same computation as the [`setback` mode](/guide/modes#setback): the ring is split along the offset line and the band on the edge's side is discarded. The result gets a fresh id and a copy of the original's properties. Recorded as **one undoable step** and reported with a [`setback`](/api/events#setback) event (`origin: 'api'`); a geometric failure also emits [`setbackfailed`](/api/events#setbackfailed), as the mode does. Works without the toolbar: the amount is a parameter, not the input field's value.

The distance is measured on the ground at a right angle to the edge, on the GRS80 ellipsoid (the same as WGS84 for this purpose).

With `{ area }`, the edge moves inward until the band it leaves has that area, measured as [`getArea()`](#getarea-id) does: with the [`measureArea`](/api/types#libredrawoptions) option, if given (a function is called repeatedly to find the line). The event then carries both the area and the distance it came to. An area that no line can cut off, such as the whole polygon, is `'invalid-result'`. The line crosses the whole polygon, so a shape it would cut into more than two parts fails too.

With a distance, the line reaches past each end of the edge by the edge's own length only, and must cross both sides of the polygon within that reach. Where the polygon has widened a lot or leans far to one side, the distance is `'invalid-result'` even if the same line given by area succeeds; so passing the `distance` of an event back can fail.

**Parameters:**

| Name     | Type                            | Description                                                                                                     |
| -------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `id`     | `string`                        | The Polygon to set back                                                                                         |
| `edge`   | [`EdgeRef`](/api/types#edgeref) | The edge to move (`{ index }`, counted like `SetbackEvent.edgeIndex`). Only the outer ring is supported for now |
| `amount` | `number \| { area: number }`    | Offset distance in meters, or the area to cut off in square meters; greater than zero                           |

**Returns:** [`OperationResult`](/api/types#operationresult) — `{ ok: true, created: [result], deleted: [original] }`, or `{ ok: false, reason }` with `'not-found'`, `'not-polygon'`, `'invalid-edge'`, `'invalid-distance'`, `'invalid-area'`, `'invalid-amount'`, `'has-holes'`, or `'invalid-result'` (see [`SetbackOperationFailReason`](/api/types#setbackoperationfailreason)). On failure the committed features stay as they were; a drag in progress is still cancelled (see [Calls during a drag](/guide/programmatic-api#calls-during-a-drag)).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.setback('abc-123', { index: 2 }, 10); // edge 2, 10 m inward
draw.setback('def-456', { index: 2 }, { area: 200 }); // cuts off 200 m² along edge 2
draw.undo();
```

---

### `union(ids)`

Merge two or more Polygons into one.

Same computation as the [`union` mode](/guide/modes#union): all polygons are merged at once, the merged polygon gets a fresh id and a copy of the first polygon's properties, and only a single Polygon without holes counts as success. If any polygon does not connect to the others, nothing is merged. Recorded as **one undoable step** and reported with a [`union`](/api/events#union) event (`origin: 'api'`); a geometric failure also emits [`unionfailed`](/api/events#unionfailed), as the mode does.

**Parameters:**

| Name  | Type       | Description                                                                                                   |
| ----- | ---------- | ------------------------------------------------------------------------------------------------------------- |
| `ids` | `string[]` | Two or more distinct feature ids (duplicates are ignored), in the order that decides whose properties survive |

**Returns:** [`OperationResult`](/api/types#operationresult) — `{ ok: true, created: [merged], deleted: [...sources] }`, or `{ ok: false, reason }` with `'unsupported-count'`, `'not-found'`, or a [`UnionFailReason`](/api/events#payload-unionfailedevent) (see [`UnionOperationFailReason`](/api/types#unionoperationfailreason)). On failure the committed features stay as they were; a drag in progress is still cancelled (see [Calls during a drag](/guide/programmatic-api#calls-during-a-drag)).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const result = draw.union(['a', 'b', 'c']);
if (!result.ok) console.warn(result.reason); // e.g. 'disjoint'
```

---

### `cut(id, cutter)`

Cut the area of a ring out of a Polygon.

Same computation as the [`cut` mode](/guide/modes#cut-mode): a cutter inside the polygon makes a hole, one across its boundary makes a notch, and one that cuts it apart leaves several pieces. One remaining piece keeps the polygon's id; several pieces get fresh ids and a copy of its properties each. Existing holes are kept, and grow or merge where the cutter meets them. Recorded as **one undoable step** and reported with a [`cut`](/api/events#cut) event (`origin: 'api'`); a geometric failure also emits [`cutfailed`](/api/events#cutfailed), as the mode does. If the polygon is selected, the selection is dropped when it is replaced.

**Parameters:**

| Name     | Type                                  | Description                                                                                                          |
| -------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `id`     | `string`                              | The Polygon to cut                                                                                                   |
| `cutter` | [`Position`](/api/types#position)`[]` | The ring to cut out. The closing position may be omitted. It needs three distinct vertices and must not cross itself |

**Returns:** [`OperationResult`](/api/types#operationresult) — `{ ok: true, updated: [piece] }` when one piece remains, `{ ok: true, created: [...pieces], deleted: [original] }` when the polygon was cut apart, or `{ ok: false, reason }` with `'not-found'`, `'not-polygon'`, `'invalid-cutter'`, or a [`CutFailReason`](/api/events#payload-cutfailedevent) (see [`CutOperationFailReason`](/api/types#cutoperationfailreason)). On failure the committed features stay as they were; a drag in progress is still cancelled (see [Calls during a drag](/guide/programmatic-api#calls-during-a-drag)).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
const result = draw.cut('abc-123', [
  [139.7, 35.66],
  [139.702, 35.66],
  [139.702, 35.662],
  [139.7, 35.662],
]);
if (result.ok) console.log(result.updated[0]?.geometry.coordinates.length); // 2: a hole
```

---

### `reshape(id, line)`

Replace part of a Polygon's outer ring with a line.

Same computation as the [`reshape` mode](/guide/modes#reshape-mode): the line must cross the outer ring exactly twice, and the stretch of the ring between the two crossings is replaced by the line. A line running outside the polygon adds area; one running inside removes it, keeping the larger piece. The ends of the line beyond the crossings are dropped, and may also end exactly on the ring. The polygon keeps its id, properties, and holes (which must still fit inside). Recorded as **one undoable step** and reported with a [`reshape`](/api/events#reshape) event (`origin: 'api'`); undo and redo report [`update`](/api/events#update). A geometric failure also emits [`reshapefailed`](/api/events#reshapefailed), as the mode does.

**Parameters:**

| Name   | Type                                  | Description                                            |
| ------ | ------------------------------------- | ------------------------------------------------------ |
| `id`   | `string`                              | The Polygon to reshape                                 |
| `line` | [`Position`](/api/types#position)`[]` | The new stretch of boundary, as at least two positions |

**Returns:** [`OperationResult`](/api/types#operationresult) — `{ ok: true, updated: [reshaped] }`, or `{ ok: false, reason }` with `'not-found'`, `'not-polygon'`, `'invalid-line'`, or a [`ReshapeFailReason`](/api/events#payload-reshapefailedevent) (see [`ReshapeOperationFailReason`](/api/types#reshapeoperationfailreason)). On failure the committed features stay as they were; a drag in progress is still cancelled (see [Calls during a drag](/guide/programmatic-api#calls-during-a-drag)).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
// Push the east side of a square out to a point.
const result = draw.reshape('abc-123', [
  [139.701, 35.6605],
  [139.704, 35.661],
  [139.701, 35.6615],
]);
if (!result.ok) console.warn(result.reason);
```

---

## Selection

### `selectFeature(id)`

Programmatically select a feature by its ID.

Switches to select mode if not already active. When no feature has that id nothing happens: the mode and the selection stay as they are and no event is emitted.

**Parameters:**

| Name | Type     | Description                                    |
| ---- | -------- | ---------------------------------------------- |
| `id` | `string` | The unique identifier of the feature to select |

**Returns:** `boolean` — `true` if the feature was selected, `false` if no feature has that id.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
if (draw.selectFeature('abc-123')) {
  console.log(draw.getSelectedFeatureIds()); // ['abc-123']
  console.log(draw.getMode()); // 'select'
}
```

---

### `selectFeatures(ids)`

Programmatically select several features at once.

Switches to select mode if not already active and replaces the selection with `ids` (duplicates are ignored). Point, LineString and Polygon features can be mixed. With more than one feature selected no vertex handles are shown; a drag moves them all and Delete removes them all, each as one undo step. When `ids` is empty or any id is unknown nothing happens: the mode and the selection stay as they are and no event is emitted.

**Parameters:**

| Name  | Type       | Description                                      |
| ----- | ---------- | ------------------------------------------------ |
| `ids` | `string[]` | The unique identifiers of the features to select |

**Returns:** `boolean` — `true` if the features were selected, `false` if `ids` is empty or contains an id with no feature.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
if (draw.selectFeatures(['a', 'b'])) {
  console.log(draw.getSelectedFeatureIds()); // ['a', 'b']
}
```

---

### `getSelectedFeatureIds()`

Get the IDs of currently selected features.

Every mode shares one selection: select mode may hold several features, union the polygons picked for the merge, rotate / split / setback / cut / reshape at most their one target, and drawing modes none (switching modes clears the selection). IDs are returned in the order they were selected, in a new array each call.

**Returns:** `string[]`

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.on('selectionchange', (e) => {
  const ids = draw.getSelectedFeatureIds();
  console.log('Selected:', ids);
});
```

---

### `clearSelection()`

Clear the current feature selection.

Deselects all features, removes vertex handles, and emits a `selectionchange` event. In rotate mode this also discards any uncommitted rotation preview, in split / setback mode the half-finished operation on the target, and in cut / reshape mode the cutter or the line being drafted. No-op if nothing is selected.

**Returns:** `void`

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.selectFeature('abc-123');
draw.clearSelection();
console.log(draw.getSelectedFeatureIds()); // []
```

---

## Layers

### `setLayers(layers)`

Replace the layers LibreDraw draws with.

The current layers leave the map and the given MapLibre layer definitions are added on top of the map's layers, in array order. Each reads one of the sources in [`SOURCE_IDS`](/api/types#source-ids); pass [`DEFAULT_LAYERS`](/api/types#default-layers) to go back to the default look. The definitions survive a `map.setStyle()`. Called before the map's style has loaded, they are added when it loads. LibreDraw does not check the definitions: MapLibre reports a bad one with its `error` event.

**Parameters:**

| Name     | Type                                            | Description                                |
| -------- | ----------------------------------------------- | ------------------------------------------ |
| `layers` | [`LibreDrawLayer[]`](/api/types#libredrawlayer) | The layer definitions. The array is copied |

**Returns:** `void`

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
import { DEFAULT_LAYERS, SOURCE_IDS } from '@sindicum/libre-draw';

// Fill polygons by their own `color` property, in place of the default fill.
draw.setLayers(
  DEFAULT_LAYERS.map((layer) =>
    layer.id === 'libre-draw-fill'
      ? {
          id: 'parcel-fill',
          type: 'fill',
          source: SOURCE_IDS.FEATURES,
          filter: ['==', ['geometry-type'], 'Polygon'],
          paint: {
            'fill-color': ['coalesce', ['get', 'color'], '#888888'],
            'fill-opacity': ['case', ['boolean', ['get', 'libre-draw:selected'], false], 0.6, 0.3],
          },
        }
      : layer
  )
);
```

---

## History

### `undo()`

Undo the last action.

Reverts the most recent action (`create`, `update`, `delete`, `split`, `setback`, `union`, `cut`, or a `batch` recorded by [`addFeatures`](#addfeatures-features)) and updates the map rendering. If a feature is selected and its geometry changes, vertex handles are refreshed.

**Returns:** `boolean` — `true` if an action was undone, `false` if nothing to undo.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
if (draw.undo()) {
  console.log('Action undone');
}
```

---

### `redo()`

Redo the last undone action.

Re-applies the most recently undone action. The redo stack is cleared whenever a new action is performed.

**Returns:** `boolean` — `true` if an action was redone, `false` if nothing to redo.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.undo();
draw.redo(); // re-applies the undone action
```

---

### `canUndo()`

Whether `undo()` would undo something.

Reads the history without changing it. The same value arrives with every [`historychange`](/api/events#historychange) event, which is the way to keep an undo button in sync; call this for a one-off check.

**Returns:** `boolean` — `true` if there is an action to undo.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
undoButton.disabled = !draw.canUndo();
```

---

### `canRedo()`

Whether `redo()` would redo something.

Reads the history without changing it. The same value arrives with every [`historychange`](/api/events#historychange) event.

**Returns:** `boolean` — `true` if there is an undone action to redo.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
redoButton.disabled = !draw.canRedo();
```

---

## Draft Control

Programmatically control the in-progress draft of the `'draw-polygon'` (polygon), `'draw-line'` (linestring), `'draw-rectangle'`, and `'draw-angled-rectangle'` modes, and of the cutter in `'cut'` mode and the line in `'reshape'` mode once a target is selected. Useful for implementing custom finish/cancel buttons or showing the current vertex count in a UI.

### `finishDrawing()`

Finalize the in-progress draft of the active drawing mode.

On success, a feature is added to the store, a [`create`](/api/events#create) event fires, and a [`draftchange`](/api/events#draftchange) event with `vertexCount: 0` is emitted. The mode remains active so the user can start a new draft.

In `'cut'` mode, finishing closes the cutter and runs the cut instead of adding a feature: a [`cut`](/api/events#cut) event fires on success, a [`cutfailed`](/api/events#cutfailed) event on failure. The cutter is discarded either way; the selection is cleared on success and the target stays selected on failure. In `'reshape'` mode, finishing runs the reshape with the line in the same way ([`reshape`](/api/events#reshape) / [`reshapefailed`](/api/events#reshapefailed)).

**Returns:** `boolean` — `true` if the draft was finalized (in `'cut'` / `'reshape'` mode: if the operation succeeded), `false` if it could not be (non-drawing mode, insufficient vertices, or a polygon whose closing would produce a self-intersection). In `'draw-rectangle'` and `'draw-angled-rectangle'` modes this always returns `false`: the rectangle is only defined once its last point (the second corner, or the third point that sets the width) is clicked.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.setMode('draw-polygon');
// ... user clicks to add vertices ...
if (draw.finishDrawing()) {
  draw.setMode('idle');
}
```

---

### `cancelDrawing()`

Discard the in-progress draft of the active drawing mode.

Clears the preview, resets the vertex list, and emits a [`draftchange`](/api/events#draftchange) event with `vertexCount: 0`. The mode remains active; call [`setMode`](#setmode-mode) afterwards to exit drawing entirely. In `'cut'` and `'reshape'` modes it discards the cutter or the line and keeps the target selected. In other modes, and in `'cut'` / `'reshape'` before a target is selected, this is a no-op.

**Returns:** `void`

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.cancelDrawing(); // discard in-progress polygon / line
```

---

### `getDraftVertexCount()`

Get the number of vertices in the current draft.

**Returns:** `number` — The draft vertex count for the active drawing mode (in `'cut'` / `'reshape'` mode: of the cutter or the line), or `0` when no drawing mode is active or no target is selected yet. In `draw-rectangle` mode the count is `1` while the first corner is placed and `0` otherwise. In `draw-angled-rectangle` mode it is the number of placed base-edge points (`0`, `1`, or `2`).

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.on('draftchange', () => {
  const count = draw.getDraftVertexCount();
  finishBtn.disabled = count < 3; // polygon requires 3+ vertices
});
```

---

### `undoLastVertex()`

Take back the last placed point of the in-progress draft, as a touch long press does. The center reticle's **Undo point** button does the same.

- `'draw-polygon'` / `'draw-line'` / `'cut'` / `'reshape'`: removes the last vertex.
- `'draw-rectangle'`: discards the first corner.
- `'draw-angled-rectangle'`: removes the last base-edge point (`2` → `1` → `0`).

Emits a [`draftchange`](/api/events#draftchange) event when a point was removed. The mode remains active.

**Returns:** `boolean` — `true` if a point was removed, `false` if the draft is empty or no drawing mode with a draft is active.

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
undoButton.addEventListener('click', () => draw.undoLastVertex());
```

---

## Events

### `on(type, listener)`

Register an event listener.

**Parameters:**

| Name       | Type                                       | Description                                 |
| ---------- | ------------------------------------------ | ------------------------------------------- |
| `type`     | `keyof` [`LibreDrawEventMap`](/api/events) | The event type to listen for                |
| `listener` | `(payload) => void`                        | The callback to invoke when the event fires |

**Returns:** `void`

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
draw.on('create', (e) => console.log('Created:', e.feature.id));
draw.on('update', (e) => console.log('Updated:', e.feature.id));
draw.on('delete', (e) => console.log('Deleted:', e.feature.id));
draw.on('split', (e) => console.log('Split:', e.originalFeature.id, e.features));
draw.on('splitfailed', (e) => console.log('Split failed:', e.reason, e.featureId));
draw.on('setback', (e) => console.log('Setback:', e.originalFeature.id, e.feature.id));
draw.on('setbackfailed', (e) => console.log('Setback failed:', e.reason, e.featureId));
draw.on('union', (e) =>
  console.log(
    'Union:',
    e.originalFeatures.map((f) => f.id),
    e.feature.id
  )
);
draw.on('unionfailed', (e) => console.log('Union failed:', e.reason, e.featureIds));
draw.on('cut', (e) => console.log('Cut:', e.originalFeature.id, e.features));
draw.on('cutfailed', (e) => console.log('Cut failed:', e.reason, e.featureId));
draw.on('reshape', (e) => console.log('Reshaped:', e.feature.id));
draw.on('reshapefailed', (e) => console.log('Reshape failed:', e.reason, e.featureId));
draw.on('rotate', (e) => console.log('Rotated:', e.feature.id, e.angle));
draw.on('selectionchange', (e) => console.log('Selected:', e.selectedIds));
draw.on('modechange', (e) => console.log(`${e.previousMode} → ${e.mode}`));
draw.on('draftchange', (e) => console.log('Draft vertices:', e.vertexCount));
draw.on('editrejected', (e) => console.log('Refused:', e.action, e.reason));
```

---

### `off(type, listener)`

Remove an event listener.

The listener must be the **same function reference** passed to [`on`](#on-type-listener).

**Parameters:**

| Name       | Type                                       | Description                          |
| ---------- | ------------------------------------------ | ------------------------------------ |
| `type`     | `keyof` [`LibreDrawEventMap`](/api/events) | The event type to stop listening for |
| `listener` | `(payload) => void`                        | The callback to remove               |

**Returns:** `void`

**Throws:** [`LibreDrawError`](/api/types#libredrawerror) if this instance has been destroyed.

**Example:**

```ts
import type { CreateEvent } from '@sindicum/libre-draw';

const handler = (e: CreateEvent) => console.log(e.feature);
draw.on('create', handler);
draw.off('create', handler);
```

---

## Lifecycle

### `destroy()`

Destroy the LibreDraw instance, cleaning up all resources.

Removes all event listeners first, so nothing is emitted while the instance is torn down; then leaves the active mode, removes all map layers/sources, clears the history and feature store, and removes the toolbar. Drag pan, double-click zoom and box zoom are put back to the state they had when the instance was created. After calling `destroy`, all other methods will throw [`LibreDrawError`](/api/types#libredrawerror). Calling `destroy` on an already-destroyed instance is a no-op.

**Returns:** `void`

**Example:**

```ts
draw.destroy();
// draw.getFeatures(); // throws LibreDrawError
```
