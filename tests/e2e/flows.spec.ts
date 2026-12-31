import { test, expect } from '@playwright/test';
import type { LibreDraw, LibreDrawFeature, Position } from '../../src';
import { groundDistance } from '../helpers/ground';
import {
  type E2EWindow,
  Pointer,
  addPolygonFromScreen,
  featureCount,
  getEvents,
  lastDraftVertexCount,
  openMap,
  recordEvents,
  setMode,
} from './helpers';

declare global {
  interface Window {
    __frameTimes?: number[];
  }
}

// Screen positions are chosen to fit the narrowest project (Pixel 7: 412 px wide).

test.beforeEach(async ({ page }) => {
  await openMap(page);
});

test('draw-polygon: tapping the first vertex finishes the polygon', async ({ page, hasTouch }) => {
  const pointer = new Pointer(page, hasTouch);
  await recordEvents(page, ['create', 'draftchange']);
  await setMode(page, 'draw-polygon');

  // Each tap is confirmed through the draft before the next one: the count
  // must step 1 → 2 → 3.
  await pointer.tap(100, 100);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(1);
  await pointer.tap(220, 100);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(2);
  await pointer.tap(160, 220);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(3);

  await pointer.tap(100, 100);

  await expect.poll(() => featureCount(page)).toBe(1);
  expect(await getEvents(page, 'create')).toHaveLength(1);
  expect(await lastDraftVertexCount(page)).toBe(0);

  // The `?e2e` page also carries the frame-time probe (no threshold, just presence).
  expect(await page.evaluate(() => Array.isArray(window.__frameTimes))).toBe(true);
});

test('draw-polygon: the draft is filled while it is drawn, unless the fill layer is left out', async ({
  page,
  hasTouch,
}) => {
  const pointer = new Pointer(page, hasTouch);
  await recordEvents(page, ['draftchange']);
  await setMode(page, 'draw-polygon');

  await pointer.tap(100, 100);
  await pointer.tap(220, 100);
  await pointer.tap(160, 220);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(3);

  const filledAt = (p: [number, number]) =>
    page.evaluate(
      (p) =>
        (window as unknown as E2EWindow).map.queryRenderedFeatures(p, {
          layers: ['libre-draw-preview-fill'],
        }).length,
      p
    );
  // Inside the triangle, and outside it.
  await expect.poll(() => filledAt([160, 140])).toBeGreaterThan(0);
  expect(await filledAt([40, 260])).toBe(0);

  await page.evaluate(() => {
    const w = window as unknown as E2EWindow;
    w.draw.setLayers(w.DEFAULT_LAYERS.filter((layer) => layer.id !== 'libre-draw-preview-fill'));
  });
  await expect.poll(() => filledAt([160, 140])).toBe(0);
  expect(await featureCount(page)).toBe(0);
});

test('draw-polygon: a long press removes the last vertex', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'long press is a touch gesture');
  const pointer = new Pointer(page, hasTouch);
  await recordEvents(page, ['draftchange', 'create']);
  await setMode(page, 'draw-polygon');

  await pointer.tap(100, 100);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(1);
  await pointer.tap(220, 100);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(2);

  await pointer.longPress(160, 220);

  await expect.poll(() => lastDraftVertexCount(page)).toBe(1);
  expect(await getEvents(page, 'create')).toHaveLength(0);
  expect(await featureCount(page)).toBe(0);
});

test('draw-angled-rectangle: three taps create a tilted rectangle', async ({ page, hasTouch }) => {
  const pointer = new Pointer(page, hasTouch);
  await recordEvents(page, ['create', 'draftchange']);
  await setMode(page, 'draw-angled-rectangle');

  // A diagonal base edge, then a width point off to one side; the count must
  // step 1 → 2.
  await pointer.tap(100, 250);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(1);
  await pointer.tap(250, 150);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(2);
  await pointer.tap(250, 300);

  await expect.poll(() => featureCount(page)).toBe(1);
  expect(await lastDraftVertexCount(page)).toBe(0);
  const [create] = await getEvents<{
    feature: { geometry: { type: string; coordinates: number[][][] } };
  }>(page, 'create');
  expect(create.feature.geometry.type).toBe('Polygon');
  expect(create.feature.geometry.coordinates[0]).toHaveLength(5);

  // The base edge is tilted, so the rectangle is not aligned to lng / lat.
  const ring = create.feature.geometry.coordinates[0];
  const lngs = new Set(ring.slice(0, 4).map((p) => p[0].toFixed(9)));
  expect(lngs.size).toBe(4);
});

