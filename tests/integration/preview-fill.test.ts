import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LibreDraw } from '../../src/LibreDraw';
import { SOURCE_IDS } from '../../src/rendering/layers';
import { FakeMap } from './helpers/fakeMap';

// Polygon and rectangle drafts are filled once they enclose an area; line
// drafts never are. FakeMap projects pixels 1:1 to lng/lat.

function square(id: string, x: number, y: number, size = 20): GeoJSON.Feature {
  return {
    id,
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [x, y],
          [x + size, y],
          [x + size, y + size],
          [x, y + size],
          [x, y],
        ],
      ],
    },
  };
}

function moveTo(map: FakeMap, x: number, y: number): void {
  map.getCanvasContainer().dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y }));
}

function clickAt(map: FakeMap, x: number, y: number): void {
  const canvas = map.getCanvasContainer();
  canvas.dispatchEvent(new MouseEvent('mousedown', { clientX: x, clientY: y, button: 0 }));
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: x, clientY: y, button: 0 }));
}

describe('draft fill', () => {
  let map: FakeMap;
  let draw: LibreDraw;

  const previewTypes = () =>
    map.getSourceData(SOURCE_IDS.PREVIEW)?.features.map((f) => f.geometry.type) ?? [];

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', ((cb: FrameRequestCallback): number => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame);
    map = new FakeMap();
    document.body.appendChild(map.getContainer());
    draw = new LibreDraw(map.asMap(), { toolbar: false });
    // A snap target away from the drafts below; coordinates stay within lng / lat range.
    draw.addFeatures([square('target', 130, 40)]);
  });

  afterEach(() => {
    draw.destroy();
    map.getContainer().remove();
    vi.unstubAllGlobals();
  });

  it('fills a polygon draft of two vertices and the pointer, wherever the pointer is', () => {
    draw.setMode('draw-polygon');
    clickAt(map, 0, 0);
    clickAt(map, 100, 0);

    moveTo(map, 50, 80); // open ground
    expect(previewTypes()).toEqual(['LineString', 'Polygon']);

    moveTo(map, 132, 41); // snaps to the target's vertex (130, 40)
    expect(map.getSourceData(SOURCE_IDS.SNAP_INDICATOR)?.features).toHaveLength(1);
    expect(previewTypes()).toEqual(['LineString', 'Polygon']);

    moveTo(map, 2, 1); // on the first vertex, where a click would finish
    expect(previewTypes()).toEqual(['LineString', 'Polygon']);
  });

  it('does not fill a polygon draft of one vertex and the pointer', () => {
    draw.setMode('draw-polygon');
    clickAt(map, 0, 0);
    moveTo(map, 50, 80);

    expect(previewTypes()).toEqual(['LineString']);
  });

  it('fills right after a vertex is placed, and after taking one back while three remain', () => {
    draw.setMode('draw-polygon');
    clickAt(map, 0, 0);
    clickAt(map, 100, 0);
    clickAt(map, 100, 100);
    expect(previewTypes()).toEqual(['LineString', 'Polygon']); // right after the click
    clickAt(map, 0, 100);

    expect(draw.undoLastVertex()).toBe(true);
    expect(draw.getDraftVertexCount()).toBe(3);
    expect(previewTypes()).toEqual(['LineString', 'Polygon']);
  });

  it('fills a rectangle draft, also when its corner snaps', () => {
    draw.setMode('draw-rectangle');
    clickAt(map, 0, 0);

    moveTo(map, 100, 50);
    expect(previewTypes()).toEqual(['LineString', 'Polygon']);

    moveTo(map, 132, 41);
    expect(map.getSourceData(SOURCE_IDS.SNAP_INDICATOR)?.features).toHaveLength(1);
    expect(previewTypes()).toEqual(['LineString', 'Polygon']);
  });

  it('fills an angled rectangle draft only after its base edge', () => {
    draw.setMode('draw-angled-rectangle');
    clickAt(map, 0, 0);
    moveTo(map, 100, 30);
    expect(previewTypes()).toEqual(['LineString']);

    clickAt(map, 100, 30);
    moveTo(map, 80, 90);
    expect(previewTypes()).toEqual(['LineString', 'Polygon']);
  });

  it('fills the cutter drafted inside a target', () => {
    draw.setMode('cut');
    clickAt(map, 140, 50); // picks the target
    clickAt(map, 135, 45);
    clickAt(map, 145, 45);
    moveTo(map, 140, 55);

    expect(previewTypes()).toEqual(['LineString', 'Polygon']);
  });

  it('does not fill a line draft that comes back to its start', () => {
    draw.setMode('draw-line');
    clickAt(map, 0, 0);
    clickAt(map, 100, 0);
    clickAt(map, 50, 80);
    // Exactly on the start, so the preview is a closed ring of four positions.
    moveTo(map, 0, 0);

    expect(previewTypes()).toEqual(['LineString']);
  });
});
