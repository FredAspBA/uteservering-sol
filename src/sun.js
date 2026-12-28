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

/**
 * Solens väg ett dygn: en position var femte minut (289 st, båda midnatt med).
 * Räknas från klockan tolv, så att plats i listan = klockslag även de två dagar
 * om året då klockan ställs om (på natten, när solen ändå är nere).
 */
export function sunPath(day) {
  let path = paths.get(day);
  if (!path) {
    const start = malmoDate(day, 720).getTime() - 720 * 60000;
    path = Array.from({ length: 1440 / PATH_STEP + 1 }, (_, i) => sunAt(new Date(start + i * PATH_STEP * 60000)));
    if (paths.size > 30) paths.clear();
    paths.set(day, path);
  }
  return path;
}

// Upp- och nedgång som i almanackan: solskivans överkant vid horisonten, med
// ljusets brytning inräknad.
const RISE_ALTITUDE_DEG = -0.833;

/** Solens upp- och nedgång i minuter från midnatt. */
export function sunTimes(day) {
  const path = sunPath(day);
  const above = (s) => s.altitudeDeg > RISE_ALTITUDE_DEG;
  const crossing = (i) => {
    const [a, b] = [path[i - 1].altitudeDeg, path[i].altitudeDeg];
    return Math.round((i - 1 + (RISE_ALTITUDE_DEG - a) / (b - a)) * PATH_STEP);
  };
  return { from: crossing(path.findIndex(above)), to: crossing(path.findLastIndex(above) + 1) };
}