test('rotate: dragging on the selected rectangle rotates it', async ({ page, hasTouch }) => {
  const pointer = new Pointer(page, hasTouch);
  await addPolygonFromScreen(page, [
    [200, 200],
    [400, 200],
    [400, 300],
    [200, 300],
  ]);
  await recordEvents(page, ['rotate', 'selectionchange']);
  await setMode(page, 'rotate');

  // First tap selects; the drag then has to start on the selected shape.
  await pointer.tap(300, 250);
  await expect
    .poll(async () => {
      const events = await getEvents<{ selectedIds: string[] }>(page, 'selectionchange');
      return events.at(-1)?.selectedIds.length ?? 0;
    })
    .toBe(1);

  // From the right edge upward: a quarter turn around the centre (300, 250).
  await pointer.drag([380, 250], [380, 150]);

  await expect.poll(async () => (await getEvents(page, 'rotate')).length).toBe(1);
  const [rotate] = await getEvents<{ angle: number }>(page, 'rotate');
  expect(rotate.angle).not.toBe(0);
  expect(await featureCount(page)).toBe(1);
});

test('select: an API update in the middle of a drag cancels it, and the rest of the drag changes nothing', async ({
  page,
  hasTouch,
}) => {
  const pointer = new Pointer(page, hasTouch);
  await addPolygonFromScreen(page, [
    [200, 200],
    [300, 200],
    [300, 300],
    [200, 300],
  ]);
  await setMode(page, 'select');
  const id = await page.evaluate(() => {
    const draw = (window as unknown as E2EWindow).draw;
    const [feature] = draw.getFeatures();
    draw.selectFeature(feature.id);
    return feature.id;
  });
  const ring = () =>
    page.evaluate((featureId) => {
      const draw = (window as unknown as E2EWindow).draw;
      const feature = draw.getFeatureById(featureId)!;
      return (feature.geometry as { coordinates: number[][][] }).coordinates[0];
    }, id);
  const start = await ring();
  await recordEvents(page, ['update']);

  let preview: number[][] = [];
  await pointer.drag([250, 250], [330, 330], 10, async () => {
    preview = await ring();
    await page.evaluate((featureId) => {
      const draw = (window as unknown as E2EWindow).draw;
      draw.updateFeature(featureId, { properties: { crop: 'wheat' } });
    }, id);
  });

  // The drag had moved the polygon before the call.
  expect(preview).not.toEqual(start);
  // Only the API update was recorded, against the shape at drag start, and
  // the rest of the drag and the release left the polygon where it started.
  const updates = await getEvents<{
    origin: string;
    oldFeature: { geometry: { coordinates: number[][][] } };
  }>(page, 'update');
  expect(updates).toHaveLength(1);
  expect(updates[0].origin).toBe('api');
  expect(updates[0].oldFeature.geometry.coordinates[0]).toEqual(start);
  expect(await ring()).toEqual(start);
});

test('union: tapping polygons adds them to the selection and the execute button merges them', async ({
  page,
  hasTouch,
}) => {
  const pointer = new Pointer(page, hasTouch);
  await addPolygonFromScreen(page, [
    [100, 100],
    [250, 100],
    [250, 250],
    [100, 250],
  ]);
  await addPolygonFromScreen(page, [
    [200, 200],
    [350, 200],
    [350, 350],
    [200, 350],
  ]);
  expect(await featureCount(page)).toBe(2);
  await recordEvents(page, ['union', 'unionfailed', 'selectionchange']);
  await setMode(page, 'union');

  const lastSelectionSize = async () => {
    const events = await getEvents<{ selectedIds: string[] }>(page, 'selectionchange');
    return events.at(-1)?.selectedIds.length ?? 0;
  };
  const execute = page.getByRole('button', { name: 'Merge selected polygons' });

  // Taps toggle without a modifier key; nothing merges until the button.
  await pointer.tap(150, 150);
  await expect.poll(lastSelectionSize).toBe(1);
  await expect(execute).toBeHidden();
  await pointer.tap(300, 300);
  await expect.poll(lastSelectionSize).toBe(2);
  expect(await getEvents(page, 'union')).toHaveLength(0);

  // On touch the button is the only trigger, so it keeps the 44px target size.
  const box = await execute.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  if (hasTouch) {
    await execute.tap();
  } else {
    await execute.click();
  }

  await expect.poll(async () => (await getEvents(page, 'union')).length).toBe(1);
  expect(await getEvents(page, 'unionfailed')).toHaveLength(0);
  expect(await featureCount(page)).toBe(1);
  await expect(execute).toBeHidden();
});

