// Kurvan bakom tidsreglaget: hur många av ställena som har sol, över dagen.

import { sunTimes } from "./sun.js";

const STEP = 10;
const W = 1000;
const H = 100;

/** Reglagets spann: soluppgång till solnedgång, med en stunds marginal. */
export function sliderRange(day) {
  const sun = sunTimes(day);
  return { from: Math.floor((sun.from - 20) / 30) * 30, to: Math.ceil((sun.to + 20) / 30) * 30 };
}

/**
 * @param {number[][][]} lists - soltiderna för varje ställe
 * @returns {string} SVG-bana för en fylld kurva i en 1000×100-låda
 */
export function curvePath(lists, range) {
  const n = Math.round((range.to - range.from) / STEP) + 1;
  // Räkna på/av-händelser i stället för att fråga varje ställe vid varje steg.
  const delta = new Int32Array(n + 1);
  for (const intervals of lists) {
    for (const [a, b] of intervals) {
      delta[Math.max(0, Math.ceil((a - range.from) / STEP))]++;
      delta[Math.min(n, Math.ceil((b - range.from) / STEP))]--;
    }
  }
  const total = Math.max(1, lists.length);
  let sum = 0;
  let d = `M0 ${H}`;
  for (let i = 0; i < n; i++) {
    sum += delta[i];
    d += `L${((i / (n - 1)) * W).toFixed(1)} ${(H - (sum / total) * (H - 4)).toFixed(1)}`;
  }
  return `${d}L${W} ${H}Z`;
}

/** Molnen timme för timme, som tonade rutor längst ned i kurvan. */
export function cloudBand(range, clearPercentAt) {
  const out = [];
  for (let m = range.from; m < range.to; m += 60) {
    const clear = clearPercentAt(m + 30);
    if (clear === null) continue;
    const x = ((m - range.from) / (range.to - range.from)) * W;
    const w = (Math.min(60, range.to - m) / (range.to - range.from)) * W;
    out.push({ x, w, opacity: ((100 - clear) / 100) * 0.85 });
  }
  return out;
}
