// Horisontprofiler: hur högt byggnaderna når upp på himlen, sett från en
// uteservering, i varje väderstreck.
//
// Byggnader flyttar sig inte. Profilen räknas därför EN gång per ställe,
// vid databygget (scripts/build-app-data.js), och skickas färdig till
// webbläsaren. Sol eller skugga vid en viss tid blir då ett uppslag: står
// solen högre än profilen i solens riktning? Det gör att appen kan svara
// för alla ställen, alla tider på dygnet, på några millisekunder — och
// därmed också säga NÄR solen försvinner, inte bara om den är där nu.

import { pointInRings } from "./geo.js";

// Solen når i Malmö aldrig utanför 44–316° när den är uppe (sommar-
// solståndet). Bäringar utanför 40–320 sparas därför inte.
export const AZ_FROM = 40;
export const AZ_TO = 320;
export const BINS = AZ_TO - AZ_FROM; // en per grad
export const ANGLE_UNIT_DEG = 0.25; // 0–63,75° i en byte; solen når max 57,9°

// Så långt bort en byggnad räknas. Ett 100 m högt hus ger skugga på 2 km
// först när solen står under 3°.
export const MAX_DISTANCE_M = 2000;

// Solen ska nå den som sitter, inte marken.
export const SEATED_HEIGHT_M = 1;

const DEG = 180 / Math.PI;

/**
 * Horisonten från en enda punkt, som vinkel i grader per bäring.
 *
 * Går igenom väggarna i stället för att skjuta strålar: varje vägg täcker
 * ett intervall av bäringar, och bara de bäringarna behöver räknas.
 *
 * @param {number} px
 * @param {number} py
 * @param {Array<{rings: number[][], height: number, bbox: number[]}>} buildings
 * @returns {Float32Array} BINS värden
 */
export function horizonFromPoint(px, py, buildings) {
  const out = new Float32Array(BINS);
  for (const b of buildings) {
    const h = b.height - SEATED_HEIGHT_M;
    if (h <= 0) continue;
    for (const r of b.rings) {
      const n = r.length;
      for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
        markWall(out, r[j] - px, r[j + 1] - py, r[i] - px, r[i + 1] - py, h);
      }
    }
  }
  return out;
}

function markWall(out, ax, ay, bx, by, h) {
  // Bäring från norr, medurs.
  let a1 = Math.atan2(ax, ay) * DEG;
  let a2 = Math.atan2(bx, by) * DEG;
  let span = a2 - a1;
  if (span > 180) span -= 360;
  else if (span < -180) span += 360;
  if (span < 0) {
    a1 = a2;
    span = -span;
  }
  if (a1 < 0) a1 += 360;
  // Väggens linje: n·p = d. Avståndet längs bäringen θ är d / (n·u(θ)).
  const ex = bx - ax;
  const ey = by - ay;
  const cross = ax * ey - ay * ex;
  if (cross === 0) return;
  const last = Math.floor(a1 + span);
  for (let deg = Math.ceil(a1); deg <= last; deg++) {
    const bin = (deg % 360) - AZ_FROM;
    if (bin < 0 || bin >= BINS) continue;
    const th = deg / DEG;
    const denom = Math.sin(th) * ey - Math.cos(th) * ex;
    if (denom === 0) continue;
    const dist = cross / denom;
    if (!(dist > 0) || dist > MAX_DISTANCE_M) continue;
    const angle = Math.atan2(h, dist) * DEG;
    if (angle > out[bin]) out[bin] = angle;
  }
}

/**
 * Punkterna som får representera ett ställe: mitten av uteserveringen och
 * fyra meter åt vardera hållet längs fasaden. Punkter som hamnar inne i ett
 * hus räknas bort.
 */