test('union: Enter merges the selected polygons', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Enter needs a keyboard');
  await addPolygonFromScreen(page, [
    [100, 100],
    [250, 100],
    [250, 250],
    [100, 250],
  ]);
  await addPolygonFromScreen(page, [
    [200, 200],
    [350, 200],
    [350, 350],
    [200, 350],
  ]);
  await recordEvents(page, ['union']);
  await setMode(page, 'union');

  await page.mouse.click(150, 150);
  await page.mouse.click(300, 300);
  // The click focused the map canvas, so the key reaches LibreDraw.
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await getEvents(page, 'union')).length).toBe(1);
  expect(await featureCount(page)).toBe(1);
});

test('select: Shift + click selects two polygons and Delete removes both in one step', async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, 'adding to the selection needs a keyboard modifier');
  await addPolygonFromScreen(page, [
    [60, 100],
    [180, 100],
    [180, 220],
    [60, 220],
  ]);
  await addPolygonFromScreen(page, [
    [240, 100],
    [360, 100],
    [360, 220],
    [240, 220],
  ]);
  await recordEvents(page, ['selectionchange', 'delete']);
  await setMode(page, 'select');

  await page.mouse.click(120, 160);
  await page.keyboard.down('Shift');
  await page.mouse.click(300, 160);
  await page.keyboard.up('Shift');
  await expect
    .poll(async () => {
      const events = await getEvents<{ selectedIds: string[] }>(page, 'selectionchange');
      return events.at(-1)?.selectedIds.length ?? 0;
    })
    .toBe(2);

  // The click focused the map canvas, so the key reaches LibreDraw.
  await page.keyboard.press('Delete');

  await expect.poll(async () => (await getEvents(page, 'delete')).length).toBe(2);
  expect(await featureCount(page)).toBe(0);
  await page.evaluate(() => (window as unknown as { draw: { undo(): boolean } }).draw.undo());
  expect(await featureCount(page)).toBe(2);
});

test('select: a long press adds a polygon to the selection and the delete button removes both', async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, 'long press is a touch gesture');
  const pointer = new Pointer(page, hasTouch);
  await addPolygonFromScreen(page, [
    [60, 100],
    [180, 100],
    [180, 220],
    [60, 220],
  ]);
  await addPolygonFromScreen(page, [
    [240, 100],
    [360, 100],
    [360, 220],
    [240, 220],
  ]);
  await recordEvents(page, ['selectionchange', 'delete']);
  await setMode(page, 'select');
  const lastSelection = async () => {
    const events = await getEvents<{ selectedIds: string[] }>(page, 'selectionchange');
    return events.at(-1)?.selectedIds.length ?? 0;
  };

  await pointer.tap(120, 160);
  await expect.poll(lastSelection).toBe(1);
  await pointer.longPress(300, 160);
  await expect.poll(lastSelection).toBe(2);

  await page.locator('[data-libre-draw-button="delete"]').tap();

  await expect.poll(async () => (await getEvents(page, 'delete')).length).toBe(2);
  expect(await featureCount(page)).toBe(0);
  await page.evaluate(() => (window as unknown as { draw: { undo(): boolean } }).draw.undo());
  expect(await featureCount(page)).toBe(2);
});

