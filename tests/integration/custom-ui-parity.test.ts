import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LibreDraw } from '../../src/LibreDraw';
import { LibreDrawError } from '../../src/core/errors';
import { SOURCE_IDS } from '../../src/rendering/layers';
import type { HistoryChangeEvent } from '../../src/types/events';
import type { Position } from '../../src/types/features';
import { sphericalArea } from '../../src/utils/area';
import { FakeMap } from './helpers/fakeMap';

// Contracts of docs/api/libre-draw.md (canUndo / canRedo, setSetbackDistance /
// getSetbackDistance) and docs/api/events.md (historychange): what a UI built
// on the public API alone can rely on.

function square(id: string): GeoJSON.Feature {
  return {
    id,
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [10, 10],
          [50, 10],
          [50, 50],
          [10, 50],
          [10, 10],
        ],
      ],
    },
  };
}

function clickAt(map: FakeMap, x: number, y: number): void {
  const canvas = map.getCanvasContainer();
  canvas.dispatchEvent(new MouseEvent('mousedown', { clientX: x, clientY: y, button: 0 }));
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: x, clientY: y, button: 0 }));
}

function pressEnter(map: FakeMap): void {
  map
    .getCanvasContainer()
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

describe('history state for a custom UI', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', ((cb: FrameRequestCallback): number => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('canUndo() / canRedo() follow the history without changing it', () => {
    const draw = new LibreDraw(new FakeMap().asMap(), { toolbar: false });

    expect(draw.canUndo()).toBe(false);
    expect(draw.canRedo()).toBe(false);

    draw.addFeatures([square('a')]);
    expect(draw.canUndo()).toBe(true);
    expect(draw.canRedo()).toBe(false);

    draw.undo();
    expect(draw.canUndo()).toBe(false);
    expect(draw.canRedo()).toBe(true);

    // Reading twice gives the same answer: nothing was moved.
    expect(draw.canRedo()).toBe(true);
    draw.redo();
    expect(draw.canUndo()).toBe(true);
    expect(draw.canRedo()).toBe(false);

    draw.destroy();
  });

  it('emits historychange with the new availability on every change of the stacks', () => {
    const draw = new LibreDraw(new FakeMap().asMap(), { toolbar: false });
    const events: HistoryChangeEvent[] = [];
    draw.on('historychange', (e) => events.push(e));

    draw.addFeatures([square('a')]);
    draw.deleteFeature('a');
    draw.undo();
    draw.redo();
    draw.setFeatures({ type: 'FeatureCollection', features: [] });

    expect(events.map((e) => [e.canUndo, e.canRedo])).toEqual([
      [true, false], // addFeatures
      [true, false], // deleteFeature
      [true, true], // undo
      [true, false], // redo
      [false, false], // setFeatures resets the history
    ]);
    // The payload is what the methods return at that moment.
    expect([draw.canUndo(), draw.canRedo()]).toEqual([false, false]);

    draw.destroy();
  });

  it('emits historychange for an action recorded by a mode and by an editing method', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap(), { toolbar: false });
    draw.addFeatures([square('sq')]);
    const events: HistoryChangeEvent[] = [];
    draw.on('historychange', (e) => events.push(e));

    // A point placed on the map is recorded by the mode, not by the facade.
    draw.setMode('draw-point');
    clickAt(map, 200, 200);
    // An editing method records through the operation layer.
    const rotated = draw.rotate('sq', 90);

    expect(rotated.ok).toBe(true);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ canUndo: true, canRedo: false, origin: 'user' });
    expect(events[1]).toMatchObject({ canUndo: true, canRedo: false, origin: 'api' });

    draw.destroy();
  });

  it('does not emit historychange when nothing changed', () => {
    const draw = new LibreDraw(new FakeMap().asMap(), { toolbar: false });
    const listener = vi.fn();
    draw.on('historychange', listener);

    expect(draw.undo()).toBe(false);
    expect(draw.redo()).toBe(false);
    draw.addFeatures([{ type: 'Feature', properties: {}, geometry: null } as never]);
    expect(draw.deleteFeature('missing')).toBeUndefined();

    expect(listener).not.toHaveBeenCalled();

    draw.destroy();
  });

  it('stamps the origin by the call path: undo() is api, the toolbar button is user', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap());
    const origins: string[] = [];
    draw.on('historychange', (e) => origins.push(e.origin));

    draw.addFeatures([square('a')]);
    draw.undo();
    const redoButton = map
      .getContainer()
      .querySelector('button[data-libre-draw-button="redo"]') as HTMLButtonElement;
    redoButton.click();

    expect(origins).toEqual(['api', 'api', 'user']);

    draw.destroy();
  });

  it('throws after destroy like every other method', () => {
    const draw = new LibreDraw(new FakeMap().asMap(), { toolbar: false });
    draw.destroy();

    expect(() => draw.canUndo()).toThrow(LibreDrawError);
    expect(() => draw.canRedo()).toThrow(LibreDrawError);
    expect(() => draw.getSetbackDistance()).toThrow(LibreDrawError);
    expect(() => draw.setSetbackDistance(5)).toThrow(LibreDrawError);
    expect(() => draw.getSetbackEdge()).toThrow(LibreDrawError);
    expect(() => draw.getSetbackOperation()).toThrow(LibreDrawError);
    expect(() => draw.setSetbackOperation('split')).toThrow(LibreDrawError);
    expect(() => draw.getSetbackArea()).toThrow(LibreDrawError);
    expect(() => draw.setSetbackArea(5)).toThrow(LibreDrawError);
    expect(() => draw.setLayers([])).toThrow(LibreDrawError);
    expect(() => draw.getTopologicalEditing()).toThrow(LibreDrawError);
    expect(() => draw.setTopologicalEditing(true)).toThrow(LibreDrawError);
  });
});

