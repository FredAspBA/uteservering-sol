// Trädens löv: på vilka höjder över horisonten, i varje riktning, solen
// TROLIGEN går genom en trädkrona. Räknas vid databygget
// (scripts/lib/tree-shade.js) och bara där svaret håller även om sittplatsen
// eller trädhöjden är lite fel. Allt annat får nöja sig med en andel per ställe.

import { AZ_FROM, AZ_TO } from "./horizon.js";

export const LEAF_STEP_DEG = 4; // cirka tio minuter mitt på dagen, en kvart på kvällen
export const LEAF_BINS = (AZ_TO - AZ_FROM) / LEAF_STEP_DEG;

/** @param {number[][]} spans - [från, till] i hela grader per riktning, [0, 0] = inget */
export const encodeLeaf = (spans) => btoa(String.fromCharCode(...spans.flat()));

/** @returns {Uint8Array} två byte per riktning */
export const decodeLeaf = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Skymmer löv troligen solen? */
export function leafAt(leaf, { altitudeDeg, bearingDeg }) {
  const bin = Math.floor((bearingDeg - AZ_FROM) / LEAF_STEP_DEG);
  if (bin < 0 || bin >= LEAF_BINS) return false;
  return leaf[2 * bin + 1] > 0 && altitudeDeg >= leaf[2 * bin] && altitudeDeg <= leaf[2 * bin + 1];
}