test('select: Shift + click that lands a few pixels off does not zoom the map', async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, 'adding to the selection needs a keyboard modifier');
  await addPolygonFromScreen(page, [
    [60, 100],
    [180, 100],
    [180, 220],
    [60, 220],
  ]);
  await addPolygonFromScreen(page, [
    [240, 100],
    [360, 100],
    [360, 220],
    [240, 220],
  ]);
  await recordEvents(page, ['selectionchange']);
  await setMode(page, 'select');
  const zoomBefore = await page.evaluate(() =>
    (window as unknown as { map: { getZoom(): number } }).map.getZoom()
  );

  await page.mouse.click(120, 160);
  // A shaky Shift + click: the button is released 2px away from the press.
  await page.keyboard.down('Shift');
  await page.mouse.move(300, 160);
  await page.mouse.down();
  await page.mouse.move(302, 161);
  await page.mouse.up();
  await page.keyboard.up('Shift');

  await expect
    .poll(async () => {
      const events = await getEvents<{ selectedIds: string[] }>(page, 'selectionchange');
      return events.at(-1)?.selectedIds.length ?? 0;
    })
    .toBe(2);
  // Give a box zoom animation time to start if it were going to.
  await page.waitForTimeout(300);
  const zoomAfter = await page.evaluate(() =>
    (window as unknown as { map: { getZoom(): number } }).map.getZoom()
  );
  expect(zoomAfter).toBe(zoomBefore);
});
test('union: Shift + click that lands a few pixels off does not zoom the map', async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, 'Shift is a keyboard modifier');
  await addPolygonFromScreen(page, [
    [60, 100],
    [180, 100],
    [180, 220],
    [60, 220],
  ]);
  await addPolygonFromScreen(page, [
    [240, 100],
    [360, 100],
    [360, 220],
    [240, 220],
  ]);
  await recordEvents(page, ['selectionchange']);
  await setMode(page, 'union');
  const zoomBefore = await page.evaluate(() =>
    (window as unknown as { map: { getZoom(): number } }).map.getZoom()
  );

  await page.mouse.click(120, 160);
  // Shift means nothing in union mode, but users hold it out of habit from
  // select mode. A shaky Shift + click: released 2px away from the press.
  await page.keyboard.down('Shift');
  await page.mouse.move(300, 160);
  await page.mouse.down();
  await page.mouse.move(302, 161);
  await page.mouse.up();
  await page.keyboard.up('Shift');

  await expect
    .poll(async () => {
      const events = await getEvents<{ selectedIds: string[] }>(page, 'selectionchange');
      return events.at(-1)?.selectedIds.length ?? 0;
    })
    .toBe(2);
  // Give a box zoom animation time to start if it were going to.
  await page.waitForTimeout(300);
  const zoomAfter = await page.evaluate(() =>
    (window as unknown as { map: { getZoom(): number } }).map.getZoom()
  );
  expect(zoomAfter).toBe(zoomBefore);
});

test('reticle: panning the map and pressing "Add point" draws a polygon', async ({
  page,
  hasTouch,
}) => {
  const pointer = new Pointer(page, hasTouch);
  await recordEvents(page, ['create', 'draftchange']);
  await page.evaluate(() => {
    const w = window as unknown as { draw: { setInputMethod(m: string): void } };
    w.draw.setInputMethod('reticle');
  });
  await setMode(page, 'draw-polygon');

  const reticle = page.locator('.libre-draw-reticle');
  const addPoint = page.getByRole('button', { name: 'Add point' });
  await expect(reticle).toBeVisible();
  await expect(addPoint).toBeVisible();
  const box = await addPoint.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  type MapLike = {
    getCenter(): { lng: number; lat: number };
    isMoving(): boolean;
    jumpTo(o: { center: { lng: number; lat: number } }): void;
  };
  const mapIsMoving = () =>
    page.evaluate(() => (window as unknown as { map: MapLike }).map.isMoving());
  const press = async () => {
    // Wait for the pan (and its inertia) to settle so the point lands where the map stopped.
    await expect.poll(mapIsMoving).toBe(false);
    if (hasTouch) await addPoint.tap();
    else await addPoint.click();
  };

  // A tap on the map places nothing while the reticle is in use.
  await pointer.tap(100, 150);
  await page.waitForTimeout(100);
  expect(
    await page.evaluate(() =>
      (window as unknown as { draw: { getDraftVertexCount(): number } }).draw.getDraftVertexCount()
    )
  ).toBe(0);

  const start = await page.evaluate(() => (window as unknown as { map: MapLike }).map.getCenter());
  await press();
  await expect.poll(() => lastDraftVertexCount(page)).toBe(1);

  // Pressing again without moving would land on the only vertex and add
  // nothing, so each step up proves the drag panned the map.
  await pointer.drag([300, 300], [180, 300]);
  await press();
  await expect.poll(() => lastDraftVertexCount(page)).toBe(2);
  await pointer.drag([200, 380], [260, 260]);
  await press();
  await expect.poll(() => lastDraftVertexCount(page)).toBe(3);

  // Aim back at the first vertex exactly and close the ring there.
  await page.evaluate((center) => {
    (window as unknown as { map: MapLike }).map.jumpTo({ center });
  }, start);
  await press();

  await expect.poll(() => featureCount(page)).toBe(1);
  expect(await getEvents(page, 'create')).toHaveLength(1);
  expect(await lastDraftVertexCount(page)).toBe(0);
});

