import turfArea from '@turf/area';
import { earthRadius } from '@turf/helpers';
import type { LibreDrawFeature, PolygonGeometry, Position } from '../types/features';
import { AUTHALIC_RADIUS, authalicLatitude } from './ellipsoid';

/** Computes the area of a polygon in square meters. */
export type AreaMeasure = (geometry: PolygonGeometry) => number;

/**
 * Area on a sphere with the mean Earth radius (6,371,008.8 m), holes
 * subtracted (`@turf/area`).
 */
export const sphericalArea: AreaMeasure = (geometry) => turfArea(geometry);

/**
 * Area on the GRS80 ellipsoid, holes subtracted: the polygon is moved to the
 * sphere of equal area and measured there.
 */
export const ellipsoidalArea: AreaMeasure = (geometry) => {
  const coordinates = geometry.coordinates.map((ring) =>
    ring.map(([lng, lat]): Position => [lng, authalicLatitude(lat)])
  );
  return turfArea({ type: 'Polygon', coordinates }) * (AUTHALIC_RADIUS / earthRadius) ** 2;
};

/**
 * Area of a feature in square meters, or `undefined` when there is no
 * feature or it is not a Polygon. Whatever `measure` returns or throws
 * reaches the caller unchanged.
 */
export function featureArea(
  feature: LibreDrawFeature | undefined,
  measure: AreaMeasure
): number | undefined {
  if (feature?.geometry.type !== 'Polygon') return undefined;
  return measure(feature.geometry);
}
