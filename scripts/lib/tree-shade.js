// Hur mycket av sommarsolen på en plats går genom trädkronor, och när?
//
// Kronans bredd är känd men inte trädets höjd, och sittplatsen är oftast gissad
// på några meter när. Det räcker för en andel per ställe (treeShade). Klockslag
// ges bara där svaret blir detsamma fast platsen och höjden varieras
// (leafSpans). Soltiderna ändras inte.

import { AZ_FROM, BINS, SEATED_HEIGHT_M } from "../../src/horizon.js";
import { LEAF_BINS, LEAF_STEP_DEG } from "../../src/leaf.js";
import { sunPath } from "../../src/sun.js";

export const TREE_REACH_M = 40;
const CROWN_BASE_M = 3; // under kronan går solen in
const MAX_HEIGHT_M = 28;
const DAYS = ["2026-06-20", "2026-08-20"];
const [FROM, TO] = [10 * 60, 21 * 60]; // när folk sitter ute

/** Uppskattad: 8 m krona ger ett 13 m högt träd. ±30 % ändrar snittet 12–17 %. */
export const treeHeight = (crown) => Math.min(MAX_HEIGHT_M, 3 + 1.3 * crown);

/**
 * Mellan vilka lutningar strålen från (px, py) går genom kronan, sedd som en
 * stående cylinder. null om den går bredvid.
 */
function crownSlopes(px, py, tree, ux, uy, height) {
  const r = tree.crown / 2;
  const dx = tree.x - px;
  const dy = tree.y - py;
  const along = dx * ux + dy * uy;
  const off = dx * uy - dy * ux;
  if (Math.abs(off) >= r) return null;
  const half = Math.sqrt(r * r - off * off);
  if (along + half <= 0) return null;
  // Under den lägre går solen in under kronan, över den högre går den över.
  return [(CROWN_BASE_M - SEATED_HEIGHT_M) / (along + half), (height - SEATED_HEIGHT_M) / Math.max(0, along - half)];
}

/** Skymmer kronan en sol med den här lutningen? */
export function crownBlocks(px, py, tree, ux, uy, slope) {
  const slopes = crownSlopes(px, py, tree, ux, uy, treeHeight(tree.crown));
  return slopes !== null && slope > slopes[0] && slope < slopes[1];
}

/**
 * @param {number[][]} points - var gästerna sitter, i meter
 * @param {Float32Array} horizon - husen, se src/horizon.js
 * @param {Array<{x: number, y: number, crown: number}>} trees - de i närheten
 * @returns {number} 0–100 procent av solen som husen släpper fram
 */
export function treeShade(points, horizon, trees) {
  if (!trees.length || !points.length) return 0;
  let sun = 0;
  let blocked = 0;
  for (const day of DAYS) {
    const path = sunPath(day);
    const step = 1440 / (path.length - 1);
    for (let i = Math.ceil(FROM / step); i * step <= TO; i++) {
      const { altitudeDeg, bearingDeg } = path[i];
      const bin = Math.floor(bearingDeg) - AZ_FROM;
      if (altitudeDeg <= 0 || bin < 0 || bin >= BINS || altitudeDeg <= horizon[bin]) continue;
      const a = (bearingDeg * Math.PI) / 180;
      const [ux, uy, slope] = [Math.sin(a), Math.cos(a), Math.tan((altitudeDeg * Math.PI) / 180)];
      for (const [px, py] of points) {
        sun++;
        if (trees.some((t) => crownBlocks(px, py, t, ux, uy, slope))) blocked++;
      }
    }
  }
  return sun ? Math.round((100 * blocked) / sun) : 0;
}

const HEIGHT_FACTORS = [0.7, 1, 1.3];
const AGREE = 0.8; // så stor del av gissningarna ska ge skugga
const TOP_DEG = 58; // högre når solen inte i Malmö

/**
 * På vilka solhöjder, i varje riktning, löv skymmer solen från nästan alla
 * tänkbara sittplatser och med nästan alla tänkbara trädhöjder.
 * @param {number[][]} points - tänkbara sittplatser, se likelySeats()
 * @returns {number[][]|null} [från, till] i grader per riktning, null om aldrig
 */
export function leafSpans(points, trees) {
  if (!trees.length || !points.length) return null;
  const needed = AGREE * points.length * HEIGHT_FACTORS.length;
  const spans = [];
  for (let bin = 0; bin < LEAF_BINS; bin++) {
    const a = ((AZ_FROM + (bin + 0.5) * LEAF_STEP_DEG) * Math.PI) / 180;
    const [ux, uy] = [Math.sin(a), Math.cos(a)];
    const votes = new Uint16Array(TOP_DEG + 2);
    for (const [px, py] of points) {
      for (const factor of HEIGHT_FACTORS) {
        const hit = new Uint8Array(TOP_DEG + 1);
        for (const t of trees) {
          const slopes = crownSlopes(px, py, t, ux, uy, treeHeight(t.crown) * factor);
          if (!slopes) continue;
          const [from, to] = slopes.map((s) => (Math.atan(s) * 180) / Math.PI);
          for (let deg = Math.max(1, Math.ceil(from)); deg <= Math.min(TOP_DEG, to); deg++) hit[deg] = 1;
        }
        for (let deg = 1; deg <= TOP_DEG; deg++) votes[deg] += hit[deg];
      }
    }
    // Den längsta sammanhängande biten. Sista rutan är alltid tom.
    let best = [0, 0];
    let from = 0;
    for (let deg = 1; deg < votes.length; deg++) {
      if (votes[deg] >= needed) from ||= deg;
      else if (from) {
        if (deg - 1 - from > best[1] - best[0] || !best[1]) best = [from, deg - 1];
        from = 0;
      }
    }
    spans.push(best);
  }
  return spans.some(([, to]) => to) ? spans : null;
}
