// SunCalc 1.9.0, (c) Vladimir Agafonkin, BSD-2-Clause. https://github.com/mourner/suncalc
// Bara getPosition() och det den behöver, som ES-modul.
const { PI, sin, cos, tan, asin, atan2: atan } = Math;
const rad = PI / 180;
const dayMs = 1000 * 60 * 60 * 24;
const J1970 = 2440588;
const J2000 = 2451545;
const e = rad * 23.4397; // jordaxelns lutning

const toDays = (date) => date.valueOf() / dayMs - 0.5 + J1970 - J2000;
const rightAscension = (l, b) => atan(sin(l) * cos(e) - tan(b) * sin(e), cos(l));
const declination = (l, b) => asin(sin(b) * cos(e) + cos(b) * sin(e) * sin(l));
const azimuth = (H, phi, dec) => atan(sin(H), cos(H) * sin(phi) - tan(dec) * cos(phi));
const altitude = (H, phi, dec) => asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(H));
const siderealTime = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;
const solarMeanAnomaly = (d) => rad * (357.5291 + 0.98560028 * d);

function eclipticLongitude(M) {
  const C = rad * (1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M));
  return M + C + rad * 102.9372 + PI;
}

/** @returns {{azimuth: number, altitude: number}} radianer, azimut från söder mot väster */
export function getPosition(date, lat, lng) {
  const lw = rad * -lng;
  const phi = rad * lat;
  const d = toDays(date);
  const L = eclipticLongitude(solarMeanAnomaly(d));
  const dec = declination(L, 0);
  const H = siderealTime(d, lw) - rightAscension(L, 0);
  return { azimuth: azimuth(H, phi, dec), altitude: altitude(H, phi, dec) };
}