describe('setback distance for a custom UI', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', ((cb: FrameRequestCallback): number => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('starts at 10 m and accepts a finite positive number', () => {
    const draw = new LibreDraw(new FakeMap().asMap(), { toolbar: false });

    expect(draw.getSetbackDistance()).toBe(10);
    expect(draw.setSetbackDistance(25.5)).toBe(true);
    expect(draw.getSetbackDistance()).toBe(25.5);

    draw.destroy();
  });

  it.each([0, -3, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects %s and keeps the current distance',
    (value) => {
      const draw = new LibreDraw(new FakeMap().asMap(), { toolbar: false });
      draw.setSetbackDistance(20);

      expect(draw.setSetbackDistance(value)).toBe(false);
      expect(draw.getSetbackDistance()).toBe(20);

      draw.destroy();
    }
  );

  it('is the distance the setback mode applies without the toolbar', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap(), { toolbar: false });
    draw.addFeatures([square('sq')]);
    const setbackListener = vi.fn();
    draw.on('setback', setbackListener);
    draw.setSetbackDistance(25);

    draw.setMode('setback');
    clickAt(map, 30, 30); // select the polygon
    clickAt(map, 30, 12); // pick the top edge (index 0)
    pressEnter(map);

    expect(setbackListener).toHaveBeenCalledTimes(1);
    expect(setbackListener.mock.calls[0][0]).toMatchObject({ edgeIndex: 0, distance: 25 });

    draw.destroy();
  });

  it('redraws the preview of a picked edge when the distance changes', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap(), { toolbar: false });
    draw.addFeatures([square('sq')]);
    const previewLine = () =>
      (map.getSourceData(SOURCE_IDS.PREVIEW)?.features[0]?.geometry as GeoJSON.LineString)
        .coordinates;

    draw.setMode('setback');
    clickAt(map, 30, 30); // select the polygon
    clickAt(map, 30, 12); // pick the top edge: the preview shows the 10 m offset
    const at10 = previewLine();

    draw.setSetbackDistance(40);

    const at40 = previewLine();
    expect(at40).not.toEqual(at10);
    // The offset line moves inward (toward larger y) with the larger distance.
    expect(at40[0][1]).toBeGreaterThan(at10[0][1]);

    draw.destroy();
  });

  it('splits at the picked edge instead when the setback operation is split', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap(), { toolbar: false });
    draw.addFeatures([square('sq')]);
    const events: string[] = [];
    draw.on('split', (e) => events.push(`split ${e.origin} ${e.features.length}`));
    draw.on('setback', (e) => events.push(`setback ${e.origin}`));
    const run = () => {
      draw.setMode('setback');
      clickAt(map, 30, 30);
      clickAt(map, 30, 12);
      pressEnter(map);
    };

    expect(draw.getSetbackOperation()).toBe('setback');
    draw.setSetbackOperation('split');
    expect(draw.getSetbackOperation()).toBe('split');
    run();
    expect(events).toEqual(['split user 2']);
    expect(draw.getFeatures()).toHaveLength(2);

    draw.undo();
    expect(draw.getFeatures().map((f) => f.id)).toEqual(['sq']);

    draw.setSetbackOperation('setback');
    run();
    expect(events).toEqual(['split user 2', 'setback user']);

    expect(() => draw.setSetbackOperation('cut' as never)).toThrow(LibreDrawError);
    expect(draw.getSetbackOperation()).toBe('setback');

    draw.destroy();
  });

  it('exposes the picked edge only while the setback mode previews it', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap(), { toolbar: false });
    draw.addFeatures([square('sq')]);

    expect(draw.getSetbackEdge()).toBeUndefined(); // idle
    draw.setMode('setback');
    expect(draw.getSetbackEdge()).toBeUndefined(); // nothing picked
    clickAt(map, 30, 30); // select the polygon
    expect(draw.getSetbackEdge()).toBeUndefined(); // polygon, no edge yet
    clickAt(map, 30, 12); // pick the top edge
    expect(draw.getSetbackEdge()).toEqual({ index: 0 });
    clickAt(map, 48, 30); // pick the right edge instead
    expect(draw.getSetbackEdge()).toEqual({ index: 1 });

    draw.setMode('select');
    expect(draw.getSetbackEdge()).toBeUndefined(); // outside setback mode

    draw.destroy();
  });

  it('lets a custom UI apply the picked edge with setback(), as the toolbar does', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap(), { toolbar: false });
    draw.addFeatures([square('sq')]);
    const setbackListener = vi.fn();
    draw.on('setback', setbackListener);

    draw.setMode('setback');
    clickAt(map, 30, 30);
    clickAt(map, 48, 30); // the right edge, so a getter stuck on edge 0 would show
    const edge = draw.getSetbackEdge();
    const [id] = draw.getSelectedFeatureIds();
    const result = draw.setback(id, edge!, draw.getSetbackDistance());

    expect(result.ok).toBe(true);
    expect(setbackListener.mock.calls[0][0]).toMatchObject({
      edgeIndex: 1,
      distance: 10,
      origin: 'api',
    });
    // The original is gone, so the pick is over; the mode is ready for the next polygon.
    expect(draw.getSetbackEdge()).toBeUndefined();
    expect(draw.getMode()).toBe('setback');

    draw.destroy();
  });

  it('shares one value with the toolbar field in both directions', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap());
    const field = map
      .getContainer()
      .querySelector('.libre-draw-setback-input input') as HTMLInputElement;

    draw.setSetbackDistance(25);
    expect(field.value).toBe('25');

    field.value = '40';
    field.dispatchEvent(new Event('input'));
    expect(draw.getSetbackDistance()).toBe(40);

    // A value the field rejects (empty, zero) leaves the last valid one.
    field.value = '';
    field.dispatchEvent(new Event('input'));
    expect(draw.getSetbackDistance()).toBe(40);

    draw.destroy();
  });

  it('shares the operation with the toolbar choice in both directions', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap());
    draw.addFeatures([square('sq')]);
    const popup = map.getContainer().querySelector('.libre-draw-setback-input')!;
    const choice = popup.querySelector<HTMLSelectElement>(
      'select[aria-label="What to do with the band along the edge"]'
    )!;
    expect(choice.value).toBe('setback');

    draw.setSetbackOperation('split');
    expect(choice.value).toBe('split');
    draw.setSetbackOperation('setback');

    choice.value = 'split';
    choice.dispatchEvent(new Event('change'));
    expect(draw.getSetbackOperation()).toBe('split');

    draw.setMode('setback');
    clickAt(map, 30, 30);
    clickAt(map, 30, 12);
    popup.querySelector('button')!.click();
    expect(draw.getFeatures()).toHaveLength(2);

    draw.destroy();
  });

  it('previews and applies an area until a distance is set again', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap(), { toolbar: false });
    draw.addFeatures([square('sq')]);
    const setbacks: { area?: number; distance: number }[] = [];
    draw.on('setback', ({ area, distance }) => setbacks.push({ area, distance }));
    const total = draw.getArea('sq')!;
    const preview = () => map.getSourceData(SOURCE_IDS.PREVIEW)?.features ?? [];
    const pick = () => {
      draw.setMode('setback');
      clickAt(map, 30, 30);
      clickAt(map, 30, 12);
    };

    expect(draw.getSetbackArea()).toBeUndefined();
    expect(draw.setSetbackArea(total / 4)).toBe(true);
    expect(draw.getSetbackArea()).toBe(total / 4);
    expect(draw.getSetbackDistance()).toBe(10);
    for (const invalid of [0, -1, Number.NaN]) expect(draw.setSetbackArea(invalid)).toBe(false);
    expect(draw.getSetbackArea()).toBe(total / 4);

    pick();
    expect(preview()).toHaveLength(1);
    draw.setSetbackArea(total * 2); // cannot be cut: no line to show
    expect(preview()).toHaveLength(0);
    draw.setSetbackArea(total / 4);
    expect(preview()).toHaveLength(1);
    // The edge runs along a parallel, so the line has one latitude.
    const lineLat = (preview()[0].geometry as GeoJSON.LineString).coordinates[0][1];
    pressEnter(map);
    const ring = (draw.getFeatures()[0].geometry.coordinates as Position[][])[0];
    expect(Math.min(...ring.map(([, lat]) => lat))).toBeCloseTo(lineLat, 7);
    expect(draw.getArea(draw.getFeatures()[0].id)! / total).toBeCloseTo(0.75, 6);

    draw.undo();
    draw.redo(); // reports the area again
    expect(setbacks.map((e) => e.area)).toEqual([total / 4, total / 4]);
    draw.undo();

    draw.setSetbackDistance(25);
    expect(draw.getSetbackArea()).toBeUndefined();
    pick();
    pressEnter(map);
    expect(setbacks[2]).toEqual({ area: undefined, distance: 25 });
    draw.undo();

    draw.setSetbackArea(total / 4);
    draw.setSetbackOperation('split');
    pick();
    pressEnter(map);
    const areas = draw.getFeatures().map((f) => draw.getArea(f.id)! / total);
    expect(areas).toHaveLength(2);
    expect(Math.min(...areas)).toBeCloseTo(0.25, 6);

    draw.destroy();
  });

  it('cuts the area getArea() reports, also with a measureArea of its own', () => {
    const draw = new LibreDraw(new FakeMap().asMap(), {
      toolbar: false,
      measureArea: (geometry) => sphericalArea(geometry) * 3,
    });
    draw.addFeatures([square('sq')]);
    const area = draw.getArea('sq')! / 5;

    const result = draw.split('sq', { edge: { index: 0 }, area });

    if (!result.ok) throw new Error(result.reason);
    expect(draw.getArea(result.created[0].id)! / area).toBeCloseTo(1, 6);

    draw.destroy();
  });

  it('shares the distance or area with the toolbar field and its unit in both directions', () => {
    const map = new FakeMap();
    const draw = new LibreDraw(map.asMap());
    draw.addFeatures([square('sq')]);
    const popup = map.getContainer().querySelector('.libre-draw-setback-input')!;
    const field = popup.querySelector('input')!;
    const unit = popup.querySelector<HTMLSelectElement>('select[aria-label="Unit"]')!;
    const chooseUnit = (value: string) => {
      unit.value = value;
      unit.dispatchEvent(new Event('change'));
    };
    expect(unit.value).toBe('distance');

    draw.setSetbackArea(250);
    expect([field.value, unit.value]).toEqual(['250', 'area']);
    expect(field.getAttribute('aria-label')).toBe('Setback area in square meters');
    draw.setSetbackDistance(30);
    expect([field.value, unit.value]).toEqual(['30', 'distance']);
    expect(field.getAttribute('aria-label')).toBe('Setback distance in meters');

    // Each unit keeps its own last value.
    chooseUnit('area');
    expect(field.value).toBe('250');
    expect(draw.getSetbackArea()).toBe(250);
    chooseUnit('distance');
    expect(field.value).toBe('30');
    expect(draw.getSetbackArea()).toBeUndefined();

    // So does a value typed into the field.
    field.value = '35';
    field.dispatchEvent(new Event('input'));
    chooseUnit('area');
    chooseUnit('distance');
    expect(field.value).toBe('35');
    expect(draw.getSetbackDistance()).toBe(35);
    draw.setSetbackDistance(30);

    // An emptied field is not kept: the unit shown is always the one that applies.
    const clear = () => {
      field.value = '';
      field.dispatchEvent(new Event('input'));
    };
    clear();
    chooseUnit('area');
    clear();
    chooseUnit('distance');
    expect(field.value).toBe('30');
    expect(draw.getSetbackArea()).toBeUndefined();
    chooseUnit('area');
    expect(field.value).toBe('250');
    expect(draw.getSetbackArea()).toBe(250);

    chooseUnit('area');
    const total = draw.getArea('sq')!;
    field.value = String(total / 2);
    field.dispatchEvent(new Event('input'));
    draw.setMode('setback');
    clickAt(map, 30, 30);
    clickAt(map, 30, 12);
    popup.querySelector('button')!.click();
    expect(draw.getArea(draw.getFeatures()[0].id)! / total).toBeCloseTo(0.5, 6);

    draw.destroy();
  });
});
