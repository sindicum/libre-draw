import type { OperationContext } from './OperationContext';
import type { EdgeRef, OperationResult } from '../types/operations';
import type { SetbackFailReason } from '../types/events';
import type { LibreDrawFeature, Position } from '../types/features';
import { SetbackAction } from '../types/features';
import { cloneFeature } from '../utils/featureSnapshot';
import { getVertices } from '../utils/geometry';
import { tryValidateFeature } from '../validation/geojson';
import { computeEdgeBand } from './edgeBand';

/**
 * Move one edge of a Polygon inward as one history step: the ring is split
 * along a line parallel to the edge and the band on the edge's side is
 * discarded. `amount` is the distance to the line in meters, or the area of
 * the band in square meters.
 *
 * The result gets a fresh id and a copy of the original's properties. A
 * geometric failure is reported with the `SetbackFailReason` code and a
 * `setbackfailed` event; an argument error emits nothing. Only the outer
 * ring can be set back: a polygon with holes, or an `edge.ring` other than
 * `0`, is `has-holes`.
 *
 * The result is validated like `addFeatures` input before anything is
 * written; an unusable result, one that rounds back to the original outline
 * (a distance below the coordinate precision), or an area no line cuts off
 * is `invalid-result`.
 *
 * @returns `created: [result], deleted: [original]` on success; otherwise a
 *   `SetbackOperationFailReason`.
 */
export function setback(
  context: OperationContext,
  id: string,
  edge: EdgeRef,
  amount: number | { area: number }
): OperationResult {
  const divided = computeEdgeBand(
    context,
    id,
    edge,
    typeof amount === 'object' && amount !== null ? amount : { distance: amount ?? Number.NaN }
  );
  if (divided.type === 'argument') return { ok: false, reason: divided.reason };
  if (divided.type === 'geometry') {
    // The line is internal here, so why it failed to divide the polygon is not told apart.
    return fail(context, id, divided.reason === 'has-holes' ? 'has-holes' : 'invalid-result');
  }

  const { original: current, distance } = divided;
  const area = typeof amount === 'object' && amount !== null ? amount.area : undefined;
  const validated = tryValidateFeature(divided.rest, context.round);
  if (!validated.valid || sameOutline(validated.feature, current)) {
    return fail(context, id, 'invalid-result');
  }
  const remaining = validated.feature;

  context.store.remove(current.id);
  context.store.add(remaining);
  context.history.push(new SetbackAction(current, remaining, edge.index, distance, area));
  context.events.emit('setback', {
    originalFeature: cloneFeature(current),
    feature: cloneFeature(remaining),
    edgeIndex: edge.index,
    distance,
    ...(area !== undefined && { area }),
  });

  return {
    ok: true,
    created: [cloneFeature(remaining)],
    updated: [],
    deleted: [cloneFeature(current)],
  };
}

function fail(
  context: OperationContext,
  featureId: string,
  reason: SetbackFailReason
): OperationResult {
  context.events.emit('setbackfailed', { reason, featureId });
  return { ok: false, reason };
}

/**
 * Whether two single-ring polygons have the same outline: the same vertices
 * in the same cyclic order, from any start and in either direction.
 */
function sameOutline(a: LibreDrawFeature, b: LibreDrawFeature): boolean {
  const ringA = getVertices(a);
  const ringB = getVertices(b);
  if (ringA.length !== ringB.length) return false;
  const n = ringA.length;
  const matches = (ring: Position[]) =>
    ringA.some((_, offset) =>
      ring.every((position, i) => {
        const other = ringA[(i + offset) % n];
        return position[0] === other[0] && position[1] === other[1];
      })
    );
  return matches(ringB) || matches([...ringB].reverse());
}