export function samplePoints(seat, facingDeg, buildings) {
  const points = [[seat[0], seat[1]]];
  if (facingDeg == null) return points;
  const along = ((facingDeg + 90) * Math.PI) / 180;
  for (const d of [-4, 4]) {
    const x = seat[0] + Math.sin(along) * d;
    const y = seat[1] + Math.cos(along) * d;
    if (!buildings.some((b) => pointInRings(x, y, b.rings))) points.push([x, y]);
  }
  return points;
}

/**
 * Medianen av punkternas horisonter. Vid varje bäring betyder "solen står
 * över medianen" att minst hälften av punkterna har sol, så ett smalt
 * släpp mellan två hus räcker inte för att hela stället ska kallas soligt.
 */
export function medianHorizon(horizons) {
  if (horizons.length === 1) return horizons[0];
  const out = new Float32Array(BINS);
  for (let i = 0; i < BINS; i++) {
    const v = horizons.map((h) => h[i]).sort((a, b) => a - b);
    const m = v.length >> 1;
    out[i] = v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  }
  return out;
}

export function encodeHorizon(angles) {
  const bytes = new Uint8Array(BINS);
  for (let i = 0; i < BINS; i++) bytes[i] = Math.min(255, Math.round(angles[i] / ANGLE_UNIT_DEG));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function decodeHorizon(text) {
  const s = atob(text);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

/** Horisontens höjd (grader) i en riktning, ur en avkodad profil. */
export function horizonAt(bytes, bearingDeg) {
  const bin = Math.round(bearingDeg) - AZ_FROM;
  if (bin < 0 || bin >= BINS) return 0;
  return bytes[bin] * ANGLE_UNIT_DEG;
}

/** @returns {"night"|"sun"|"shade"} */
export function statusAt(bytes, sun) {
  if (sun.altitudeDeg <= 0) return "night";
  return sun.altitudeDeg > horizonAt(bytes, sun.bearingDeg) ? "sun" : "shade";
}

/**
 * Vilket hus skymmer solen? Räknas bara när någon öppnar ett ställe, så här
 * räcker en enkel stråle.
 *
 * @returns {{building: object, distance: number, requiredHeight: number} | null}
 *   det hus som når högst på himlen i solens riktning, eller null om inget
 *   når över solen.
 */
export function findBlocker(px, py, sun, grid) {
  if (sun.altitudeDeg <= 0) return null;
  const th = sun.bearingDeg / DEG;
  const ux = Math.sin(th);
  const uy = Math.cos(th);
  const tan = Math.tan(sun.altitudeDeg / DEG);
  let best = null;
  let bestAngle = 0;
  const STEP = 200;
  for (let from = 0; from < MAX_DISTANCE_M; from += STEP) {
    const x0 = px + ux * from;
    const y0 = py + uy * from;
    const x1 = px + ux * (from + STEP);
    const y1 = py + uy * (from + STEP);
    const near = grid.query(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
    for (const b of near) {
      const h = b.height - SEATED_HEIGHT_M;
      if (h <= from * tan) continue;
      const dist = rayDistance(px, py, ux, uy, b.rings);
      if (dist === null || dist > MAX_DISTANCE_M || h <= dist * tan) continue;
      const angle = h / dist;
      if (angle > bestAngle) {
        bestAngle = angle;
        best = { building: b, distance: dist, requiredHeight: dist * tan + SEATED_HEIGHT_M };
      }
    }
  }
  return best;
}

function rayDistance(px, py, ux, uy, rings) {
  let min = null;
  for (const r of rings) {
    const n = r.length;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      const ax = r[j] - px;
      const ay = r[j + 1] - py;
      const ex = r[i] - r[j];
      const ey = r[i + 1] - r[j + 1];
      const denom = ux * ey - uy * ex;
      if (denom === 0) continue;
      const t = (ax * ey - ay * ex) / denom;
      const s = (ax * uy - ay * ux) / denom;
      if (t > 0 && s >= 0 && s <= 1 && (min === null || t < min)) min = t;
    }
  }
  return min;
}
