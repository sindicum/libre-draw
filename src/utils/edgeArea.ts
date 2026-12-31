import type { Position } from '../types/features';
import type { AreaMeasure } from './area';
import { metersPerDegree } from './ellipsoid';
import { hasNegligibleArea } from './geometry';
import { computeEdgeOffsetLine, computeInwardNormal } from './setback';

/** The search stops within this share of the requested area. */
const AREA_TOLERANCE = 1e-9;
/** A search that ends further off than this has failed. */
const AREA_ACCEPTANCE = 1e-6;
const MAX_ITERATIONS = 100;
/** How far the cut line reaches past the polygon, as a share of its width along the edge. */
const LINE_MARGIN = 0.1;

/** A vertex seen from an edge: meters inward from it, and edge lengths along it. */
interface EdgeFrameVertex {
  position: Position;
  depth: number;
  along: number;
}

export interface EdgeAreaLine {
  /** Distance of the line from the edge, in meters. */
  distance: number;
  /** The line, long enough to cross the whole polygon. */
  line: [Position, Position];
}

/**
 * Find the line parallel to an edge that has `area` of the polygon on the
 * edge's side. `vertices` is the outer ring without its closing position.
 *
 * Moving the line inward only ever adds area, so the distance is searched
 * between the edge and the farthest vertex. `measure` is called for each
 * step. `undefined` when no line inside the polygon gives that area. Throws
 * when the edge is too short to have a direction.
 */
export function findLineAtArea(
  vertices: Position[],
  edgeIndex: number,
  area: number,
  measure: AreaMeasure
): EdgeAreaLine | undefined {
  const frame = toEdgeFrame(vertices, edgeIndex);
  const areaAt = (depth: number): number => measureRing(clipToDepth(frame, depth), measure);

  let low = 0;
  let high = Math.max(...frame.map((v) => v.depth));
  let lowError = areaAt(low) - area;
  let highError = measureRing(vertices, measure) - area;
  if (!(lowError < 0) || !(highError > 0)) return undefined;

  // Regula falsi with the Illinois modification: it keeps the bracket, and
  // needs far fewer measurements than bisection.
  let distance = low;
  let error = lowError;
  let lastSide = 0;
  for (let i = 0; i < MAX_ITERATIONS && Math.abs(error) > area * AREA_TOLERANCE; i++) {
    distance = high - (highError * (high - low)) / (highError - lowError);
    error = areaAt(distance) - area;
    if (error > 0) {
      high = distance;
      highError = error;
      if (lastSide === 1) lowError /= 2;
      lastSide = 1;
    } else {
      low = distance;
      lowError = error;
      if (lastSide === -1) highError /= 2;
      lastSide = -1;
    }
  }
  if (!(Math.abs(error) <= area * AREA_ACCEPTANCE) || !(distance > 0)) return undefined;

  const along = frame.map((v) => v.along);
  const min = Math.min(...along);
  const max = Math.max(...along);
  const margin = (max - min) * LINE_MARGIN;
  const [start, end] = computeEdgeOffsetLine(vertices, edgeIndex, distance);
  const at = (t: number): Position => [
    start[0] + (end[0] - start[0]) * t,
    start[1] + (end[1] - start[1]) * t,
  ];
  return { distance, line: [at(min - margin), at(max + margin)] };
}

function toEdgeFrame(vertices: Position[], edgeIndex: number): EdgeFrameVertex[] {
  const start = vertices[edgeIndex];
  const end = vertices[(edgeIndex + 1) % vertices.length];
  const normal = computeInwardNormal(start, end, vertices);
  const scale = metersPerDegree((start[1] + end[1]) / 2);
  const dX = end[0] - start[0];
  const dY = end[1] - start[1];
  const east = dX * scale.lng;
  const north = dY * scale.lat;
  const length = Math.hypot(east, north);
  const side = dX * normal[1] - dY * normal[0] >= 0 ? 1 : -1;
  return vertices.map((position) => {
    const x = (position[0] - start[0]) * scale.lng;
    const y = (position[1] - start[1]) * scale.lat;
    return {
      position,
      depth: (side * (east * y - north * x)) / length,
      along: (east * x + north * y) / (length * length),
    };
  });
}

/** The part of the ring at most `depth` meters inward from the edge. */
function clipToDepth(frame: EdgeFrameVertex[], depth: number): Position[] {
  const result: Position[] = [];
  frame.forEach((a, i) => {
    const b = frame[(i + 1) % frame.length];
    if (a.depth <= depth) result.push(a.position);
    if (a.depth <= depth !== b.depth <= depth) {
      const t = (depth - a.depth) / (b.depth - a.depth);
      result.push([
        a.position[0] + (b.position[0] - a.position[0]) * t,
        a.position[1] + (b.position[1] - a.position[1]) * t,
      ]);
    }
  });
  return result;
}

function measureRing(ring: Position[], measure: AreaMeasure): number {
  if (ring.length < 3 || hasNegligibleArea(ring)) return 0;
  const closed = [...ring, ring[0]].map((p): Position => [p[0], p[1]]);
  return measure({ type: 'Polygon', coordinates: [closed] });
}