test('reticle: undo the last point, then finish with the button', async ({ page, hasTouch }) => {
  const pointer = new Pointer(page, hasTouch);
  await recordEvents(page, ['create', 'draftchange']);
  const press = async (name: string) => {
    const button = page.getByRole('button', { name });
    if (hasTouch) await button.tap();
    else await button.click();
  };
  const mapIsMoving = () =>
    page.evaluate(() => (window as unknown as { map: { isMoving(): boolean } }).map.isMoving());
  const addPoint = async () => {
    await expect.poll(mapIsMoving).toBe(false);
    await press('Add point');
  };

  // Switch with the toolbar toggle, the way a user in the field would.
  await press('Place points with the center reticle');
  await expect(
    page.getByRole('button', { name: 'Place points with the center reticle' })
  ).toHaveAttribute('aria-pressed', 'true');
  await setMode(page, 'draw-polygon');

  const undo = page.getByRole('button', { name: 'Undo point' });
  const finish = page.getByRole('button', { name: 'Finish' });
  await expect(undo).toBeDisabled();
  await expect(finish).toBeDisabled();

  await addPoint();
  await expect.poll(() => lastDraftVertexCount(page)).toBe(1);
  await pointer.drag([300, 300], [180, 300]);
  await addPoint();
  await expect.poll(() => lastDraftVertexCount(page)).toBe(2);
  await pointer.drag([200, 380], [260, 260]);
  await addPoint();
  await expect.poll(() => lastDraftVertexCount(page)).toBe(3);
  await pointer.drag([200, 300], [300, 300]);
  await addPoint();
  await expect.poll(() => lastDraftVertexCount(page)).toBe(4);

  await press('Undo point');
  await expect.poll(() => lastDraftVertexCount(page)).toBe(3);
  await expect(finish).toBeEnabled();
  await press('Finish');

  await expect.poll(() => featureCount(page)).toBe(1);
  const [create] = await getEvents<{
    feature: { geometry: { type: string; coordinates: number[][][] } };
  }>(page, 'create');
  expect(create.feature.geometry.type).toBe('Polygon');
  // Three vertices plus the closing position: the undone point is gone.
  expect(create.feature.geometry.coordinates[0]).toHaveLength(4);
  await expect(undo).toBeDisabled();
  await expect(finish).toBeDisabled();
});

