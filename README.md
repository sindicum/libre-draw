# LibreDraw

English | [日本語](./README.ja.md)

[![npm version](https://img.shields.io/npm/v/%40sindicum%2Flibre-draw.svg)](https://www.npmjs.com/package/@sindicum/libre-draw)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![CI](https://github.com/sindicum/libre-draw/actions/workflows/ci.yml/badge.svg)](https://github.com/sindicum/libre-draw/actions/workflows/ci.yml)

A point, line, and polygon drawing and editing library for [MapLibre GL JS](https://maplibre.org/).

## Features

- **Zero-config** — `new LibreDraw(map)` gives you a full toolbar and drawing capabilities out of the box
- **Draw points** — Click/tap to place point features
- **Draw lines** — Click/tap to add vertices, click/tap the last vertex to finalize
- **Draw polygons** — Click/tap to place vertices, click/tap the first or last vertex to close
- **Draw rectangles** — Click/tap two opposite corners to create an axis-aligned rectangle
- **Draw angled rectangles** — Click/tap a base edge at any angle, then a point that sets the width
- **Select & edit** — Click a feature to select it, drag vertices to reshape, drag midpoints to add vertices; a polygon's holes are edited the same way
- **Feature drag** — Drag an entire selected point, line, or polygon to reposition it
- **Split** — Cut a polygon or line into two with a two-point split line
- **Cut** — Remove an area from a polygon by drawing its outline: a hole, a notch, or separate pieces
- **Reshape** — Redraw part of a polygon's boundary with a line that crosses it twice, adding or removing area
- **Union** — Merge two or more touching or overlapping polygons into one: click them to select, then press Enter or the execute button
- **Setback edge** — Offset a selected edge inward and remove the setback band, or split the polygon there
- **Rotate** — Turn a polygon or line by dragging it or by entering a relative angle
- **Snap** — Vertices snap to nearby existing vertices and edges during drawing and editing
- **Undo / Redo** — Full history support for all operations
- **GeoJSON in/out** — Import and export standard GeoJSON FeatureCollections (Point, LineString, Polygon)
- **Touch-first** — Designed for mobile with proper touch targets (44px+), long-press support, and gesture handling
- **Center reticle input** — Optionally place points with a crosshair fixed at the map center and "Add point" / "Undo point" / "Finish" buttons, instead of tapping where a finger hides the spot. Switch from the toolbar or the API
- **MapLibre layer styling** — Style features and editing handles with ordinary MapLibre layer definitions and expressions; start from the exported `DEFAULT_LAYERS`
- **Self-intersection prevention** — Invalid polygon geometries are rejected during editing, including holes that would cross or leave the outer ring
- **Framework-agnostic** — Works with vanilla JS, React, Vue, or any framework
- **TypeScript** — Full type definitions included
- **Polygon area** — `getArea(id)` returns a polygon's area in square meters (holes subtracted); on a sphere by default, on the GRS80 ellipsoid with `measureArea: 'ellipsoid'`, or with your own function
- **Headless mode** — Disable the toolbar and drive everything via API

## Quick Start

```bash
npm install @sindicum/libre-draw maplibre-gl
```

```typescript
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { LibreDraw } from '@sindicum/libre-draw';

// MapLibre GL JS v6 loads its worker from a URL you give it once (this is the Vite form;
// see https://maplibre.org/maplibre-gl-js/docs/#installation for other bundlers).
// On MapLibre v5 the worker is inside the bundle: drop this call and the import above.
maplibregl.setWorkerUrl(workerUrl);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://demotiles.maplibre.org/style.json',
  center: [0, 0],
  zoom: 2,
});

const draw = new LibreDraw(map);

draw.on('create', (e) => {
  console.log('Feature created:', e.feature.geometry.type, e.feature);
});

draw.on('update', (e) => {
  console.log('Feature updated:', e.feature.geometry.type, e.feature);
});
```

## API

### Constructor

```typescript
new LibreDraw(map: maplibregl.Map, options?: LibreDrawOptions)
```

### Methods

| Method                           | Description                                                                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setMode(mode)`                  | Set active mode: `'idle'`, `'draw-point'`, `'draw-line'`, `'draw-polygon'`, `'draw-rectangle'`, `'draw-angled-rectangle'`, `'select'`, `'split'`, `'union'`, `'setback'`, `'rotate'`, `'cut'`, or `'reshape'` |
| `getMode()`                      | Get the current mode                                                                                                                                                                                          |
| `setInputMethod(method)`         | How the drawing modes take a point: `'tap'` (click / tap the map) or `'reticle'` (center crosshair and an "Add point" button)                                                                                 |
| `getInputMethod()`               | Get the current input method                                                                                                                                                                                  |
| `setTopologicalEditing(enabled)` | Edit shared polygon vertices together in select mode (on / off)                                                                                                                                               |
| `getTopologicalEditing()`        | Whether shared polygon vertices are edited together                                                                                                                                                           |
| `finishDrawing()`                | Finish the in-progress line or polygon                                                                                                                                                                        |
| `cancelDrawing()`                | Discard the in-progress draft                                                                                                                                                                                 |
| `undoLastVertex()`               | Take back the last placed point of the draft                                                                                                                                                                  |
| `getDraftVertexCount()`          | Get the number of points in the current draft                                                                                                                                                                 |
| `getFeatures()`                  | Get all features as an array                                                                                                                                                                                  |
| `toGeoJSON()`                    | Export all features as a GeoJSON FeatureCollection                                                                                                                                                            |
| `getFeatureById(id)`             | Get a single feature by ID                                                                                                                                                                                    |
| `getArea(id)`                    | Get a polygon's area in square meters (holes subtracted); `undefined` for an unknown id, a line, or a point                                                                                                   |
| `setFeatures(geojson)`           | Replace all features with a GeoJSON FeatureCollection (all or nothing, returns `{ ok, ... }`)                                                                                                                 |
| `addFeatures(features)`          | Add an array of GeoJSON Feature objects (undoable as one step). Returns one `{ valid, id, reason?, message? }` per feature; invalid entries are reported there, never thrown                                  |
| `validateFeature(feature)`       | Check an object against the same rules as `addFeatures` without adding it and without throwing                                                                                                                |
| `deleteFeature(id)`              | Delete a feature by ID (undoable)                                                                                                                                                                             |
| `updateFeature(id, patch)`       | Replace a feature's geometry and/or properties (undoable, returns `{ ok, ... }`)                                                                                                                              |
| `rotate(id, angleDeg)`           | Rotate a polygon or line around its centroid (undoable, returns `{ ok, ... }`)                                                                                                                                |
| `split(id, line)`                | Split a polygon or line along the line through two points, or a polygon along an edge by distance or area (`{ edge, distance }` / `{ edge, area }`) (undoable, returns `{ ok, ... }`)                         |
| `setback(id, edge, amount)`      | Move one edge of a polygon inward by a distance in meters, or by the area to cut off with `{ area }` (undoable, returns `{ ok, ... }`)                                                                        |
| `union(ids)`                     | Merge two or more polygons into one (undoable, returns `{ ok, ... }`)                                                                                                                                         |
| `cut(id, cutter)`                | Cut the area of a ring out of a polygon (undoable, returns `{ ok, ... }`)                                                                                                                                     |
| `reshape(id, line)`              | Replace part of a polygon's outer ring with a line (undoable, returns `{ ok, ... }`)                                                                                                                          |
| `selectFeature(id)`              | Programmatically select a feature (returns `false` for an unknown id)                                                                                                                                         |
| `selectFeatures(ids)`            | Select several features at once (returns `false` for an empty list or any unknown id)                                                                                                                         |
| `clearSelection()`               | Clear the current selection                                                                                                                                                                                   |
| `getSelectedFeatureIds()`        | Get IDs of selected features                                                                                                                                                                                  |
| `undo()`                         | Undo the last action                                                                                                                                                                                          |
| `redo()`                         | Redo the last undone action                                                                                                                                                                                   |
| `canUndo()` / `canRedo()`        | Whether there is something to undo / redo (also carried by the `historychange` event)                                                                                                                         |
| `setSetbackDistance(meters)`     | Set the distance the setback mode previews and applies (the value behind the toolbar's field; works with `toolbar: false`)                                                                                    |
| `getSetbackDistance()`           | Get that distance                                                                                                                                                                                             |
| `setSetbackArea(squareMeters)`   | Set an area in square meters for the setback mode to cut, in place of the distance                                                                                                                            |
| `getSetbackArea()`               | Get that area (`undefined` while the distance applies)                                                                                                                                                        |
| `setSetbackOperation(operation)` | Choose whether the setback mode cuts the band off (`'setback'`) or splits the polygon (`'split'`)                                                                                                             |
| `getSetbackOperation()`          | Get that choice                                                                                                                                                                                               |
| `getSetbackEdge()`               | Get the edge picked in the setback mode (`undefined` until one is picked), to pass to `setback()`                                                                                                             |
| `setLayers(layers)`              | Replace the MapLibre layers LibreDraw draws with (see `DEFAULT_LAYERS` and `SOURCE_IDS`)                                                                                                                      |
| `on(event, callback)`            | Register an event listener                                                                                                                                                                                    |
| `off(event, callback)`           | Remove an event listener                                                                                                                                                                                      |
| `destroy()`                      | Clean up all resources                                                                                                                                                                                        |

### Events

| Event             | Payload                                                    | Description                                                                |
| ----------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| `create`          | `{ feature }`                                              | A feature was created (point, line, or polygon)                            |
| `update`          | `{ feature, oldFeature }`                                  | A feature was updated                                                      |
| `delete`          | `{ feature }`                                              | A feature was deleted                                                      |
| `split`           | `{ originalFeature, features: [featureA, featureB] }`      | A polygon or line was split into two                                       |
| `splitfailed`     | `{ reason, featureId }`                                    | Split operation failed                                                     |
| `setback`         | `{ originalFeature, feature, edgeIndex, distance, area? }` | Setback operation succeeded                                                |
| `setbackfailed`   | `{ reason, featureId }`                                    | Setback operation failed                                                   |
| `union`           | `{ originalFeatures: [...features], feature }`             | Two or more polygons were merged into one                                  |
| `unionfailed`     | `{ reason, featureIds }`                                   | Union operation failed                                                     |
| `cut`             | `{ originalFeature, features: [...pieces] }`               | An area was cut out of a polygon                                           |
| `cutfailed`       | `{ reason, featureId }`                                    | Cut operation failed                                                       |
| `reshape`         | `{ originalFeature, feature }`                             | Part of a polygon's boundary was redrawn                                   |
| `reshapefailed`   | `{ reason, featureId }`                                    | Reshape operation failed                                                   |
| `rotate`          | `{ originalFeature, feature, angle }`                      | A polygon or line was rotated                                              |
| `selectionchange` | `{ selectedIds }`                                          | Selection changed                                                          |
| `modechange`      | `{ mode, previousMode }`                                   | Active mode changed                                                        |
| `draftchange`     | `{ vertexCount }`                                          | The in-progress draft gained or lost a point, or was finished or discarded |
| `historychange`   | `{ canUndo, canRedo }`                                     | The undo / redo stacks changed                                             |
| `editrejected`    | `{ action, reason, featureId? }`                           | An edit on the map or a rotation was refused and nothing changed           |

Every payload also carries `origin: 'api' | 'user'`, so a listener can tell changes made through the API (its own `addFeatures()` / `deleteFeature()` / `undo()` …) from the user's pointer, toolbar, and keyboard input.

### Options

```typescript
interface LibreDrawOptions {
  toolbar?:
    | boolean
    | {
        position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
        controls?: {
          drawPoint?: boolean;
          drawLine?: boolean;
          drawPolygon?: boolean;
          drawRectangle?: boolean;
          drawAngledRectangle?: boolean;
          inputMethod?: boolean; // tap / center reticle toggle
          select?: boolean;
          split?: boolean;
          cut?: boolean;
          reshape?: boolean;
          union?: boolean;
          setback?: boolean;
          rotate?: boolean;
          delete?: boolean;
          undo?: boolean;
          redo?: boolean;
        };
      };
  keyboard?: boolean | { undoRedo?: boolean }; // Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y. Default: true
  historyLimit?: number; // Default: 100
  layers?: LayerSpecification[]; // MapLibre layers to draw with instead of DEFAULT_LAYERS
  snap?: boolean | { enabled?: boolean; threshold?: number }; // Default: true
  locale?: 'en' | 'ja'; // UI language. Default: 'en'
  messages?: Partial<Messages>; // Override individual UI strings
  inputMethod?: 'tap' | 'reticle'; // How drawing modes take a point. Default: 'tap'
  coordinatePrecision?: number | false; // Decimal places of stored coordinates (0–15). Default: 8
  topologicalEditing?: boolean; // Edit vertices shared by adjacent polygons together. Default: false
  measureArea?: 'ellipsoid' | ((geometry: PolygonGeometry) => number); // Area calculation for getArea(). Default: sphere (@turf/area)
}
```

Set `toolbar: false` for headless mode (API-only, no UI). Undo / redo keyboard shortcuts stay active in headless mode and only fire while the map has focus; set `keyboard: false` to turn them off.

## Documentation

Full documentation with interactive demos is available at:

**https://sindicum.github.io/libre-draw/**

Every method answers with a return value (`{ ok, ... }`, per-feature results, or a boolean) and throws only for misuse of the instance, so the same API serves your own code and an AI agent. See [Programmatic API](https://sindicum.github.io/libre-draw/guide/programmatic-api) for the return value / exception table and the `origin` rules. A reference MCP server for local use is available in [`examples/mcp`](./examples/mcp).

What LibreDraw does not support (such as MultiPolygon) and the conditions each operation needs are listed in [Known Limitations](https://sindicum.github.io/libre-draw/guide/limitations).

## Versioning

LibreDraw follows [Semantic Versioning](https://semver.org/): from 1.0.0 on, only major versions break the public API (before 1.0.0, a `0.x` minor version may). See [Versioning and Stability](https://sindicum.github.io/libre-draw/guide/versioning) for what the public API covers.

## Development

```bash
# Install dependencies
npm install

# Run dev server with example
npm run dev

# Run tests
npm test

# Lint
npm run lint

# Type check
npm run typecheck

# Build
npm run build

# Documentation site
npm run docs:dev

# Format (Prettier)
npm run format
```

`.git-blame-ignore-revs` lists commits that only reformat code. Run this once
per clone so `git blame` skips them and shows who actually wrote each line
(GitHub's blame view honours the file without any setup):

```bash
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

## Requirements

- MapLibre GL JS v5 or v6 (peer dependency, `>=5.0.0 <7.0.0`)
- Modern browser with WebGL support (WebGL2 with MapLibre v6)

## License

[MIT](./LICENSE)
