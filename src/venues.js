// Laddar data/app/venues.json. Formatet skrivs av scripts/build-app-data.js.

import { toMeters } from "./geo.js";
import { decodeHorizon } from "./horizon.js";
import { sideLabels } from "./labels.js";
import { decodeLeaf } from "./leaf.js";

/**
 * @typedef {{
 *   id: string, key: string, name: string, type: string|null,
 *   lon: number, lat: number,        // stället enligt kartdatan
 *   seat: number[],                  // [lon, lat] där gästerna antas sitta
 *   x: number, y: number,            // samma plats i meter (geo.js)
 *   source: "yta"|"ute"|"fasad"|"osaker",
 *   facing?: number, street?: string, address?: string,
 *   alcohol?: "yes"|"no", alcoholSource?: "osm"|"register",
 *   outdoorSource?: "osm"|"register"|"lista",
 *   indoorPermit?: boolean,          // har serveringstillstånd, men inte för uteservering
 *   hours?: number[][][], website?: string, treeShade?: number, roof?: boolean, unverified?: boolean,
 *   sides: Side[],                   // minst en; den första är bästa gissningen
 * }} Venue
 * @typedef {{x: number, y: number, label: string|null, horizon: Uint8Array, leaf: Uint8Array|null}} Side
 *   En sida av huset där serveringen kan ligga. label är null när det bara finns en.
 *   leaf: när löv troligen skymmer solen (leaf.js).
 */

/** @returns {Venue[]} */
export function decodeVenues(raw) {
  return raw.venues.map((v) => {
    const { horizon, leaf, ...venue } = v;
    const all = [v, ...(v.sides ?? [])];
    const labels = all.length > 1 ? sideLabels(all) : [null];
    const sides = all.map((s, i) => {
      const [x, y] = toMeters(s.seat[0], s.seat[1]);
      return { x, y, label: labels[i], horizon: decodeHorizon(s.horizon), leaf: s.leaf ? decodeLeaf(s.leaf) : null };
    });
    return { ...venue, key: v.id.replace("/", "_"), x: sides[0].x, y: sides[0].y, sides };
  });
}

export async function loadVenues() {
  const res = await fetch("data/app/venues.json");
  if (!res.ok) throw new Error(`Kunde inte hämta ställena (HTTP ${res.status})`);
  return decodeVenues(await res.json());
}
