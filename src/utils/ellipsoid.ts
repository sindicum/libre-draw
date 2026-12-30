/** GRS80 semi-major axis in meters. */
const SEMI_MAJOR_AXIS = 6378137;
/** GRS80 first eccentricity squared. */
const ECCENTRICITY_SQUARED = 0.00669438002290079;

const DEG_TO_RAD = Math.PI / 180;

const ECCENTRICITY = Math.sqrt(ECCENTRICITY_SQUARED);

/**
 * Area from the equator to a latitude, per radian of longitude, in units of
 * half the squared semi-major axis.
 */
function equalAreaTerm(sinLatitude: number): number {
  const es = ECCENTRICITY * sinLatitude;
  return (1 - ECCENTRICITY_SQUARED) * (sinLatitude / (1 - es * es) + Math.atanh(es) / ECCENTRICITY);
}

const EQUAL_AREA_TERM_AT_POLE = equalAreaTerm(1);

/** Radius in meters of the sphere with the same surface area as GRS80. */
export const AUTHALIC_RADIUS = SEMI_MAJOR_AXIS * Math.sqrt(EQUAL_AREA_TERM_AT_POLE / 2);

/**
 * Authalic latitude, in degrees: the latitude on the sphere of
 * {@link AUTHALIC_RADIUS} that keeps areas equal to those on the ellipsoid.
 */
export function authalicLatitude(latitude: number): number {
  const ratio = equalAreaTerm(Math.sin(latitude * DEG_TO_RAD)) / EQUAL_AREA_TERM_AT_POLE;
  return Math.asin(Math.max(-1, Math.min(1, ratio))) / DEG_TO_RAD;
}

/**
 * Ground length in meters of one degree of longitude and one degree of
 * latitude at a latitude, on the GRS80 ellipsoid (WGS84 differs by less
 * than 0.1 mm over a degree).
 *
 * Exact at that latitude only, so use the middle latitude of the shape
 * being measured.
 */
export function metersPerDegree(latitude: number): { lng: number; lat: number } {
  const phi = latitude * DEG_TO_RAD;
  const w = 1 - ECCENTRICITY_SQUARED * Math.sin(phi) ** 2;
  const primeVerticalRadius = SEMI_MAJOR_AXIS / Math.sqrt(w);
  const meridianRadius = (SEMI_MAJOR_AXIS * (1 - ECCENTRICITY_SQUARED)) / w ** 1.5;
  return {
    lng: primeVerticalRadius * Math.cos(phi) * DEG_TO_RAD,
    lat: meridianRadius * DEG_TO_RAD,
  };
}