test('cut: tapping a polygon and drawing a cutter inside it makes a hole', async ({
  page,
  hasTouch,
}) => {
  const pointer = new Pointer(page, hasTouch);
  await addPolygonFromScreen(page, [
    [80, 80],
    [330, 80],
    [330, 330],
    [80, 330],
  ]);
  await recordEvents(page, ['cut', 'cutfailed', 'draftchange', 'selectionchange']);
  await setMode(page, 'cut');

  // The first tap picks the target; it places no cutter vertex.
  await pointer.tap(100, 100);
  await expect
    .poll(async () => (await getEvents<{ selectedIds: string[] }>(page, 'selectionchange')).at(-1))
    .toMatchObject({ selectedIds: [expect.any(String)] });

  await pointer.tap(150, 150);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(1);
  await pointer.tap(250, 150);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(2);
  await pointer.tap(250, 250);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(3);
  await pointer.tap(150, 250);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(4);

  // Landing on the first vertex closes the cutter and cuts.
  await pointer.tap(150, 150);

  await expect.poll(async () => (await getEvents(page, 'cut')).length).toBe(1);
  expect(await getEvents(page, 'cutfailed')).toHaveLength(0);
  expect(await featureCount(page)).toBe(1);
  const ringCount = await page.evaluate(() => {
    const feature = (
      window as unknown as { draw: { getFeatures(): { geometry: { coordinates: unknown[] } }[] } }
    ).draw.getFeatures()[0];
    return feature.geometry.coordinates.length;
  });
  expect(ringCount).toBe(2);
});

test('reshape: tapping a polygon and drawing a line into it cuts a notch in its boundary', async ({
  page,
  hasTouch,
}) => {
  const pointer = new Pointer(page, hasTouch);
  await addPolygonFromScreen(page, [
    [80, 80],
    [330, 80],
    [330, 330],
    [80, 330],
  ]);
  await recordEvents(page, ['reshape', 'reshapefailed', 'draftchange', 'selectionchange']);
  await setMode(page, 'reshape');

  // The first tap picks the target; it places no line vertex.
  await pointer.tap(100, 200);
  await expect
    .poll(async () => (await getEvents<{ selectedIds: string[] }>(page, 'selectionchange')).at(-1))
    .toMatchObject({ selectedIds: [expect.any(String)] });

  // Down through the top edge, across, and back out through it.
  await pointer.tap(150, 40);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(1);
  await pointer.tap(150, 150);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(2);
  await pointer.tap(250, 150);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(3);
  await pointer.tap(250, 40);
  await expect.poll(() => lastDraftVertexCount(page)).toBe(4);

  // Landing on the last vertex finishes the line and reshapes.
  await pointer.tap(250, 40);

  await expect.poll(async () => (await getEvents(page, 'reshape')).length).toBe(1);
  expect(await getEvents(page, 'reshapefailed')).toHaveLength(0);
  expect(await featureCount(page)).toBe(1);
  // The 4 corners, the 2 crossings, and the 2 line vertices inside, closed.
  const outerLength = await page.evaluate(() => {
    const feature = (
      window as unknown as { draw: { getFeatures(): { geometry: { coordinates: unknown[][] } }[] } }
    ).draw.getFeatures()[0];
    return feature.geometry.coordinates[0].length;
  });
  expect(outerLength).toBe(9);
});

test('setback: picking a slanted edge and pressing the button moves it by the distance on the ground', async ({
  page,
  hasTouch,
}) => {
  const pointer = new Pointer(page, hasTouch);
  await recordEvents(page, ['setback']);
  await addPolygonFromScreen(page, [
    [120, 260],
    [240, 180],
    [304, 276],
    [184, 356],
  ]);
  await setMode(page, 'setback');
  await page.getByLabel('Setback distance in meters').fill('500');

  await pointer.tap(212, 268);
  // The middle of the edge from (120, 260) to (240, 180).
  await pointer.tap(180, 220);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as E2EWindow).draw.getSetbackEdge()))
    .toBeDefined();
  await page.getByRole('button', { name: 'Execute setback' }).click();

  await expect.poll(async () => (await getEvents(page, 'setback')).length).toBe(1);
  const [event] = await getEvents<{
    originalFeature: LibreDrawFeature;
    feature: LibreDrawFeature;
    edgeIndex: number;
  }>(page, 'setback');
  const ring = (feature: LibreDrawFeature) => (feature.geometry.coordinates as Position[][])[0];
  const original = ring(event.originalFeature);
  const depths = ring(event.feature)
    .map((p) => groundDistance(p, original[event.edgeIndex], original[event.edgeIndex + 1]))
    .sort((a, b) => a - b);
  expect(Math.abs(depths[0] - 500)).toBeLessThan(0.5);
});

