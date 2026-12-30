import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import turfArea from '@turf/area';
import { LibreDraw } from '../../src/LibreDraw';
import { LibreDrawError } from '../../src/core/errors';
import type { PolygonGeometry, Position } from '../../src/types/features';
import { FakeMap } from './helpers/fakeMap';

function ring(x: number, y: number, size: number): Position[] {
  return [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
    [x, y],
  ];
}

function polygon(id: string, rings: Position[][]): GeoJSON.Feature {
  return { id, type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: rings } };
}

function create(options: ConstructorParameters<typeof LibreDraw>[1] = {}): LibreDraw {
  return new LibreDraw(new FakeMap().asMap(), { toolbar: false, ...options });
}

describe('getArea()', () => {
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

  it('returns the @turf/area value of a known square by default', () => {
    const draw = create();
    const square = polygon('sq', [ring(0, 0, 0.001)]);
    draw.addFeatures([square]);
    expect(draw.getArea('sq')).toBe(turfArea(square));
    expect(draw.getArea('sq')).toBeCloseTo(12364.4, 0);
  });

  it('subtracts holes', () => {
    const draw = create();
    const outer = ring(0, 0, 0.002);
    const hole = ring(0.0005, 0.0005, 0.001).reverse();
    draw.addFeatures([polygon('outer', [outer]), polygon('holed', [outer, hole])]);
    const holeArea = turfArea(polygon('h', [hole]));
    expect(draw.getArea('holed')).toBeCloseTo(draw.getArea('outer')! - holeArea, 6);
  });

  it('returns undefined for an unknown id, a LineString and a Point', () => {
    const draw = create();
    draw.addFeatures([
      {
        id: 'l',
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      },
      {
        id: 'pt',
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [0, 0] },
      },
    ]);
    expect(draw.getArea('missing')).toBeUndefined();
    expect(draw.getArea('l')).toBeUndefined();
    expect(draw.getArea('pt')).toBeUndefined();
  });

  it('follows updates and undo / redo', () => {
    const draw = create();
    draw.addFeatures([polygon('sq', [ring(0, 0, 0.001)])]);
    const before = draw.getArea('sq')!;
    draw.updateFeature('sq', { geometry: { type: 'Polygon', coordinates: [ring(0, 0, 0.002)] } });
    expect(draw.getArea('sq')).toBeCloseTo(before * 4, 0);
    draw.undo();
    expect(draw.getArea('sq')).toBe(before);
    draw.redo();
    expect(draw.getArea('sq')).toBeCloseTo(before * 4, 0);
  });

  it('throws after destroy()', () => {
    const draw = create();
    draw.destroy();
    expect(() => draw.getArea('sq')).toThrow(LibreDrawError);
  });

  describe('measureArea option', () => {
    // Expected: QGIS 3.44 (geodesic area, ellipsoid EPSG:7019 = GRS80).
    it.each<[string, Position[][], number]>([
      [
        'latitude 26',
        [
          [
            [127.68, 26.21],
            [127.68100126, 26.21],
            [127.68100126, 26.21089831],
            [127.68, 26.21089831],
            [127.68, 26.21],
          ],
        ],
        9958.91375,
      ],
      [
        'latitude 36, tilted',
        [
          [
            [139.7, 35.68],
            [139.70095774, 35.68044916],
            [139.70040479, 35.68122712],
            [139.69944705, 35.68077796],
            [139.7, 35.68],
          ],
        ],
        9978.297039,
      ],
      [
        'latitude 43, tilted',
        [
          [
            [141.35, 43.06],
            [141.35106477, 43.06044916],
            [141.35045002, 43.06122712],
            [141.34938526, 43.06077796],
            [141.35, 43.06],
          ],
        ],
        9995.168832,
      ],
      [
        'latitude 43, 10 km wide',
        [
          [
            [141.35, 43.06],
            [141.45647668, 43.10491556],
            [141.39500234, 43.18271159],
            [141.28852566, 43.13779603],
            [141.35, 43.06],
          ],
        ],
        99853869.54,
      ],
      [
        'latitude -60, tilted',
        [
          [
            [20.0, -60.0],
            [20.0012704, -59.9993648],
            [20.0, -59.9987296],
            [19.9987296, -59.9993648],
            [20.0, -60.0],
          ],
        ],
        10033.59476,
      ],
      [
        'latitude 43, with a hole',
        [
          [
            [141.35, 43.06],
            [141.35122949, 43.06],
            [141.35122949, 43.06089831],
            [141.35, 43.06089831],
            [141.35, 43.06],
          ],
          [
            [141.3503, 43.0603],
            [141.3503, 43.06065932],
            [141.3507918, 43.06065932],
            [141.3507918, 43.0603],
            [141.3503, 43.0603],
          ],
        ],
        8395.967457,
      ],
    ])("'ellipsoid' measures on the GRS80 ellipsoid (%s)", (_, rings, expected) => {
      const draw = create({ measureArea: 'ellipsoid' });
      draw.addFeatures([polygon('parcel', rings)]);
      expect(draw.getArea('parcel')! / expected).toBeCloseTo(1, 5);
    });

    it('returns what measureArea returns, called with a copy of the stored (rounded) geometry', () => {
      const received: PolygonGeometry[] = [];
      const draw = create({
        coordinatePrecision: 2,
        measureArea: (geometry) => {
          received.push(geometry);
          geometry.coordinates[0][0] = [99, 99];
          return 7;
        },
      });
      draw.addFeatures([polygon('sq', [ring(0.001, 0.001, 1)])]);
      const stored = draw.getFeatureById('sq')!.geometry;
      expect(draw.getArea('sq')).toBe(7);
      expect(received).toHaveLength(1);
      expect(received[0].coordinates[0].slice(1)).toEqual(
        (stored as PolygonGeometry).coordinates[0].slice(1)
      );
      expect((stored as PolygonGeometry).coordinates[0][0]).toEqual([0, 0]);
      // Mutating the argument does not change the store.
      expect(draw.getFeatureById('sq')!.geometry).toEqual(stored);
    });

    it('is not called for non-polygons', () => {
      const measureArea = vi.fn(() => 1);
      const draw = create({ measureArea });
      draw.addFeatures([
        {
          id: 'pt',
          type: 'Feature',
          properties: {},
          geometry: { type: 'Point', coordinates: [0, 0] },
        },
      ]);
      expect(draw.getArea('pt')).toBeUndefined();
      expect(measureArea).not.toHaveBeenCalled();
    });

    it('lets an exception from measureArea propagate', () => {
      const error = new Error('boom');
      const draw = create({
        measureArea: () => {
          throw error;
        },
      });
      draw.addFeatures([polygon('sq', [ring(0, 0, 1)])]);
      expect(() => draw.getArea('sq')).toThrow(error);
    });

    it.each([null, 1, 'area', {}])('rejects %s', (value) => {
      expect(() => create({ measureArea: value as never })).toThrow(LibreDrawError);
    });
  });
});
