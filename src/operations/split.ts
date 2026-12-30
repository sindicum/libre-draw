import type { OperationContext } from './OperationContext';
import type { EdgeRef, EdgeSplit, OperationResult } from '../types/operations';
import type { SplitFailReason } from '../types/events';
import type { LibreDrawFeature, Position } from '../types/features';
import { SplitAction } from '../types/features';
import { cloneFeature } from '../utils/featureSnapshot';
import { splitLine, splitPolygon } from '../utils/splitPolygon';
import { tryValidateFeature } from '../validation/geojson';
import { computeEdgeBand } from './edgeBand';

/**
 * Split a Polygon or LineString along the line through `line[0]` and
 * `line[1]`, or a Polygon at a distance from one of its edges, as one
 * history step.
 *
 * A Polygon is cut where the (infinitely extended) line crosses its outer
 * ring exactly twice; a LineString is cut at its first crossing. The two
 * parts get fresh ids and a copy of the original's properties. A geometric
 * failure is reported with the `SplitFailReason` code and a `splitfailed`
 * event; an argument error emits nothing.
 *
 * With an {@link EdgeSplit} the line is the one `setback` uses, and the part
 * along the edge comes first.
 *
 * The two parts are validated like `addFeatures` input before anything is
 * written. Their vertices are the original vertices plus points on the
 * original edges, so this only fails on rounding: at the coordinate limits,
 * or for a part thinner than the coordinate precision. That failure is
 * `invalid-result`, reported like the other geometric
 * failures (with a `splitfailed` event).
 *
 * @returns `created: [a, b], deleted: [original]` on success; otherwise
 *   a `SplitOperationFailReason`.
 */
export function split(
  context: OperationContext,
  id: string,
  line: [Position, Position] | EdgeSplit
): OperationResult {
  return Array.isArray(line)
    ? splitAlongLine(context, id, line)
    : splitAtEdge(context, id, line.edge, line.distance);
}

function splitAlongLine(
  context: OperationContext,
  id: string,
  line: [Position, Position]
): OperationResult {
  const current = context.store.getById(id);
  if (!current) {
    return { ok: false, reason: 'not-found' };
  }
  if (current.geometry.type === 'Point') {
    return { ok: false, reason: 'not-splittable' };
  }

  const splitResult =
    current.geometry.type === 'LineString'
      ? splitLine(current, line[0], line[1])
      : splitPolygon(current, line[0], line[1]);
  if (splitResult.type === 'error') {
    return fail(context, id, splitResult.reason);
  }
  return commit(context, current, splitResult.features);
}

function splitAtEdge(
  context: OperationContext,
  id: string,
  edge: EdgeRef,
  distanceMeters: number
): OperationResult {
  const divided = computeEdgeBand(context, id, edge, distanceMeters);
  if (divided.type === 'argument') return { ok: false, reason: divided.reason };
  if (divided.type === 'geometry') return fail(context, id, divided.reason);
  return commit(context, divided.original, [divided.band, divided.rest]);
}

/** Validate both parts, then replace the original with them. */
function commit(
  context: OperationContext,
  current: LibreDrawFeature,
  parts: [LibreDrawFeature, LibreDrawFeature]
): OperationResult {
  const validatedA = tryValidateFeature(parts[0], context.round);
  const validatedB = tryValidateFeature(parts[1], context.round);
  if (!validatedA.valid || !validatedB.valid) {
    return fail(context, current.id, 'invalid-result');
  }
  const featureA = validatedA.feature;
  const featureB = validatedB.feature;

  context.store.remove(current.id);
  context.store.add(featureA);
  context.store.add(featureB);
  context.history.push(new SplitAction(current, featureA, featureB));
  context.events.emit('split', {
    originalFeature: cloneFeature(current),
    features: [cloneFeature(featureA), cloneFeature(featureB)],
  });

  return {
    ok: true,
    created: [cloneFeature(featureA), cloneFeature(featureB)],
    updated: [],
    deleted: [cloneFeature(current)],
  };
}

function fail(
  context: OperationContext,
  featureId: string,
  reason: SplitFailReason
): OperationResult {
  context.events.emit('splitfailed', { reason, featureId });
  return { ok: false, reason };
}
