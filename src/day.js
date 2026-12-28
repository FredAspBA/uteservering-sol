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

/**
 * Tiderna då minst `atLeast` av sidorna har sol. 1 ger "sol någonstans",
 * antalet sidor ger "sol överallt".
 * @param {number[][][]} lists - soltiderna för varje sida
 */
export function overlap(lists, atLeast) {
  const events = lists.flatMap((list) => list.flatMap(([a, b]) => [[a, 1], [b, -1]])).sort((p, q) => p[0] - q[0] || q[1] - p[1]);
  const out = [];
  let count = 0;
  for (const [minute, change] of events) {
    const before = count;
    count += change;
    if (before < atLeast && count >= atLeast) out.push([minute, null]);
    else if (before >= atLeast && count < atLeast) out.at(-1)[1] = minute;
  }
  return out.filter(([a, b]) => b > a);
}

/** Tiderna i `list` som inte täcks av `cut`. Båda i tidsordning. */
export function without(list, cut) {
  return list.flatMap(([a, b]) => {
    const out = [];
    let from = a;
    for (const [c, d] of cut) {
      if (d <= from || c >= b) continue;
      if (c > from) out.push([from, c]);
      from = d;
    }
    return from < b ? [...out, [from, b]] : out;
  });
}

/**
 * När det finns sol någonstans, men löv troligen skymmer den på varje sida som
 * har den.
 * @param {number[][][]} suns - soltiderna för varje sida
 * @param {number[][][]} leaves - lövtiderna för varje sida
 */
export function leafyWherever(suns, leaves) {
  if (!leaves.some((l) => l.length)) return [];
  return without(overlap(suns, 1), overlap(suns.map((sun, i) => without(sun, leaves[i])), 1));
}

/**
 * Till när skymmer löv troligen solen? null om de inte gör det nu. Aldrig längre
 * än soltiden kortet visar: olika sidor av huset kan tappa solen olika tider.
 */
export function leafUntil(leaves, minutes, moment) {
  const now = leaves.find(([a, b]) => minutes >= a && minutes < b);
  return now && moment.status === "sun" ? Math.min(now[1], moment.until) : null;
}

/**
 * Läget för ett ställe där serveringen kan ligga på flera sidor av huset.
 *
 * "sun" betyder sol på minst en sida; `part` säger att det inte gäller alla.
 * until: när den första sidan tappar solen, eller vid `part` den sista.
 * stay:  minuter tills dess, 0 när det inte är sol.
 * next:  den tidigaste soltiden, och `nextSide` vilken sida den gäller.
 * left:  snittet, eftersom ingen vet vilken sida som är den rätta.
 *
 * @param {number[][][]} lists - soltiderna för varje sida
 * @returns {ReturnType<typeof momentIn> & {part: boolean, nextSide: number, sides: ReturnType<typeof momentIn>[]}}
 */
export function momentOf(lists, sun, minutes) {
  const sides = lists.map((list) => momentIn(list, sun, minutes));
  const left = Math.round(sides.reduce((sum, m) => sum + m.left, 0) / sides.length);
  const sunny = sides.filter((m) => m.status === "sun");
  if (sunny.length) {
    const part = sunny.length < sides.length;
    const until = Math[part ? "max" : "min"](...sunny.map((m) => m.until));
    return { status: "sun", until, stay: until - minutes, next: null, left, part, nextSide: -1, sides };
  }
  let nextSide = -1;
  sides.forEach(({ next }, i) => {
    const best = sides[nextSide]?.next;
    if (next && (!best || next[0] < best[0] || (next[0] === best[0] && next[1] > best[1]))) nextSide = i;
  });
  return { status: sides[0].status, until: null, stay: 0, next: sides[nextSide]?.next ?? null, left, part: false, nextSide, sides };
}

/** Har träden löv? Ungefär maj till och med oktober i Malmö. */
export function hasLeaves(day) {
  const month = Number(day.slice(5, 7));
  return month >= 5 && month <= 10;
}
