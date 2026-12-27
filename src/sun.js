// Solens läge över Malmö.

import { getPosition } from "./vendor/suncalc.js";
import { malmoDate } from "./clock.js";

const LAT = 55.6;
const LON = 13.0;
const DEG = 180 / Math.PI;

/**
 * Solhöjd och bäring (0 = norr, 90 = öster). En punkt räcker för hela stan:
 * skillnaden mellan Limhamn och Värnhem är under 0,1°.
 * @returns {{altitudeDeg: number, bearingDeg: number}}
 */
export function sunAt(date) {
  const p = getPosition(date, LAT, LON);
  return { altitudeDeg: p.altitude * DEG, bearingDeg: (p.azimuth * DEG + 540) % 360 };
}

export const PATH_STEP = 5; // minuter
const paths = new Map();

/** Solens väg ett dygn: en position var femte minut (289 st, båda midnatt med). */
export function sunPath(day) {
  let path = paths.get(day);
  if (!path) {
    const start = malmoDate(day, 0).getTime();
    path = Array.from({ length: 1440 / PATH_STEP + 1 }, (_, i) => sunAt(new Date(start + i * PATH_STEP * 60000)));
    if (paths.size > 30) paths.clear();
    paths.set(day, path);
  }
  return path;
}

/** Solens upp- och nedgång i minuter från midnatt (geometrisk horisont). */
export function daylight(day) {
  const path = sunPath(day);
  const first = path.findIndex((s) => s.altitudeDeg > 0);
  if (first < 0) return null;
  const last = path.findLastIndex((s) => s.altitudeDeg > 0);
  return { from: first * PATH_STEP, to: last * PATH_STEP };
}
