import type { Position } from '../../src/types/features';

/** Earth-centred coordinates (meters) of a position on the GRS80 ellipsoid. */
function toEcef([lng, lat]: Position): [number, number, number] {
  const e2 = 0.0066943800229;
  const x = (lng * Math.PI) / 180;
  const y = (lat * Math.PI) / 180;
  const n = 6378137 / Math.sqrt(1 - e2 * Math.sin(y) ** 2);
  return [n * Math.cos(y) * Math.cos(x), n * Math.cos(y) * Math.sin(x), n * (1 - e2) * Math.sin(y)];
}

/** Distance in meters from a position to the line through an edge. */
export function groundDistance(position: Position, edgeStart: Position, edgeEnd: Position): number {
  const [p, a, b] = [position, edgeStart, edgeEnd].map(toEcef);
  const ab = b.map((v, i) => v - a[i]);
  const ap = p.map((v, i) => v - a[i]);
  const cross = [
    ab[1] * ap[2] - ab[2] * ap[1],
    ab[2] * ap[0] - ab[0] * ap[2],
    ab[0] * ap[1] - ab[1] * ap[0],
  ];
  return Math.hypot(...cross) / Math.hypot(...ab);
}
