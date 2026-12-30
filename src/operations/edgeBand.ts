import type { OperationContext } from './OperationContext';
import type { EdgeRef } from '../types/operations';
import type { SplitFailReason } from '../types/events';
import type { LibreDrawFeature, PolygonGeometry, Position } from '../types/features';
import { getVertices } from '../utils/geometry';
import { computeEdgeOffsetLine, extendLine } from '../utils/setback';
import { splitPolygon } from '../utils/splitPolygon';
import { EPSILON } from '../validation/intersection';

/**
 * The offset line is extended by its own length on both ends so that it
 * crosses the ring even when the edge's neighbours lean outward.
 */
const EXTENDED_OFFSET_LINE_RATIO = 1.0;

/**
 * A polygon divided along the line at a distance from one of its edges, or
 * why it cannot be. An `argument` error is the caller's (nothing to report
 * as an event); a `geometry` one is about the shape.
 */
export type EdgeBandResult =
  | {
      type: 'success';
      original: LibreDrawFeature;
      /** The part along the edge. */
      band: LibreDrawFeature;
      rest: LibreDrawFeature;
    }
  | {
      type: 'argument';
      reason: 'not-found' | 'not-polygon' | 'invalid-edge' | 'invalid-distance';
    }
  | { type: 'geometry'; reason: SplitFailReason };

/**
 * Divide a Polygon along the line parallel to an edge, `distanceMeters`
 * inward from it. Shared by `setback`, which keeps `rest`, and `split`,
 * which keeps both. Reads the store only; the parts are not validated.
 */
export function computeEdgeBand(
  context: OperationContext,
  id: string,
  edge: EdgeRef,
  distanceMeters: number
): EdgeBandResult {
  const original = context.store.getById(id);
  if (!original) return { type: 'argument', reason: 'not-found' };
  if (original.geometry.type !== 'Polygon') return { type: 'argument', reason: 'not-polygon' };
  if (original.geometry.coordinates.length > 1 || (edge.ring ?? 0) !== 0) {
    return { type: 'geometry', reason: 'has-holes' };
  }

  const vertices = getVertices(original);
  if (!Number.isInteger(edge.index) || edge.index < 0 || edge.index >= vertices.length) {
    return { type: 'argument', reason: 'invalid-edge' };
  }
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    return { type: 'argument', reason: 'invalid-distance' };
  }

  let line: [Position, Position];
  try {
    const [start, end] = computeEdgeOffsetLine(vertices, edge.index, distanceMeters);
    line = extendLine(start, end, EXTENDED_OFFSET_LINE_RATIO);
  } catch {
    return { type: 'geometry', reason: 'invalid-result' };
  }

  const result = splitPolygon(original, line[0], line[1]);
  if (result.type === 'error') return { type: 'geometry', reason: result.reason };

  // The band is whichever part still contains the edge's start vertex.
  const edgeStart = vertices[edge.index];
  const [partA, partB] = result.features;
  const isPartABand = (partA.geometry as PolygonGeometry).coordinates[0].some(
    (v) => Math.abs(v[0] - edgeStart[0]) < EPSILON && Math.abs(v[1] - edgeStart[1]) < EPSILON
  );
  const [band, rest] = isPartABand ? [partA, partB] : [partB, partA];
  return { type: 'success', original, band, rest };
}
