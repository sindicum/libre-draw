/** GRS80 semi-major axis in meters. */
const SEMI_MAJOR_AXIS = 6378137;
/** GRS80 first eccentricity squared. */
const ECCENTRICITY_SQUARED = 0.00669438002290079;

const DEG_TO_RAD = Math.PI / 180;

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
