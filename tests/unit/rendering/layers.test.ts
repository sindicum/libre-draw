import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYERS, SOURCE_IDS } from '../../../src/rendering/layers';
import { BRAND_COLOR } from '../../../src/types/brand';

// Contracts of docs/api/types.md (DEFAULT_LAYERS, SOURCE_IDS).

describe('DEFAULT_LAYERS', () => {
  it('reads only the six LibreDraw sources, each layer under its own id', () => {
    const sources = new Set<string>(Object.values(SOURCE_IDS));
    for (const layer of DEFAULT_LAYERS) {
      expect(sources.has((layer as { source: string }).source)).toBe(true);
    }
    const ids = DEFAULT_LAYERS.map((layer) => layer.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('draws every source', () => {
    const drawn = new Set(DEFAULT_LAYERS.map((layer) => (layer as { source: string }).source));
    expect([...drawn].sort()).toEqual(Object.values(SOURCE_IDS).sort());
  });

  it('fills the polygon of a draft in the color and opacity of a drawn polygon, under the dashed line', () => {
    const byId = (id: string) =>
      DEFAULT_LAYERS.find((layer) => layer.id === id) as {
        source: string;
        filter: unknown;
        paint: Record<string, unknown>;
      };
    const fill = byId('libre-draw-preview-fill');
    const drawnFill = byId('libre-draw-fill');
    expect(fill).toMatchObject({ type: 'fill', source: SOURCE_IDS.PREVIEW });
    expect(fill.filter).toEqual(['==', ['geometry-type'], 'Polygon']);
    expect(fill.paint['fill-color']).toBe(BRAND_COLOR);
    expect(fill.paint['fill-opacity']).toBe(0.2);
    // The unselected branch of the drawn polygon's `case` expressions.
    expect((drawnFill.paint['fill-color'] as unknown[]).at(-1)).toBe(BRAND_COLOR);
    expect((drawnFill.paint['fill-opacity'] as unknown[]).at(-1)).toBe(0.2);

    expect(byId('libre-draw-preview').filter).toEqual(['==', ['geometry-type'], 'LineString']);
    const ids = DEFAULT_LAYERS.map((layer) => layer.id);
    expect(ids.indexOf('libre-draw-preview-fill')).toBeLessThan(ids.indexOf('libre-draw-preview'));
  });

  it('is frozen down to the paint values, so a caller copies before changing', () => {
    const fill = DEFAULT_LAYERS[0] as { paint: Record<string, unknown> };
    expect(Object.isFrozen(DEFAULT_LAYERS)).toBe(true);
    expect(Object.isFrozen(fill.paint)).toBe(true);
    expect(() => {
      fill.paint['fill-color'] = '#000';
    }).toThrow(TypeError);
  });
});
