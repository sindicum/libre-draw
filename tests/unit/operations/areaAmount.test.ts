import { describe, expect, it } from 'vitest';
import { setback } from '../../../src/operations/setback';
import { split } from '../../../src/operations/split';
import type { LibreDrawFeature, Position } from '../../../src/types/features';
import { ellipsoidalArea, sphericalArea, type AreaMeasure } from '../../../src/utils/area';
import { createContext, makeSquare, makeSquareWithHole } from './helpers';

/** A polygon from corners in meters east and north of a point, closed. */
function parcel(corners: [number, number][], at: Position = [139.7, 35.68]): LibreDrawFeature {
  const ring = [...corners, corners[0]].map(([x, y]): Position => [
    at[0] + x / (111320 * Math.cos((at[1] * Math.PI) / 180)),
    at[1] + y / 111320,
  ]);
  return { ...makeSquare('p'), geometry: { type: 'Polygon', coordinates: [ring] } };
}

function areaOf(feature: LibreDrawFeature, measure: AreaMeasure = sphericalArea): number {
  if (feature.geometry.type !== 'Polygon') throw new Error('expected polygon');
  return measure(feature.geometry);
}

const RECTANGLE: [number, number][] = [
  [0, 0],
  [100, 0],
  [100, 60],
  [0, 60],
];
// Edge 0 is 10 m long and the far side 200 m.
const WIDENING: [number, number][] = [
  [0, 0],
  [10, 0],
  [105, 60],
  [-95, 60],
];
const SLANTED: [number, number][] = [
  [0, 0],
  [70, 50],
  [40, 110],
  [-30, 45],
];
// Edge 0 is the end of the left arm; the arms join at the top.
const TWO_ARMS: [number, number][] = [
  [0, 0],
  [20, 0],
  [20, 50],
  [40, 50],
  [40, 0],
  [60, 0],
  [60, 80],
  [0, 80],
];

const SHAPES: [string, LibreDrawFeature][] = [
  ['rectangle', parcel(RECTANGLE)],
  ['far side much wider than the edge', parcel(WIDENING)],
  ['slanted', parcel(SLANTED, [141.35, 43.06])],
  ['clockwise', parcel([...SLANTED].reverse())],
  ['near the origin', parcel(SLANTED, [0, 0])],
  ['far from the origin', parcel(SLANTED, [179.9, -80])],
  ['about a square meter', parcel(SLANTED.map(([x, y]) => [x / 100, y / 100]))],
];

describe('setback by area', () => {
  it.each(SHAPES)('cuts off the given area (%s)', (_, feature) => {
    const total = areaOf(feature);
    for (const index of [0, 1, 2, 3]) {
      for (const share of [0.01, 0.3, 0.95]) {
        const { context, emit } = createContext([feature]);
        const area = total * share;

        const result = setback(context, 'p', { index }, { area });

        if (!result.ok) throw new Error(`edge ${index}, ${share}: ${result.reason}`);
        const both = split(createContext([feature]).context, 'p', { edge: { index }, area });
        if (!both.ok) throw new Error(`edge ${index}, ${share}: ${both.reason}`);
        const [band, rest] = both.created;
        expect(areaOf(band) / area).toBeCloseTo(1, 6);
        expect(result.created[0].geometry).toEqual(rest.geometry);
        // A point added on a slanted edge changes what @turf/area returns slightly.
        expect((areaOf(band) + areaOf(rest)) / total).toBeCloseTo(1, 4);
        expect(emit.mock.calls).toEqual([
          ['setback', expect.objectContaining({ area, edgeIndex: index })],
        ]);
      }
    }
  });

  it('reports the distance that cuts at the same line', () => {
    const { context, emit } = createContext([parcel(RECTANGLE)]);
    const byArea = setback(context, 'p', { index: 0 }, { area: 1000 });
    const { distance } = emit.mock.calls[0][1] as { distance: number };
    expect(distance).toBeCloseTo(10, 0);

    const byDistance = setback(
      createContext([parcel(RECTANGLE)]).context,
      'p',
      { index: 0 },
      distance
    );
    if (!byArea.ok || !byDistance.ok) throw new Error('expected success');
    const ring = (f: LibreDrawFeature) => (f.geometry.coordinates as Position[][])[0].flat();
    ring(byDistance.created[0]).forEach((v, i) => {
      expect(v).toBeCloseTo(ring(byArea.created[0])[i], 10);
    });
  });

  it('measures with the measureArea of the instance', () => {
    const { context } = createContext([parcel(SLANTED, [141.35, 43.06])]);
    const result = split({ ...context, measureArea: ellipsoidalArea }, 'p', {
      edge: { index: 0 },
      area: 1000,
    });
    if (!result.ok) throw new Error('expected success');
    expect(areaOf(result.created[0], ellipsoidalArea)).toBeCloseTo(1000, 3);
    expect(areaOf(result.created[0])).not.toBeCloseTo(1000, 0);
  });
});

