# Events

LibreDraw emits events during drawing and editing operations. Subscribe and unsubscribe using the [`on`](/api/libre-draw#on-type-listener) and [`off`](/api/libre-draw#off-type-listener) methods.

## Event Map

```ts
interface LibreDrawEventMap {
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
```

Features in every payload are deep copies taken when the event fires: a listener may keep or change them without affecting the store.

## Event origin

Every payload carries an `origin` telling you who caused the change:

```ts
type EventOrigin = 'api' | 'user';
```

| Value    | Meaning                                                                                                                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'api'`  | A public `LibreDraw` method was running: `addFeatures()`, `deleteFeature()`, `setMode()`, `selectFeature()`, `selectFeatures()`, `clearSelection()`, `finishDrawing()`, `cancelDrawing()`, `undo()`, `redo()`, … and anything they trigger. |
| `'user'` | Pointer or touch input on the map, a toolbar button (including its Undo / Redo / Delete buttons), or a keyboard shortcut.                                                                                                                   |

Use it to keep a sync loop from reacting to its own changes:

```ts
draw.on('delete', (e) => {
  if (e.origin === 'api') return; // we did this ourselves, no need to echo it
  api.deleteParcel(e.feature.id);
});
```

The value is decided by the call path, not by the kind of change: the same `delete` is `'api'` from `deleteFeature()` and `'user'` from the Delete key. A public method invoked from inside a `'user'` listener stamps only its own events; the surrounding user-originated events keep `'user'`.

## Failure reasons

The `reason` of the `*failed` events (`splitfailed`, `setbackfailed`, `unionfailed`, `cutfailed`, `reshapefailed`) is one of the values listed under each event, but its type also accepts any other string: a minor version may add values (removing one is a breaking change; see [Versioning and Stability](/guide/versioning)). Your editor still suggests the known values; give a `switch` on `reason` a `default` branch for values you do not know.

```ts
draw.on('cutfailed', (e) => {
  switch (e.reason) {
    case 'no-overlap':
      showHint('Draw the cutter across the polygon');
      break;
    default:
      showHint(`Cut failed: ${e.reason}`);
  }
});
```

---

## `create`

Emitted when a new feature is created.
In `draw-point` mode this happens on each click/tap. In `draw-line` mode it happens when the line is finalized. In `draw-polygon` mode it happens when the polygon is completed. In `draw-rectangle` mode it happens on the second corner click, and in `draw-angled-rectangle` mode on the third click (the width point).

It also fires once per feature from [`addFeatures()`](/api/libre-draw#addfeatures-features), and from history: redoing a `create` emits it again, and undoing a `delete`, `split`, `setback`, `union`, or a `cut` that split the polygon apart emits `create` for every feature that comes back.

### Payload: `CreateEvent`

```ts
interface CreateEvent {
  origin: EventOrigin;
  feature: LibreDrawFeature;
}
```

| Property  | Type                                              | Description                                             |
| --------- | ------------------------------------------------- | ------------------------------------------------------- |
| `origin`  | [`EventOrigin`](#event-origin)                    | Who caused the change: `'api'` or `'user'`              |
| `feature` | [`LibreDrawFeature`](/api/types#libredrawfeature) | The newly created Point, LineString, or Polygon feature |

### Example

```ts
draw.on('create', (e) => {
  console.log('New feature:', e.feature.id, e.feature.geometry.type);

  if (e.feature.geometry.type === 'Polygon') {
    console.log('Vertices:', e.feature.geometry.coordinates[0].length - 1);
  }
});
```

---

## `update`

Emitted when an existing feature is modified.
This includes vertex edits and dragging of polygons and lines, point dragging in select mode, and [`updateFeature()`](/api/libre-draw#updatefeature-id-patch). Dragging several selected features together emits one `update` per feature (and records a single undo step). Undo and redo of any `update` (including rotations and reshapes, see [`rotate`](#rotate) and [`reshape`](#reshape)) emit it as well, with `feature` / `oldFeature` describing the direction of the change. Undoing a [`cut`](#cut) that kept the polygon's id (a hole or a notch) also emits `update`.

### Payload: `UpdateEvent`

```ts
interface UpdateEvent {
  origin: EventOrigin;
  feature: LibreDrawFeature;
  oldFeature: LibreDrawFeature;
}
```

| Property     | Type                                              | Description                                                   |
| ------------ | ------------------------------------------------- | ------------------------------------------------------------- |
| `origin`     | [`EventOrigin`](#event-origin)                    | Who caused the change: `'api'` or `'user'`                    |
| `feature`    | [`LibreDrawFeature`](/api/types#libredrawfeature) | The updated Point, LineString, or Polygon feature (new state) |
| `oldFeature` | [`LibreDrawFeature`](/api/types#libredrawfeature) | The feature before the update (previous state)                |

### Example

```ts
draw.on('update', (e) => {
  console.log('Feature updated:', e.feature.id, e.feature.geometry.type);
  console.log('Old coordinates:', e.oldFeature.geometry.coordinates);
  console.log('New coordinates:', e.feature.geometry.coordinates);
});
```

---

## `delete`

Emitted when a feature is deleted (via toolbar button, Delete key, or `deleteFeature()` API). Deleting a multi-selection emits one `delete` per feature (and records a single undo step). History emits it too: undoing a `create` (or a batch from `addFeatures()`, children in reverse order), undoing a `split` (two deletes), `setback`, `union`, or a `cut` that split the polygon apart (one delete per piece), and redoing a `delete` or a `split` (the original polygon is deleted before `split` fires again).

### Payload: `DeleteEvent`

```ts
interface DeleteEvent {
  origin: EventOrigin;
  feature: LibreDrawFeature;
}
```

| Property  | Type                                              | Description                                       |
| --------- | ------------------------------------------------- | ------------------------------------------------- |
| `origin`  | [`EventOrigin`](#event-origin)                    | Who caused the change: `'api'` or `'user'`        |
| `feature` | [`LibreDrawFeature`](/api/types#libredrawfeature) | The deleted Point, LineString, or Polygon feature |

### Example

```ts
draw.on('delete', (e) => {
  console.log('Feature deleted:', e.feature.id, e.feature.geometry.type);
});
```

---

## `split`

Emitted when a polygon or line is successfully split into two, in `split` mode, in `setback` mode with the [`split` operation](/api/libre-draw#setsetbackoperation-operation), or through [`split()`](/api/libre-draw#split-id-line) (`origin` tells `'user'` from `'api'`). When split along an edge (`{ edge, distance }` or `{ edge, area }`), `features` holds the part along the edge first. Undoing a split emits a [`delete`](#delete) for each half and a [`create`](#create) for the original; redoing it emits a `delete` for the original followed by `split` again.

### Payload: `SplitEvent`

```ts
interface SplitEvent {
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  features: [LibreDrawFeature, LibreDrawFeature];
}
```

| Property          | Type                                              | Description                                |
| ----------------- | ------------------------------------------------- | ------------------------------------------ |
| `origin`          | [`EventOrigin`](#event-origin)                    | Who caused the change: `'api'` or `'user'` |
| `originalFeature` | [`LibreDrawFeature`](/api/types#libredrawfeature) | The source polygon before split            |
| `features`        | <code>[LibreDrawFeature, LibreDrawFeature]</code> | The two resulting polygons                 |

### Example

```ts
draw.on('split', (e) => {
  console.log('Split source:', e.originalFeature.id);
  console.log(
    'Result polygons:',
    e.features.map((f) => f.id)
  );
});
```

---

## `splitfailed`

Emitted when a split fails for a geometric reason, in `split` mode, in `setback` mode with the [`split` operation](/api/libre-draw#setsetbackoperation-operation), or through [`split()`](/api/libre-draw#split-id-line). Argument errors of the API (`'not-found'`, `'not-splittable'`, `'not-polygon'`, `'invalid-edge'`, `'invalid-distance'`, `'invalid-area'`, `'invalid-amount'`) are only returned, not emitted. `'invalid-result'` means a part failed validation, which only happens by rounding (at the coordinate limits, or for a part thinner than the coordinate precision), that the edge to split from is too short, or that no line gives the requested area.

### Payload: `SplitFailedEvent`

```ts
type SplitFailReason =
  | 'same-points'
  | 'insufficient-vertices'
  | 'has-holes'
  | 'invalid-intersection-count'
  | 'self-intersecting-result'
  | 'invalid-result'
  | (string & {});

interface SplitFailedEvent {
  origin: EventOrigin;
  reason: SplitFailReason;
  featureId: string;
}
```

| Property    | Type                           | Description                                |
| ----------- | ------------------------------ | ------------------------------------------ |
| `origin`    | [`EventOrigin`](#event-origin) | Who caused the change: `'api'` or `'user'` |
| `reason`    | `SplitFailReason`              | Reason of split failure                    |
| `featureId` | `string`                       | Target feature ID                          |

### Example

```ts
draw.on('splitfailed', (e) => {
  console.warn('Split failed:', e.reason, e.featureId);
});
```

---

## `setback`

Emitted when a setback succeeds, in `setback` mode or through [`setback()`](/api/libre-draw#setback-id-edge-amount). Undoing it emits a [`delete`](#delete) for the result and a [`create`](#create) for the original; redoing it emits `setback` again.

### Payload: `SetbackEvent`

```ts
interface SetbackEvent {
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  feature: LibreDrawFeature;
  edgeIndex: number;
  distance: number;
  area?: number;
}
```

| Property          | Type                                              | Description                                                            |
| ----------------- | ------------------------------------------------- | ---------------------------------------------------------------------- |
| `origin`          | [`EventOrigin`](#event-origin)                    | Who caused the change: `'api'` or `'user'`                             |
| `originalFeature` | [`LibreDrawFeature`](/api/types#libredrawfeature) | The source polygon before setback                                      |
| `feature`         | [`LibreDrawFeature`](/api/types#libredrawfeature) | Result polygon after setback                                           |
| `edgeIndex`       | `number`                                          | Applied edge index                                                     |
| `distance`        | `number`                                          | Setback distance in meters; when an area was given, the one it came to |
| `area`            | `number \| undefined`                             | The area given, in square meters. Absent when a distance was given     |

### Example

```ts
draw.on('setback', (e) => {
  console.log('Setback applied:', e.originalFeature.id, '->', e.feature.id);
  console.log('Edge:', e.edgeIndex, 'Distance(m):', e.distance);
});
```

---

## `setbackfailed`

Emitted when a setback fails for a geometric reason, in `setback` mode or through [`setback()`](/api/libre-draw#setback-id-edge-amount). Argument errors of the API (`'not-found'`, `'not-polygon'`, `'invalid-edge'`, `'invalid-distance'`, `'invalid-area'`, `'invalid-amount'`) are only returned, not emitted.

### Payload: `SetbackFailedEvent`

```ts
type SetbackFailReason = 'has-holes' | 'invalid-result' | (string & {});

interface SetbackFailedEvent {
  origin: EventOrigin;
  reason: SetbackFailReason;
  featureId: string;
}
```

| Property    | Type                           | Description                                |
| ----------- | ------------------------------ | ------------------------------------------ |
| `origin`    | [`EventOrigin`](#event-origin) | Who caused the change: `'api'` or `'user'` |
| `reason`    | `SetbackFailReason`            | Reason of setback failure                  |
| `featureId` | `string`                       | Target feature ID                          |

| Reason             | Meaning                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'has-holes'`      | The polygon has a hole, or the edge is not on the outer ring                                                                                                                                                                                                                                                                                                                                                    |
| `'invalid-result'` | The offset line cannot be built, it does not divide the polygon in two (the distance reaches past the opposite side, the line, which reaches past each end of the edge by the edge's own length, does not cross both sides of the polygon, or no line cuts off the requested area), the remaining part failed validation, or it rounds back to the original outline (a distance below the coordinate precision) |

### Example

```ts
draw.on('setbackfailed', (e) => {
  console.warn('Setback failed:', e.reason, e.featureId);
});
```

---

## `union`

Emitted when two or more polygons are merged into one, in `union` mode or through [`union()`](/api/libre-draw#union-ids). The merge is one history step: undoing it emits a [`delete`](#delete) for the merged polygon and a [`create`](#create) for each source polygon, and redoing it emits `union` again.

### Payload: `UnionEvent`

```ts
interface UnionEvent {
  origin: EventOrigin;
  originalFeatures: LibreDrawFeature[];
  feature: LibreDrawFeature;
}
```

| Property           | Type                                                | Description                                                                |
| ------------------ | --------------------------------------------------- | -------------------------------------------------------------------------- |
| `origin`           | [`EventOrigin`](#event-origin)                      | Who caused the change: `'api'` or `'user'`                                 |
| `originalFeatures` | [`LibreDrawFeature`](/api/types#libredrawfeature)[] | The source polygons (two or more) in selection order                       |
| `feature`          | [`LibreDrawFeature`](/api/types#libredrawfeature)   | The merged polygon. It has a new id and the properties of the first source |

### Example

```ts
draw.on('union', (e) => {
  console.log(
    'Merged:',
    e.originalFeatures.map((f) => f.id),
    '->',
    e.feature.id
  );
});
```

---

## `unionfailed`

Emitted when a union fails for a geometric reason, in `union` mode or through [`union()`](/api/libre-draw#union-ids). Nothing is merged and the store is left untouched; in the mode the selection is kept so it can be adjusted and run again. Argument errors of the API (`'not-found'`, `'unsupported-count'`) are only returned, not emitted.

### Payload: `UnionFailedEvent`

```ts
type UnionFailReason = 'not-polygon' | 'has-holes' | 'disjoint' | 'invalid-result' | (string & {});

interface UnionFailedEvent {
  origin: EventOrigin;
  reason: UnionFailReason;
  featureIds: string[];
}
```

| Property     | Type                           | Description                                   |
| ------------ | ------------------------------ | --------------------------------------------- |
| `origin`     | [`EventOrigin`](#event-origin) | Who caused the change: `'api'` or `'user'`    |
| `reason`     | `UnionFailReason`              | Reason of union failure                       |
| `featureIds` | `string[]`                     | IDs of all target polygons in selection order |

| Reason             | Meaning                                                                |
| ------------------ | ---------------------------------------------------------------------- |
| `'disjoint'`       | The polygons do not all connect, so the result would be a MultiPolygon |
| `'has-holes'`      | A target has a hole, or the merged outline would enclose a hole        |
| `'not-polygon'`    | A target is not a Polygon                                              |
| `'invalid-result'` | The geometry engine could not produce a usable polygon                 |

### Example

```ts
draw.on('unionfailed', (e) => {
  console.warn('Union failed:', e.reason, e.featureIds);
});
```

---

## `cut`

Emitted when an area is cut out of a polygon, in `cut` mode or through [`cut()`](/api/libre-draw#cut-id-cutter). The cut is one history step. When one piece remains (a new hole or a notch) it keeps the polygon's id: undoing the cut emits an [`update`](#update) back to the original shape. When the polygon was cut apart, undoing emits a [`delete`](#delete) for each piece and a [`create`](#create) for the original. Redoing emits `cut` again.

### Payload: `CutEvent`

```ts
interface CutEvent {
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  features: LibreDrawFeature[];
}
```

| Property          | Type                                                | Description                                                                                                                      |
| ----------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `origin`          | [`EventOrigin`](#event-origin)                      | Who caused the change: `'api'` or `'user'`                                                                                       |
| `originalFeature` | [`LibreDrawFeature`](/api/types#libredrawfeature)   | The polygon before the cut                                                                                                       |
| `features`        | [`LibreDrawFeature`](/api/types#libredrawfeature)[] | The pieces that remain. One piece keeps the original's id; several pieces have fresh ids and a copy of the original's properties |

### Example

```ts
draw.on('cut', (e) => {
  const kept = e.features.length === 1 && e.features[0].id === e.originalFeature.id;
  console.log(
    kept ? 'Cut in place:' : 'Cut apart:',
    e.features.map((f) => f.id)
  );
});
```

---

## `cutfailed`

Emitted when a cut fails for a geometric reason, in `cut` mode or through [`cut()`](/api/libre-draw#cut-id-cutter). Nothing changes; in the mode the target stays selected and only the cutter is discarded. Argument errors of the API (`'not-found'`, `'not-polygon'`, `'invalid-cutter'`) are only returned, not emitted.

### Payload: `CutFailedEvent`

```ts
type CutFailReason = 'no-overlap' | 'empty-result' | 'invalid-result' | (string & {});

interface CutFailedEvent {
  origin: EventOrigin;
  reason: CutFailReason;
  featureId: string;
}
```

| Property    | Type                           | Description                                |
| ----------- | ------------------------------ | ------------------------------------------ |
| `origin`    | [`EventOrigin`](#event-origin) | Who caused the change: `'api'` or `'user'` |
| `reason`    | `CutFailReason`                | Reason of cut failure                      |
| `featureId` | `string`                       | ID of the target polygon                   |

| Reason             | Meaning                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `'no-overlap'`     | The cutter does not overlap the polygon (it misses it, only touches it, or lies inside a hole) |
| `'empty-result'`   | The cutter covers the whole polygon                                                            |
| `'invalid-result'` | The geometry engine failed, or a piece failed validation                                       |

### Example

```ts
draw.on('cutfailed', (e) => {
  console.warn('Cut failed:', e.reason, e.featureId);
});
```

---

## `reshape`

Emitted when part of a polygon's outer ring is replaced by a line, in `reshape` mode or through [`reshape()`](/api/libre-draw#reshape-id-line). The reshape is one history step and the polygon keeps its id.

Undo and redo of a reshape emit [`update`](#update) events rather than `reshape`, because the history stores a reshape as a plain feature replacement.

### Payload: `ReshapeEvent`

```ts
interface ReshapeEvent {
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  feature: LibreDrawFeature;
}
```

| Property          | Type                                              | Description                                |
| ----------------- | ------------------------------------------------- | ------------------------------------------ |
| `origin`          | [`EventOrigin`](#event-origin)                    | Who caused the change: `'api'` or `'user'` |
| `originalFeature` | [`LibreDrawFeature`](/api/types#libredrawfeature) | The polygon before the reshape             |
| `feature`         | [`LibreDrawFeature`](/api/types#libredrawfeature) | The polygon after the reshape (same id)    |

### Example

```ts
draw.on('reshape', (e) => {
  console.log('Reshaped:', e.feature.id);
});
```

---

## `reshapefailed`

Emitted when a reshape fails for a geometric reason, in `reshape` mode or through [`reshape()`](/api/libre-draw#reshape-id-line). Nothing changes; in the mode the target stays selected and only the line is discarded. Argument errors of the API (`'not-found'`, `'not-polygon'`, `'invalid-line'`) are only returned, not emitted.

### Payload: `ReshapeFailedEvent`

```ts
type ReshapeFailReason =
  | 'invalid-intersection-count'
  | 'self-intersecting-result'
  | 'ring-intersection'
  | 'hole-outside'
  | 'invalid-result'
  | (string & {});

interface ReshapeFailedEvent {
  origin: EventOrigin;
  reason: ReshapeFailReason;
  featureId: string;
}
```

| Property    | Type                           | Description                                |
| ----------- | ------------------------------ | ------------------------------------------ |
| `origin`    | [`EventOrigin`](#event-origin) | Who caused the change: `'api'` or `'user'` |
| `reason`    | `ReshapeFailReason`            | Reason of reshape failure                  |
| `featureId` | `string`                       | ID of the target polygon                   |

| Reason                         | Meaning                                                                |
| ------------------------------ | ---------------------------------------------------------------------- |
| `'invalid-intersection-count'` | The line does not cross the outer ring exactly twice                   |
| `'self-intersecting-result'`   | The new outer ring would cross itself (the line crosses itself)        |
| `'ring-intersection'`          | The new outer ring would cross a hole                                  |
| `'hole-outside'`               | A hole would end up outside the new outer ring                         |
| `'invalid-result'`             | The new outer ring would have no area, or the result failed validation |

### Example

```ts
draw.on('reshapefailed', (e) => {
  console.warn('Reshape failed:', e.reason, e.featureId);
});
```

---

## `rotate`

Emitted when a rotation is committed in `rotate` mode, either by releasing a drag or by executing the angle input, or through [`rotate()`](/api/libre-draw#rotate-id-angledeg) (`origin` tells which). Each commit is one history step.

Undo and redo of a rotation emit [`update`](#update) events rather than `rotate`, because the history stores a rotation as a plain feature replacement.

### Payload: `RotateEvent`

```ts
interface RotateEvent {
  origin: EventOrigin;
  originalFeature: LibreDrawFeature;
  feature: LibreDrawFeature;
  angle: number;
}
```

| Property          | Type                                              | Description                                                   |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------- |
| `origin`          | [`EventOrigin`](#event-origin)                    | Who caused the change: `'api'` or `'user'`                    |
| `originalFeature` | [`LibreDrawFeature`](/api/types#libredrawfeature) | The feature before this rotation                              |
| `feature`         | [`LibreDrawFeature`](/api/types#libredrawfeature) | The feature after this rotation                               |
| `angle`           | `number`                                          | Angle applied by this step in degrees, positive for clockwise |

### Example

```ts
draw.on('rotate', (e) => {
  console.log(`${e.originalFeature.id} rotated by ${e.angle}°`);
});
```

---

## `selectionchange`

Emitted when the set of selected features changes.

### Payload: `SelectionChangeEvent`

```ts
interface SelectionChangeEvent {
  origin: EventOrigin;
  selectedIds: string[];
}
```

| Property      | Type                           | Description                                                                                                     |
| ------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `origin`      | [`EventOrigin`](#event-origin) | Who caused the change: `'api'` or `'user'`                                                                      |
| `selectedIds` | `string[]`                     | Array of currently selected feature IDs, in the order they were selected. Empty array when nothing is selected. |

Fired once per change, in every mode (the selection is shared). A change that leaves the set as it was fires nothing. In select mode the array can hold several IDs (Shift / Ctrl / Cmd + click, or `selectFeatures()`); in union mode it holds the polygons picked for the merge; in rotate, split, setback, cut and reshape mode it holds at most one.

### Example

```ts
draw.on('selectionchange', (e) => {
  if (e.selectedIds.length > 0) {
    console.log('Selected:', e.selectedIds);
    // Enable delete button in your UI
    deleteButton.disabled = false;
  } else {
    console.log('Selection cleared');
    deleteButton.disabled = true;
  }
});
```

---

## `modechange`

Emitted when the active mode changes.

### Payload: `ModeChangeEvent`

```ts
interface ModeChangeEvent {
  origin: EventOrigin;
  mode: ModeName;
  previousMode: ModeName;
}
```

| Property       | Type                              | Description                                                                                                                                                                                                        |
| -------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `origin`       | [`EventOrigin`](#event-origin)    | Who caused the change: `'api'` or `'user'`                                                                                                                                                                         |
| `mode`         | [`ModeName`](/api/types#modename) | The new active mode (`'idle'`, `'draw-point'`, `'draw-line'`, `'draw-polygon'`, `'draw-rectangle'`, `'draw-angled-rectangle'`, `'select'`, `'split'`, `'setback'`, `'union'`, `'rotate'`, `'cut'`, or `'reshape'`) |
| `previousMode` | [`ModeName`](/api/types#modename) | The previous mode                                                                                                                                                                                                  |

### Example

```ts
draw.on('modechange', (e) => {
  console.log(`${e.previousMode} → ${e.mode}`);

  // Update your UI based on mode
  drawButton.classList.toggle('active', e.mode === 'draw-polygon');
  selectButton.classList.toggle('active', e.mode === 'select');
  splitButton.classList.toggle('active', e.mode === 'split');
  setbackButton.classList.toggle('active', e.mode === 'setback');
});
```

---

## `draftchange`

Emitted whenever the in-progress draft of a drawing mode (`'draw-polygon'`, `'draw-line'`, `'draw-rectangle'`, or `'draw-angled-rectangle'`) changes, and the cutter in `'cut'` mode or the line in `'reshape'` mode once a target is selected (they are drafted like a polygon and a line).

Fires when:

1. A vertex is added by a click or tap (pointer down and up without dragging)
2. A vertex is removed — via a long press, the center reticle's **Undo point** button, or [`undoLastVertex()`](/api/libre-draw#undolastvertex)
3. The draft is finalized — via a click or tap on the first (polygon only) or last draft vertex, the center reticle's **Finish** button, or [`finishDrawing()`](/api/libre-draw#finishdrawing) — with `vertexCount: 0`
4. The draft is discarded — via Escape or [`cancelDrawing()`](/api/libre-draw#canceldrawing) — with `vertexCount: 0`
5. The active mode transitions away from a drawing mode (deactivation), with `vertexCount: 0`

In `'draw-rectangle'` mode the draft holds at most the first corner: `vertexCount` is `1` after the first click and returns to `0` when the second corner creates the polygon or the corner is discarded.

In `'draw-angled-rectangle'` mode the draft holds the base edge: `vertexCount` is `1` and then `2` as its two points are placed, drops by one on a long press, and returns to `0` when the third click creates the polygon or the draft is discarded.

### Payload: `DraftChangeEvent`

```ts
interface DraftChangeEvent {
  origin: EventOrigin;
  vertexCount: number;
}
```

| Property      | Type                           | Description                                                                                      |
| ------------- | ------------------------------ | ------------------------------------------------------------------------------------------------ |
| `origin`      | [`EventOrigin`](#event-origin) | Who caused the change: `'api'` or `'user'`                                                       |
| `vertexCount` | `number`                       | The number of vertices in the current draft (`0` after finalization, cancellation, or mode exit) |

### Example

```ts
draw.on('draftchange', (e) => {
  // Enable a finish button once the polygon has enough vertices
  finishBtn.disabled = e.vertexCount < 3;
  vertexCountLabel.textContent = `Vertices: ${e.vertexCount}`;
});
```

---

## `historychange`

Emitted whenever the undo / redo stacks change. The payload carries what [`canUndo()`](/api/libre-draw#canundo) and [`canRedo()`](/api/libre-draw#canredo) return after the change, so a custom UI can set its undo and redo buttons from the event alone; the built-in toolbar's buttons are updated at the same point.

Fires when:

1. An action is recorded: a drawing is finished, an edit is committed on the map, or [`addFeatures()`](/api/libre-draw#addfeatures-features), [`deleteFeature()`](/api/libre-draw#deletefeature-id), or one of the editing methods (`updateFeature`, `rotate`, `split`, `setback`, `union`, `cut`, `reshape`) succeeds. The redo stack is cleared at the same time
2. [`undo()`](/api/libre-draw#undo) or [`redo()`](/api/libre-draw#redo) moves an action across the stacks (the button, the shortcut, or the method)
3. [`setFeatures()`](/api/libre-draw#setfeatures-geojson) resets the history

It does not fire when nothing changed: `undo()` with nothing to undo, an `addFeatures()` call whose entries were all rejected, or a failed operation.

### Payload: `HistoryChangeEvent`

```ts
interface HistoryChangeEvent {
  origin: EventOrigin;
  canUndo: boolean;
  canRedo: boolean;
}
```

| Property  | Type                           | Description                                |
| --------- | ------------------------------ | ------------------------------------------ |
| `origin`  | [`EventOrigin`](#event-origin) | Who caused the change: `'api'` or `'user'` |
| `canUndo` | `boolean`                      | Whether there is an action to undo         |
| `canRedo` | `boolean`                      | Whether there is an undone action to redo  |

### Example

```ts
draw.on('historychange', (e) => {
  undoBtn.disabled = !e.canUndo;
  redoBtn.disabled = !e.canRedo;
});
```

---

## `editrejected`

Emitted when an edit is refused because the result would not be a valid shape. Nothing changes: the draft keeps its vertices, the dragged vertex stays where it last was valid (or returns to where the drag started when rounding refuses the drop), and the feature keeps its shape. Use it to tell the user why a click or a drag had no effect.

| `action`          | When                                                                                                                                                                                                                                                                                                                           | `reason`                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `'add-vertex'`    | A vertex added in `draw-polygon` mode, or to the cutter in `cut` mode, would make an edge cross another                                                                                                                                                                                                                        | `'self-intersection'`                                                                               |
| `'close'`         | Finishing the polygon or the cutter (a click on the first or last vertex, or `finishDrawing()`) would close it across an edge, or a polygon or rectangle would become invalid when rounded to [`coordinatePrecision`](/guide/getting-started#coordinate-precision)                                                             | `'self-intersection'`, and when rounding refuses it, the ring reasons below or `'invalid-result'`   |
| `'finish'`        | A line drawn in `draw-line` mode would become invalid when rounded to [`coordinatePrecision`](/guide/getting-started#coordinate-precision), such as two vertices merging                                                                                                                                                       | `'invalid-result'`                                                                                  |
| `'move-vertex'`   | A vertex dragged in `select` mode would leave the polygon invalid during the drag, or would leave the polygon or line invalid once rounded at the drop. Reported once per drag. With [topological editing](/guide/modes#topological-editing), `featureId` is the polygon that would break, which may be one sharing the vertex | `'self-intersection'`, `'ring-intersection'`, `'hole-outside'`, `'hole-nested'`, `'invalid-result'` |
| `'delete-vertex'` | Deleting a vertex in `select` mode would leave the polygon invalid. With [topological editing](/guide/modes#topological-editing), also when a polygon sharing the vertex would break or keep fewer than 3 vertices in a ring (`'invalid-result'`); `featureId` is that polygon                                                 | `'self-intersection'`, `'ring-intersection'`, `'hole-outside'`, `'hole-nested'`, `'invalid-result'` |
| `'rotate'`        | A rotation in `rotate` mode or through [`rotate()`](/api/libre-draw#rotate-id-angledeg) would leave the coordinate range, or bend a ring across another (near the antimeridian or the poles)                                                                                                                                   | `'out-of-range'`, the ring reasons above, `'invalid-result'`                                        |

| Reason                | Meaning                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `'self-intersection'` | A ring would cross itself                                                                                          |
| `'ring-intersection'` | Two rings of the polygon would cross                                                                               |
| `'hole-outside'`      | A hole would lie outside the outer ring                                                                            |
| `'hole-nested'`       | A hole would lie inside another hole                                                                               |
| `'out-of-range'`      | The shape would leave the coordinate range                                                                         |
| `'invalid-result'`    | The shape failed validation for another reason, such as rounding flattening it or merging two consecutive vertices |

Like the [failure reasons](#failure-reasons), `action` and `reason` also accept any other string: handle values you do not know. Vertex counts are not reported: deleting a vertex below the minimum, or finishing a polygon with fewer than three vertices, is simply ignored.

### Payload: `EditRejectedEvent`

```ts
type EditRejectedAction =
  'add-vertex' | 'close' | 'finish' | 'move-vertex' | 'delete-vertex' | 'rotate' | (string & {});

type EditRejectedReason =
  | 'self-intersection'
  | 'ring-intersection'
  | 'hole-outside'
  | 'hole-nested'
  | 'out-of-range'
  | 'invalid-result'
  | (string & {});

interface EditRejectedEvent {
  origin: EventOrigin;
  action: EditRejectedAction;
  reason: EditRejectedReason;
  featureId?: string;
}
```

| Property    | Type                           | Description                                                                                                                |
| ----------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `origin`    | [`EventOrigin`](#event-origin) | Who caused the change: `'api'` or `'user'`                                                                                 |
| `action`    | `EditRejectedAction`           | The edit that was refused                                                                                                  |
| `reason`    | `EditRejectedReason`           | Why it was refused                                                                                                         |
| `featureId` | `string \| undefined`          | The edited feature (with topological editing, the polygon that would break); absent while drawing, before a feature exists |

### Example

```ts
draw.on('editrejected', (e) => {
  if (e.reason === 'self-intersection') showHint('Edges cannot cross');
});
```

---

## Removing Listeners

Use [`off`](/api/libre-draw#off-type-listener) with the same function reference to remove a listener:

```ts
const onCreateHandler = (e: CreateEvent) => {
  console.log(e.feature);
};

// Subscribe
draw.on('create', onCreateHandler);

// Unsubscribe
draw.off('create', onCreateHandler);
```

::: warning
Arrow functions defined inline cannot be removed. Always store a reference:

```ts
// This CANNOT be removed later
draw.on('create', (e) => console.log(e));

// This CAN be removed later
const handler = (e: CreateEvent) => console.log(e);
draw.on('create', handler);
draw.off('create', handler);
```

:::
