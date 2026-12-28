// Hur mycket av sommarsolen på en plats går genom trädkronor?
//
// Staden mäter kronans bredd men inte trädets höjd, och sittplatsen är oftast
// gissad på några meter när. Det räcker inte för att säga VILKA minuter ett
// träd skymmer, men väl om det rör sig om en liten del av solen eller nästan
// all. Därför blir svaret en andel per ställe, inte en ändring av soltiderna.

import { AZ_FROM, BINS, SEATED_HEIGHT_M } from "../../src/horizon.js";
import { sunPath } from "../../src/sun.js";

export const TREE_REACH_M = 40;
const CROWN_BASE_M = 3; // under kronan går solen in
const MAX_HEIGHT_M = 28;
const DAYS = ["2026-06-20", "2026-08-20"];
const [FROM, TO] = [10 * 60, 21 * 60]; // när folk sitter ute

/** Uppskattad: 8 m krona ger ett 13 m högt träd. ±30 % ändrar snittet 12–17 %. */
export const treeHeight = (crown) => Math.min(MAX_HEIGHT_M, 3 + 1.3 * crown);

/** Skär strålen från (px, py) mot solen kronan, sedd som en stående cylinder? */
export function crownBlocks(px, py, tree, ux, uy, slope) {
  const r = tree.crown / 2;
  const dx = tree.x - px;
  const dy = tree.y - py;
  const along = dx * ux + dy * uy;
  const off = dx * uy - dy * ux;
  if (Math.abs(off) >= r) return false;
  const half = Math.sqrt(r * r - off * off);
  if (along + half <= 0) return false;
  const enters = SEATED_HEIGHT_M + Math.max(0, along - half) * slope;
  const leaves = SEATED_HEIGHT_M + (along + half) * slope;
  return enters < treeHeight(tree.crown) && leaves > CROWN_BASE_M;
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