test('setback: choosing split in the popup keeps both parts, and undo restores the polygon', async ({
  page,
  hasTouch,
}) => {
  const pointer = new Pointer(page, hasTouch);
  await recordEvents(page, ['split', 'setback']);
  await addPolygonFromScreen(page, [
    [120, 260],
    [240, 180],
    [304, 276],
    [184, 356],
  ]);
  await setMode(page, 'setback');
  await page.getByLabel('Setback distance in meters').fill('500');
  await page.getByLabel('What to do with the band along the edge').selectOption('Split');

  await pointer.tap(212, 268);
  // The middle of the edge from (120, 260) to (240, 180).
  await pointer.tap(180, 220);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as E2EWindow).draw.getSetbackEdge()))
    .toBeDefined();
  await page.getByRole('button', { name: 'Execute setback' }).click();

  await expect.poll(() => featureCount(page)).toBe(2);
  expect(await getEvents(page, 'split')).toHaveLength(1);
  expect(await getEvents(page, 'setback')).toHaveLength(0);

  await page.locator('[data-libre-draw-button="undo"]').click();
  await expect.poll(() => featureCount(page)).toBe(1);
});

test('setback: with square meters chosen, the band cut off has the area typed', async ({
  page,
  hasTouch,
}) => {
  const pointer = new Pointer(page, hasTouch);
  await addPolygonFromScreen(page, [
    [120, 260],
    [240, 180],
    [304, 276],
    [184, 356],
  ]);
  const area = () =>
    page.evaluate(() => {
      const { draw } = window as unknown as E2EWindow;
      return draw.getArea(draw.getFeatures()[0].id)!;
    });
  const total = await area();
  await setMode(page, 'setback');
  await page.getByLabel('Unit').selectOption('m²');
  await page.getByLabel('Setback area in square meters').fill('1000000');

  await pointer.tap(212, 268);
  // The middle of the edge from (120, 260) to (240, 180).
  await pointer.tap(180, 220);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as E2EWindow).draw.getSetbackEdge()))
    .toBeDefined();
  await page.getByRole('button', { name: 'Execute setback' }).click();

  await expect.poll(area).toBeLessThan(total);
  expect(Math.abs(total - (await area()) - 1_000_000)).toBeLessThan(10);
});

test('toolbar: at the bottom with the setback button alone, the whole popup stays on the map', async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as E2EWindow;
    const LibreDrawClass = w.draw.constructor as typeof LibreDraw;
    w.draw.destroy();
    const others = [
      'drawPoint',
      'drawLine',
      'drawPolygon',
      'drawRectangle',
      'drawAngledRectangle',
      'inputMethod',
      'select',
      'split',
      'cut',
      'reshape',
      'union',
      'rotate',
      'delete',
      'undo',
      'redo',
    ];
    w.draw = new LibreDrawClass(w.map as never, {
      toolbar: {
        position: 'bottom-left',
        controls: Object.fromEntries(others.map((name) => [name, false])),
      },
    });
    w.draw.setMode('setback');
  });

  const popup = (await page.locator('.libre-draw-setback-input').boundingBox())!;
  expect(popup.y).toBeGreaterThanOrEqual(0);
  expect(popup.y + popup.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.getByRole('button', { name: 'Execute setback' }).click({ trial: true });
});

