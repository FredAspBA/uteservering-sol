// Laddar data/app/venues.json. Formatet skrivs av scripts/build-app-data.js.

import { toMeters } from "./geo.js";
import { decodeHorizon } from "./horizon.js";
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
 *   hours?: number[][][], website?: string, treeShade?: number, roof?: boolean, unverified?: boolean,
 *   horizon: Uint8Array,
 *   leaf: Uint8Array|null,           // när löv troligen skymmer solen (leaf.js)
 * }} Venue
 */

/** @returns {Venue[]} */
export function decodeVenues(raw) {
  return raw.venues.map((v) => {
    const [x, y] = toMeters(v.seat[0], v.seat[1]);
    return { ...v, key: v.id.replace("/", "_"), x, y, horizon: decodeHorizon(v.horizon), leaf: v.leaf ? decodeLeaf(v.leaf) : null };
  });
}

export async function loadVenues() {
  const res = await fetch("data/app/venues.json");
  if (!res.ok) throw new Error(`Kunde inte hämta ställena (HTTP ${res.status})`);
  return decodeVenues(await res.json());
}
