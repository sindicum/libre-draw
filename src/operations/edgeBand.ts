import type { OperationContext } from './OperationContext';
import type { EdgeRef } from '../types/operations';
import type { SplitFailReason } from '../types/events';
import type { LibreDrawFeature, PolygonGeometry, Position } from '../types/features';
import { getVertices } from '../utils/geometry';
import { findLineAtArea } from '../utils/edgeArea';
import { computeEdgeOffsetLine, computeInwardNormal, extendLine } from '../utils/setback';
import { splitPolygon } from '../utils/splitPolygon';
import { EPSILON } from '../validation/intersection';

/**
 * The offset line is extended by its own length on both ends so that it
 * crosses the ring even when the edge's neighbours lean outward.
 */
const EXTENDED_OFFSET_LINE_RATIO = 1.0;

/** How far the line is from the edge: a distance in meters, or the area on the edge's side. */
export interface EdgeAmount {
  distance?: number;
  area?: number;
}

/**
 * A polygon divided along a line parallel to one of its edges, or why it
 * cannot be. An `argument` error is the caller's (nothing to report
 * as an event); a `geometry` one is about the shape.
 */
export type EdgeBandResult =
  | {
      type: 'success';
      original: LibreDrawFeature;
      /** The part along the edge. */
      band: LibreDrawFeature;
      rest: LibreDrawFeature;
      /** Distance of the line from the edge in meters, also when an area was given. */
      distance: number;
    }
  | {
      type: 'argument';
      reason:
        | 'not-found'
        | 'not-polygon'
        | 'invalid-edge'
        | 'invalid-distance'
        | 'invalid-area'
        | 'invalid-amount';
    }
  | { type: 'geometry'; reason: SplitFailReason };

/**
 * Divide a Polygon along the line parallel to an edge, inward from it by a
 * distance or by the area between them. Shared by `setback`, which keeps `rest`, and `split`,
 * which keeps both. Reads the store only; the parts are not validated.
 */
export function computeEdgeBand(
  context: Pick<OperationContext, 'measureArea'> & {
    store: Pick<OperationContext['store'], 'getById'>;
  },
  id: string,
  edge: EdgeRef,
  amount: EdgeAmount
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
  const { area } = amount;
  let { distance } = amount;
  if ((distance === undefined) === (area === undefined)) {
    return { type: 'argument', reason: 'invalid-amount' };
  }
  if (distance !== undefined && !isPositive(distance)) {
    return { type: 'argument', reason: 'invalid-distance' };
  }
  if (area !== undefined && !isPositive(area)) {
    return { type: 'argument', reason: 'invalid-area' };
  }

  // Outside the search, so that what the user's measureArea throws propagates.
  if (!hasDirection(vertices, edge.index)) return { type: 'geometry', reason: 'invalid-result' };

  let line: [Position, Position];
  if (distance !== undefined) {
    const [start, end] = computeEdgeOffsetLine(vertices, edge.index, distance);
    line = extendLine(start, end, EXTENDED_OFFSET_LINE_RATIO);
  } else {
    const found = findLineAtArea(vertices, edge.index, area as number, context.measureArea);
    if (!found) return { type: 'geometry', reason: 'invalid-result' };
    ({ distance, line } = found);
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
  return { type: 'success', original, band, rest, distance };
}

function isPositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/** Whether an edge is long enough to have a direction to move in. */
function hasDirection(vertices: Position[], edgeIndex: number): boolean {
  try {
    computeInwardNormal(vertices[edgeIndex], vertices[(edgeIndex + 1) % vertices.length]);
    return true;
  } catch {
    return false;
  }
}