describe('split by area', () => {
  it('keeps the part with the given area first, then what setback leaves', () => {
    const feature = parcel(SLANTED);
    const { context, push, emit } = createContext([feature]);

    const result = split(context, 'p', { edge: { index: 1 }, area: 1500 });

    if (!result.ok) throw new Error('expected success');
    expect(result.created).toHaveLength(2);
    expect(areaOf(result.created[0])).toBeCloseTo(1500, 3);
    const reference = setback(createContext([feature]).context, 'p', { index: 1 }, { area: 1500 });
    if (!reference.ok) throw new Error('expected success');
    expect(result.created[1].geometry).toEqual(reference.created[0].geometry);
    expect(push).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls.map(([type]) => type)).toEqual(['split']);
  });
});

describe('an area that cannot be cut', () => {
  const rectangle = parcel(RECTANGLE);
  it.each<[string, LibreDrawFeature, number, string, string?]>([
    ['the whole area', rectangle, areaOf(rectangle), 'invalid-result'],
    ['more than the whole area', rectangle, 1e9, 'invalid-result'],
    [
      'a line that crosses two arms',
      parcel(TWO_ARMS),
      400,
      'invalid-result',
      'invalid-intersection-count',
    ],
    ['a polygon with holes', { ...makeSquareWithHole('p') }, 100, 'has-holes'],
  ])('changes nothing and reports %s', (_, feature, area, reason, splitReason = reason) => {
    const a = createContext([feature]);
    expect(setback(a.context, 'p', { index: 0 }, { area })).toEqual({ ok: false, reason });
    expect(a.emit.mock.calls).toEqual([['setbackfailed', { reason, featureId: 'p' }]]);

    const b = createContext([feature]);
    expect(split(b.context, 'p', { edge: { index: 0 }, area })).toEqual({
      ok: false,
      reason: splitReason,
    });
    expect(b.emit.mock.calls).toEqual([['splitfailed', { reason: splitReason, featureId: 'p' }]]);

    for (const { features, push } of [a, b]) {
      expect([...features.values()]).toEqual([feature]);
      expect(push).not.toHaveBeenCalled();
    }
  });

  it('lets what measureArea throws reach the caller, changing nothing', () => {
    const error = new Error('boom');
    const { context, features, push, emit } = createContext([rectangle]);
    const failing = {
      ...context,
      measureArea: () => {
        throw error;
      },
    };
    expect(() => setback(failing, 'p', { index: 0 }, { area: 100 })).toThrow(error);
    expect(() => split(failing, 'p', { edge: { index: 0 }, area: 100 })).toThrow(error);
    expect([...features.values()]).toEqual([rectangle]);
    expect(push).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it.each<[string, object]>([
    ['invalid-area', { area: 0 }],
    ['invalid-area', { area: -1 }],
    ['invalid-area', { area: Number.NaN }],
    ['invalid-area', { area: Number.POSITIVE_INFINITY }],
    ['invalid-amount', { area: 10, distance: 10 }],
    ['invalid-amount', {}],
  ])('returns %s without an event for %o', (reason, amount) => {
    const { context, push, emit } = createContext([parcel(RECTANGLE)]);
    const edge = { index: 0 };
    expect(setback(context, 'p', edge, amount as never)).toEqual({ ok: false, reason });
    expect(split(context, 'p', { edge, ...amount } as never)).toEqual({ ok: false, reason });
    expect(emit).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