test('toolbar: on a short map the buttons that do not fit wrap into a second column, then scroll, and a popup beside them stays visible', async ({
  page,
  hasTouch,
}) => {
  const { width } = page.viewportSize()!;
  const frame = page.locator('.libre-draw-toolbar');
  const list = page.locator('.libre-draw-toolbar-buttons');
  const buttonX = (id: string) =>
    page.locator(`[data-libre-draw-button="${id}"]`).evaluate((el) => {
      return Math.round(el.getBoundingClientRect().left);
    });
  const frameBox = async () => (await frame.boundingBox())!;
  const scrolls = () => list.evaluate((el) => el.scrollHeight > el.clientHeight);
  const maxHeight = () => frame.evaluate((el) => parseFloat((el as HTMLElement).style.maxHeight));

  // Opens the setback popup and checks it sits beside the frame's outer
  // (map-side) edge, uncovered and inside the viewport.
  const checkSetbackPopup = async (height: number) => {
    const setback = page.locator('[data-libre-draw-button="setback"]');
    await setback.scrollIntoViewIfNeeded();
    if (hasTouch) {
      await setback.tap();
    } else {
      await setback.click();
    }
    const execute = page.getByRole('button', { name: 'Execute setback' });
    await expect(execute).toBeVisible();
    const box = (await execute.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    const hit = await execute.evaluate(
      (el, [x, y]) => el.contains(document.elementFromPoint(x, y)),
      [box.x + box.width / 2, box.y + box.height / 2]
    );
    expect(hit).toBe(true);
    const frameRight = (await frameBox()).x + (await frameBox()).width;
    expect(box.x).toBeGreaterThanOrEqual(frameRight);
    const popup = (await page.locator('.libre-draw-setback-input').boundingBox())!;
    expect(popup.x + popup.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    // Leave setback mode so the next step starts from the same state.
    await setMode(page, 'idle');
  };

  // One column does not fit (16 rows of 44px need 772px): the first column is
  // filled to the bottom and only the rest move to a second column, which
  // opens to the right, toward the map, without scrolling.
  await page.setViewportSize({ width, height: 500 });
  // The map reports its resize a little later. The layout before it may
  // already have two columns (a 720px map holds 14 rows), so wait for the cap
  // to follow the new height before reading the layout.
  await expect.poll(maxHeight).toBeLessThanOrEqual(500);
  await expect.poll(() => buttonX('redo')).toBeGreaterThan(await buttonX('draw-point'));
  expect(await scrolls()).toBe(false);
  // The expected count comes from the height the toolbar may use (its
  // max-height), not from the list, whose height is the first column's.
  const firstColumn = await list.evaluate((el) => {
    const buttons = [...el.querySelectorAll('[data-libre-draw-button]')];
    const x = (b: Element) => Math.round(b.getBoundingClientRect().left);
    const available = parseFloat((el.parentElement as HTMLElement).style.maxHeight);
    return {
      count: buttons.filter((b) => x(b) === x(buttons[0])).length,
      fit: Math.floor((available - 8 + 4) / 48),
    };
  });
  expect(firstColumn.count).toBe(firstColumn.fit);
  expect(firstColumn.count).toBeGreaterThan(8);
  // The background is cut to the columns: the corner below the shorter
  // second column belongs to the map, not to the toolbar.
  const corner = await page.locator('[data-libre-draw-button="redo"]').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const frame = el.closest('.libre-draw-toolbar')!;
    const frameBottom = frame.getBoundingClientRect().bottom;
    const x = box.left + box.width / 2;
    const y = (box.bottom + frameBottom) / 2;
    return {
      gap: frameBottom - box.bottom,
      hitsToolbar: frame.contains(document.elementFromPoint(x, y)),
    };
  });
  expect(corner.gap).toBeGreaterThan(44);
  expect(corner.hitsToolbar).toBe(false);
  const twoColumns = await frameBox();
  expect(twoColumns.y + twoColumns.height).toBeLessThanOrEqual(500);
  await checkSetbackPopup(500);

  // The popup also fits beside the two columns on a narrow phone.
  await page.setViewportSize({ width: 360, height: 500 });
  await expect
    .poll(() => page.evaluate(() => document.querySelector('canvas')!.clientWidth))
    .toBe(360);
  await checkSetbackPopup(500);

  // Even two columns do not fit: they stay two and the list scrolls.
  await page.setViewportSize({ width, height: 300 });
  await expect.poll(maxHeight).toBeLessThanOrEqual(300);
  await expect.poll(scrolls).toBe(true);
  expect(await buttonX('redo')).toBeGreaterThan(await buttonX('draw-point'));
  const scrolled = await frameBox();
  expect(scrolled.y + scrolled.height).toBeLessThanOrEqual(300);
  // The scrollbar must not squeeze the 44px buttons into a sideways scroll.
  expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await checkSetbackPopup(300);

  // A tall map fits one column: the layout follows the map's resize.
  await page.setViewportSize({ width, height: 1000 });
  await expect.poll(() => buttonX('redo')).toBe(await buttonX('draw-point'));
  expect(await scrolls()).toBe(false);
});
