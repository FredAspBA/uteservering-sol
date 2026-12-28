// En dag på en uteservering: när solen kommer, försvinner och kommer tillbaka.

import { statusAt } from "./horizon.js";
import { leafAt } from "./leaf.js";
import { PATH_STEP, sunPath } from "./sun.js";

// Kortare glimtar än så är brus i modellen, inte något att planera efter.
const SUN = { gap: 10, min: 10 };
// Lövtiderna är ungefärliga. Ett kort glapp mellan två kronor är inget löfte.
const LEAF = { gap: 30, min: 30 };

/** Tiderna då `test(sol, minut)` är sant, utom avbrott kortare än `gap` och tider kortare än `min`. */
function intervalsWhere(day, test, { gap, min }) {
  const path = sunPath(day);
  const raw = [];
  let from = null;
  for (let i = 0; i < path.length; i++) {
    const hit = test(path[i], i * PATH_STEP);
    if (hit && from === null) from = i * PATH_STEP;
    if (!hit && from !== null) {
      raw.push([from, i * PATH_STEP]);
      from = null;
    }
  }
  if (from !== null) raw.push([from, (path.length - 1) * PATH_STEP]);
  const out = [];
  for (const iv of raw) {
    const prev = out.at(-1);
    if (prev && iv[0] - prev[1] < gap) prev[1] = iv[1];
    else out.push(iv);
  }
  return out.filter(([a, b]) => b - a >= min);
}

/**
 * Soltiderna ett dygn, som [från, till] i minuter från midnatt.
 * Avbrott kortare än tio minuter (en skorsten, ett smalt hus) räknas inte.
 * @param {Uint8Array} horizon
 * @returns {number[][]}
 */
export const sunIntervals = (horizon, day) => intervalsWhere(day, (sun) => statusAt(horizon, sun) === "sun", SUN);

/**
 * När under soltiderna löv troligen skymmer solen. Tomt när träden är kala.
 * @param {Uint8Array|null} leaf - se src/leaf.js
 * @param {number[][]} intervals - soltiderna samma dag
 */
export function leafIntervals(leaf, intervals, day) {
  if (!leaf || !hasLeaves(day)) return [];
  return intervals.flatMap(([a, b]) => intervalsWhere(day, (sun, m) => m >= a && m < b && leafAt(leaf, sun), LEAF));
}

/**
 * Läget vid en viss minut.
 * @returns {{status: "sun"|"shade"|"night", until: number|null, stay: number, next: number[]|null, left: number}}
 *   until: när solen försvinner (bara vid "sun")
 *   stay:  minuter tills dess, 0 när det inte är sol
 *   next:  nästa soltid [från, till] samma dag (bara när det inte är sol)
 *   left:  soltid kvar i dag, i minuter
 */
export function momentIn(intervals, sun, minutes) {
  const current = intervals.find(([a, b]) => minutes >= a && minutes < b);
  const left = intervals.reduce((sum, [a, b]) => sum + Math.max(0, b - Math.max(a, minutes)), 0);
  if (current) return { status: "sun", until: current[1], stay: current[1] - minutes, next: null, left };
  const next = intervals.find(([a]) => a > minutes) ?? null;
  return { status: sun.altitudeDeg <= 0 ? "night" : "shade", until: null, stay: 0, next, left };
}

/** Har träden löv? Ungefär maj till och med oktober i Malmö. */
export function hasLeaves(day) {
  const month = Number(day.slice(5, 7));
  return month >= 5 && month <= 10;
}
