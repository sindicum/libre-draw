# Programmatic API

What the toolbar does is also a method or an event on `LibreDraw` (with the few exceptions
listed under [Building your own UI](#building-your-own-ui)), so a program can take part in
a map that a person is editing: an application script, a sync loop, an AI agent driving
the same page, or a UI of your own in place of the toolbar. The API is made for that
setting, where a person sees the map and the changes on it. Batch work that nobody watches
(reprojecting a dataset, splitting ten thousand parcels overnight) belongs on the server,
writing to your database; use LibreDraw for the map people edit.

LibreDraw always runs in a browser, next to a MapLibre map. Running it, or its geometry
operations, without a map on the server is not supported.

Two parts of the API make it a contract a program can rely on:

- **Structured results.** A method that takes data answers with a value, never with an
  exception: [`OperationResult`](/api/types#operationresult) for the operations,
  [`AddFeatureResult[]`](/api/types#addfeatureresult) for `addFeatures`, and
  [`FeatureValidationResult`](/api/types#featurevalidationresult) for `validateFeature`.
  See [Return values and exceptions](#return-values-and-exceptions).
- **Event origin.** Every event carries `origin: 'api' | 'user'`, so a listener can tell
  a program's changes from the person's own edits. See [Event origin](#event-origin).

## Return values and exceptions

`LibreDraw` throws a [`LibreDrawError`](/api/types#libredrawerror) only for misuse of the
instance: a call after `destroy()`, a mode name that does not exist, an unsupported
`locale` in the constructor, an unsupported input method (in the constructor or
`setInputMethod`), a `coordinatePrecision` that is not an integer from 0 to 15 or `false`,
a `measureArea` that is neither `'ellipsoid'` nor a function, or an unknown operation in
`setSetbackOperation`. A `measureArea` function you pass is your code:
what it throws reaches the caller of `getArea`, and of `setback` and `split` given an area,
unchanged. Everything about the data you pass (an unknown id, an invalid
geometry, a line that misses the polygon) comes back in the return value. Argument _types_
are TypeScript's job: the library does not check them at runtime, and `split(id, undefined)`
fails with an ordinary `TypeError` like any JavaScript call.

Every method except `destroy()` throws `LibreDrawError` once the instance is destroyed;
the table leaves that out.

| Method                           | Returns                                                         | Throws                                     | Notes                                                                                                                                                                                                                                                                                                |
| -------------------------------- | --------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setMode(mode)`                  | `void`                                                          | Unknown mode name                          | Emits `modechange`. Nothing changes when it throws.                                                                                                                                                                                                                                                  |
| `getMode()`                      | [`ModeName`](/api/types#modename)                               | never                                      |                                                                                                                                                                                                                                                                                                      |
| `setInputMethod(method)`         | `void`                                                          | Unknown method                             | `'tap'` or `'reticle'`. Keeps the draft. Nothing changes when it throws.                                                                                                                                                                                                                             |
| `getInputMethod()`               | [`InputMethod`](/api/types#inputmethod)                         | never                                      |                                                                                                                                                                                                                                                                                                      |
| `setTopologicalEditing(enabled)` | `void`                                                          | never                                      | Applies from the next vertex drag or delete in `select` mode; a drag in progress keeps its setting.                                                                                                                                                                                                  |
| `getTopologicalEditing()`        | `boolean`                                                       | never                                      |                                                                                                                                                                                                                                                                                                      |
| `setSetbackDistance(meters)`     | `boolean`                                                       | never                                      | `false` for a value that is not a finite positive number: nothing changes.                                                                                                                                                                                                                           |
| `getSetbackDistance()`           | `number`                                                        | never                                      |                                                                                                                                                                                                                                                                                                      |
| `setSetbackArea(squareMeters)`   | `boolean`                                                       | never                                      | `false` for a value that is not a finite positive number: nothing changes.                                                                                                                                                                                                                           |
| `getSetbackArea()`               | `number \| undefined`                                           | never                                      | `undefined` while the mode uses the distance                                                                                                                                                                                                                                                         |
| `setSetbackOperation(operation)` | `void`                                                          | a value other than `'setback'` / `'split'` |                                                                                                                                                                                                                                                                                                      |
| `getSetbackOperation()`          | [`SetbackOperation`](/api/types#setbackoperation)               | never                                      |                                                                                                                                                                                                                                                                                                      |
| `getSetbackEdge()`               | [`EdgeRef`](/api/types#edgeref) `\| undefined`                  | never                                      | `undefined` outside setback mode, before an edge is picked, and after the setback runs or is cancelled.                                                                                                                                                                                              |
| `getFeatures()`                  | [`LibreDrawFeature[]`](/api/types#libredrawfeature)             | never                                      |                                                                                                                                                                                                                                                                                                      |
| `toGeoJSON()`                    | [`FeatureCollection`](/api/types#featurecollection)             | never                                      |                                                                                                                                                                                                                                                                                                      |
| `setFeatures(geojson)`           | [`OperationResult`](/api/types#operationresult)                 | never                                      | All or nothing: `invalid-geojson` when the input or one of its features is invalid. `created` is the new set, `deleted` the previous one. Resets history and selection; emits no `create` / `delete`.                                                                                                |
| `addFeatures(features)`          | [`AddFeatureResult[]`](/api/types#addfeatureresult)             | never                                      | One entry per input, in order. Valid entries are added as one undo step; invalid ones carry `invalid-feature` or `duplicate-id` as `reason`.                                                                                                                                                         |
| `validateFeature(feature)`       | [`FeatureValidationResult`](/api/types#featurevalidationresult) | never                                      | Checks the Feature only (envelope, geometry type, finite coordinates within range, ring closure, non-degenerate rings, self-intersection), as given and once rounded to `coordinatePrecision`; returns the rounded copy. Does not check duplicate ids. An invalid feature reports `invalid-feature`. |
| `getFeatureById(id)`             | `LibreDrawFeature \| undefined`                                 | never                                      |                                                                                                                                                                                                                                                                                                      |
| `getArea(id)`                    | `number \| undefined`                                           | never                                      | Square meters, holes subtracted. `undefined` for an unknown id, a LineString, or a Point. Anything a `measureArea` function throws propagates.                                                                                                                                                       |
| `deleteFeature(id)`              | `LibreDrawFeature \| undefined`                                 | never                                      | `undefined` for an unknown id: nothing recorded, no event.                                                                                                                                                                                                                                           |
| `updateFeature(id, patch)`       | `OperationResult`                                               | never                                      | `not-found`, `geometry-type-mismatch`, `empty-patch`, or `invalid-feature`.                                                                                                                                                                                                                          |
| `rotate(id, angleDeg)`           | `OperationResult`                                               | never                                      | `not-found`, `not-rotatable`, `no-rotation`, or the `editrejected` reason of a rotated shape that fails validation.                                                                                                                                                                                  |
| `split(id, line)`                | `OperationResult`                                               | never                                      | `not-found`, `not-splittable`, with an edge `not-polygon`, `invalid-edge`, `invalid-distance`, `invalid-area` or `invalid-amount`, or a [`SplitFailReason`](/api/events#splitfailed) (also emits `splitfailed`). With an area, anything a `measureArea` function throws propagates.                  |
| `setback(id, edge, amount)`      | `OperationResult`                                               | never                                      | `not-found`, `not-polygon`, `invalid-edge`, `invalid-distance`, `invalid-area`, `invalid-amount`, or a [`SetbackFailReason`](/api/events#setbackfailed) (also emits `setbackfailed`). With an area, anything a `measureArea` function throws propagates.                                             |
| `union(ids)`                     | `OperationResult`                                               | never                                      | `unsupported-count`, `not-found`, or a [`UnionFailReason`](/api/events#unionfailed) (also emits `unionfailed`).                                                                                                                                                                                      |
| `cut(id, cutter)`                | `OperationResult`                                               | never                                      | `not-found`, `not-polygon`, `invalid-cutter`, or a [`CutFailReason`](/api/events#cutfailed) (also emits `cutfailed`).                                                                                                                                                                                |
| `reshape(id, line)`              | `OperationResult`                                               | never                                      | `not-found`, `not-polygon`, `invalid-line`, or a [`ReshapeFailReason`](/api/events#reshapefailed) (also emits `reshapefailed`).                                                                                                                                                                      |
| `selectFeature(id)`              | `boolean`                                                       | never                                      | `false` for an unknown id: mode and selection unchanged, no event.                                                                                                                                                                                                                                   |
| `selectFeatures(ids)`            | `boolean`                                                       | never                                      | `false` for an empty list or any unknown id: mode and selection unchanged, no event.                                                                                                                                                                                                                 |
| `getSelectedFeatureIds()`        | `string[]`                                                      | never                                      |                                                                                                                                                                                                                                                                                                      |
| `clearSelection()`               | `void`                                                          | never                                      |                                                                                                                                                                                                                                                                                                      |
| `finishDrawing()`                | `boolean`                                                       | never                                      | `false` outside a drawing mode (or in `cut` / `reshape` before a target is picked), with too few vertices, or when closing the ring would self-intersect. In `cut` / `reshape`, `false` when the operation fails.                                                                                    |
| `cancelDrawing()`                | `void`                                                          | never                                      | No-op outside a drawing mode. In `cut` / `reshape`, discards the draft and keeps the target.                                                                                                                                                                                                         |
| `getDraftVertexCount()`          | `number`                                                        | never                                      |                                                                                                                                                                                                                                                                                                      |
| `undoLastVertex()`               | `boolean`                                                       | never                                      | `false` outside a drawing mode with a draft (`cut` / `reshape` count once a target is picked), or when the draft is empty.                                                                                                                                                                           |
| `setLayers(layers)`              | `void`                                                          | never                                      | MapLibre reports a bad definition with its `error` event; LibreDraw does not check them.                                                                                                                                                                                                             |
| `undo()` / `redo()`              | `boolean`                                                       | never                                      | `false` when there is nothing to undo / redo.                                                                                                                                                                                                                                                        |
| `canUndo()` / `canRedo()`        | `boolean`                                                       | never                                      | Reads the history without changing it.                                                                                                                                                                                                                                                               |
| `on()` / `off()`                 | `void`                                                          | never                                      |                                                                                                                                                                                                                                                                                                      |
| `destroy()`                      | `void`                                                          | never                                      | Idempotent.                                                                                                                                                                                                                                                                                          |

The failure codes of each operation are listed on the [Types](/api/types#operation-result-types)
page. `reason` is always one of these codes, so compare it without parsing. When validation
rejects the input or the result (`invalid-geojson`, `invalid-feature`, and the validation
failures of `rotate`), the readable detail is in `message`; its wording is not part of the API.

## Calls during a drag

A call that changes features, or undoes or redoes a change, first cancels any drag or
preview in progress, whichever feature it moves: a vertex, body, point, or
multi-selection drag in `select` mode (including the polygons that move along with a
shared vertex), and a drag or a typed-angle preview in `rotate` mode. The moved features
go back to their shapes at drag start, with no history entry and no event, and only then
does the call run.

These calls are `updateFeature`, `rotate`, `split`, `setback`, `union`, `cut`, `reshape`,
`addFeatures`, `setFeatures`, `deleteFeature`, and `undo` / `redo` (also from the toolbar
and the shortcuts). Calling one cancels the drag even when it then fails or changes
nothing, such as an unknown id or input that is all invalid. The one exception is
`undo()` / `redo()` with nothing to undo or redo, which cancel nothing.

So results, history, and events never carry a half-dragged shape: the `oldFeature` of an
`update` and the shape `undo()` restores are the shapes before the drag. The rest of the
cancelled drag changes nothing; the person drags again after releasing.

## Event origin

Every event payload carries `origin`. It is decided by the call path, not by the kind of
change:

| What happened                                                                                               | `origin`                                                                                            |
| ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| The person used the toolbar, the pointer, touch, or a key (Delete, Escape)                                  | `'user'`                                                                                            |
| Your code called a public method                                                                            | `'api'`                                                                                             |
| The person pressed Undo / Redo (the button or Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y), even to revert an API change | `'user'`                                                                                            |
| Your code called `undo()` / `redo()`, even to revert the person's edit                                      | `'api'`                                                                                             |
| Your code called a public method from inside a `'user'` event listener                                      | The nested call's own events are `'api'`; the remaining events of the person's action stay `'user'` |
| Your code called `finishDrawing()` on a draft the person was drawing                                        | `'api'`                                                                                             |
| The person pressed a button of your own UI, which called a public method                                    | `'api'` (only the built-in toolbar, the pointer, and the keyboard are `'user'`)                     |

The value says who triggered the change, not whose change is being undone. Use it to keep a
sync loop from echoing its own writes:

```ts
draw.on('delete', (e) => {
  if (e.origin === 'api') return; // our own call
  api.deleteParcel(e.feature.id); // the person's change
});
```

## Building your own UI

With `toolbar: false` you can replace the built-in toolbar with your own buttons. Every
button of the toolbar maps onto a public method, and every state it shows is readable
through a method and announced by an event, so a custom UI never has to guess:

| Toolbar control                         | Method                                                                                                                                                    | State to show                                               | Event that announces a change            |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------- |
| Mode buttons                            | `setMode(mode)` (`'idle'` to switch off)                                                                                                                  | `getMode()`                                                 | `modechange`                             |
| Input method toggle                     | `setInputMethod(method)`                                                                                                                                  | `getInputMethod()`                                          | none; only your UI changes it            |
| Delete                                  | `deleteFeature(id)` per selected id                                                                                                                       | `getSelectedFeatureIds().length > 0`                        | `selectionchange`                        |
| Undo / Redo                             | `undo()` / `redo()`                                                                                                                                       | `canUndo()` / `canRedo()`                                   | `historychange`                          |
| Union execute (union mode, 2+ selected) | `union(getSelectedFeatureIds())`                                                                                                                          | `getMode()` and `getSelectedFeatureIds()`                   | `modechange`, `selectionchange`          |
| Setback distance field                  | `setSetbackDistance(meters)`                                                                                                                              | `getSetbackDistance()`                                      | none; only your UI changes it            |
| Setback area field (unit m²)            | `setSetbackArea(squareMeters)`                                                                                                                            | `getSetbackArea()` (`undefined` while the distance applies) | none; only your UI changes it            |
| Setback cut off / split                 | `setSetbackOperation(operation)`                                                                                                                          | `getSetbackOperation()`                                     | none; only your UI changes it            |
| Setback execute                         | `setback(id, edge, distance)` or `split(id, { edge, distance })` (`{ area }`, `{ edge, area }` for an area), with `getSetbackEdge()` and the values above | `getSetbackEdge()` (`undefined` until an edge is picked)    | none; read it when the button is pressed |
| Rotate angle field and execute          | `rotate(id, angleDeg)`                                                                                                                                    | `getMode()` and `getSelectedFeatureIds()`                   | `modechange`, `selectionchange`          |
| Finish / undo point (reticle bar)       | `finishDrawing()` / `undoLastVertex()` / `cancelDrawing()`                                                                                                | `getDraftVertexCount()`                                     | `draftchange`                            |

The repository has a working page built this way in
[`examples/custom-ui`](https://github.com/sindicum/libre-draw/tree/main/examples/custom-ui):
`state.ts` turns those readings into button states, `main.ts` re-reads them after each of
the four events above. Run it with `npx vite examples/custom-ui`.

Three things the toolbar does have no equivalent in the API:

- **Rotation preview.** The toolbar's angle field redraws the selected feature at the
  typed angle before Enter commits it. `rotate(id, angleDeg)` commits at once; offer
  `undo()` instead of a preview.
- **Union execute clears the selection.** `union(ids)` leaves the selection as it was
  (minus the merged features); call `clearSelection()` after it if you want the same
  behaviour.
- **Delete as one undo step.** The toolbar's Delete button removes the whole selection as
  one history entry. `deleteFeature(id)` records one entry per call, so deleting three
  selected features takes three `undo()` calls to revert.

Events caused by your UI's buttons carry `origin: 'api'`, like any other call of a public
method. Only the built-in toolbar, pointer and touch input on the map, and the keyboard
shortcuts are `'user'`. A sync loop that filters on `origin` therefore treats your UI as
part of the program, which is usually what you want; if it must tell the person's clicks
on your buttons from your own automated calls, keep that distinction in your UI code.

## Showing the area of a polygon

LibreDraw draws no area label: [`getArea(id)`](/api/libre-draw#getarea-id) returns square
meters and your page decides the unit, the digits, and where to show it. The committed
area of a polygon changes only when the selection changes or when the history does (a
committed edit, undo, redo), so re-reading it on `selectionchange` and `historychange`
keeps a display in step. During a drag, `getArea` returns the area of the shape on
screen, and such a display shows the new area once the drag is dropped. The [live demo](/examples/) shows the area of the one selected polygon
with this code:

```ts
const label = document.getElementById('area')!;

function formatArea(squareMeters: number): string {
  return squareMeters >= 10000
    ? `${(squareMeters / 10000).toFixed(2)} ha`
    : `${squareMeters.toFixed(1)} m²`;
}

function showArea(): void {
  const ids = draw.getSelectedFeatureIds();
  const area = ids.length === 1 ? draw.getArea(ids[0]) : undefined;
  label.hidden = area === undefined;
  if (area !== undefined) label.textContent = `Area: ${formatArea(area)}`;
}

draw.on('selectionchange', showArea);
draw.on('historychange', showArea);
```

The default is a sphere with the mean Earth radius. For surveyed land, set
`measureArea: 'ellipsoid'` to measure on the GRS80 ellipsoid, as GIS software does. For a
projected area, pass your own function as `measureArea`; `getArea` then returns whatever
it returns.

## Using it from an AI agent

An agent is one more program: give it the methods as tools, pass the arguments through, and
hand the return value back untouched. When an operation answers `{ ok: false, reason }`
nothing on the map has changed, so the agent reads `reason` and retries. (`addFeatures` is
per feature: the valid entries of a call are added even when others are rejected.)

```ts
const draw = new LibreDraw(map, { toolbar: false }); // toolbar-free; the map and the browser are still required

const result = draw.split('parcel', [
  [139.76, 35.6825],
  [139.774, 35.6865],
]);
if (!result.ok) console.warn(result.reason); // e.g. 'invalid-intersection-count'

draw.on('split', (e) => {
  if (e.origin === 'api') return; // the agent's call
  // ... a person split something with the split mode
});
```

Three things to know before wiring one up:

- **Changes are immediate.** A successful operation is on the map, in the history, and
  reported to listeners before the call returns. There is no staging area, so you cannot
  hold an agent's change back for a preview and commit it later.
- **Pre-checks cover the Feature, not the operation.** `validateFeature` tells you whether a
  Feature's shape would be accepted by `addFeatures`, `setFeatures`, or as an `updateFeature`
  patch; it does not check ids, so pair it with `getFeatureById` when a duplicate would
  matter. Whether a split line crosses the polygon exactly twice, or two polygons touch, is
  only known by running the operation; the result says so.
- **Rejecting is `undo()`, and it reverts the latest step whoever made it.** Use it only when
  you know no other change happened since: watch for `origin: 'user'` events in between.
  There is no public method that reads the top of the history.

## The reference MCP server

The repository ships a working bridge in
[`examples/mcp`](https://github.com/sindicum/libre-draw/tree/main/examples/mcp): a Node
MCP server (stdio transport) that exposes the methods an agent needs as tools (reading,
adding, updating, deleting, the five operations, selecting, undo / redo) and relays each
call over a WebSocket to a browser page running LibreDraw. An `OperationResult` and an
`AddFeatureResult[]` are passed back to the agent unchanged; the page maps the `boolean` of
`selectFeature` onto `{ ok, reason }` and the `undefined` of `getFeatureById` /
`deleteFeature` onto `null` so every result is JSON. The page's log panel shows each event
with its `origin`.

```mermaid
flowchart LR
    Client["MCP client"] -->|"tool call (stdio)"| Server["Node server<br/>examples/mcp/server"]
    Server -->|"{ id, tool, args } (WebSocket)"| Page["Browser page<br/>examples/mcp/page"]
    Page -->|"draw.xxx(...)"| Draw["LibreDraw"]
    Draw -->|"return value"| Page
    Page -->|"{ id, result }"| Server
    Server -->|"tool result"| Client
```

Events do not travel this way. The page only answers requests, so a change the person makes
with the toolbar shows up in the log panel (with `origin: 'user'`) but never reaches the MCP
client. An agent that needs the current state reads it again with `get_features` or
`get_feature` before acting.

It is demo code that you run locally: the server binds to `127.0.0.1` and talks to a map
page you start from the repository with `npx vite examples/mcp`. The hosted demos on this
site are not connected to it.

MCP-specific code lives only in the example: the library itself does not depend on any
AI protocol, and the same methods serve both people and agents. See the example's README
for setup, the tool list, and the "split this parcel along the road" walkthrough.

## In production

LibreDraw always runs in a browser, next to a MapLibre map, so wiring an agent to it in a
real deployment is a question of routing: which user's page should a call reach, and who
is allowed to make it. The example answers neither (stdio, one page, localhost, no
authentication), so treat it as a proof of the contract rather than a deployment template.

What carries over unchanged:

- **The tool definitions** (`server/tools.ts`): names, descriptions, and argument shapes,
  one per query or editing method of the public API (mode, layer and lifecycle calls
  stay with the page). They work as MCP tools, and the same names, descriptions, and
  argument shapes can be adapted to the tool definition format of a direct LLM tool-use
  call.
- **The page-side dispatch** (`page/dispatch.ts`): tool name to `draw.xxx(...)`, with the
  `boolean` of `selectFeature` mapped onto `{ ok, reason }` and a catch for instance misuse
  (`{ ok: false, reason: 'dispatch-error', message }`).
- **The broker pattern** (`server/bridge-host.ts`): request ids, a timeout per call, and an
  immediate `{ ok: false, reason: 'no-client' }` when no page is attached. Keep one broker
  per user session instead of one for the process.
- **The contract**: pass the return values through untouched, let the agent read `reason`
  and retry, and use `origin: 'api'` to show, log, or gate the agent's changes.

What to replace:

- **Transport.** For a remote or shared MCP service, use MCP's Streamable HTTP instead of
  stdio so the server can be a long-running service that several clients reach. stdio
  remains fine for a server that runs next to a single local client.
- **Authentication and routing.** Authenticate the MCP client (for example OAuth), identify
  the page through your application's own login session, and route each call to that
  session's socket. Do not rely on a single-connection server.
- **Channel.** Use `wss://` with an `Origin` allowlist for your own domain; drop the
  loopback-only binding.
- **Confirmation.** An agent's change is on the map as soon as the call returns; there is
  no preview step in the library. To let the person accept or reject it, show it (the
  `origin: 'api'` event is the hook) and offer an undo: `undo()` reverts the latest step, so
  offer it only while no `origin: 'user'` event has arrived since. For a real approval flow,
  keep the agent's proposal in your own state and call LibreDraw once the person accepts.

If the agent's tool loop runs in the same browser page as LibreDraw, rather than in an
external MCP client, the bridge is not needed: call the LLM with tool use from that page
and implement each tool as a direct call on the `LibreDraw` instance.
