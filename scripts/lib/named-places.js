// Hur långt är det till gatan, torget eller parken som en adress nämner?
// Används för att pröva om en adress och en position hör ihop.

import { nearestOnSegment, pointInRings } from "../../src/geo.js";
import { streetKey } from "./register-match.js";

/** @param {ReturnType<import("./city.js").loadBasemap>} layers */
export function namedPlaces(layers) {
  const byName = new Map();
  const add = (name, lines, rings) => {
    const key = streetKey(name);
    if (!key) return;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push({ lines, rings });
  };
  for (const s of layers.street) add(s.name, [s.coords], null);
  for (const a of [...layers.square, ...layers.park]) add(a.name, a.rings.map((r) => [...r, r[0], r[1]]), a.rings);

  /** @returns {number|null} meter, eller null när kartan inte känner till namnet */
  return function distanceToAddress(address, x, y) {
    const places = byName.get(streetKey((address || "").split(",")[0]));
    if (!places) return null;
    let min = Infinity;
    for (const { lines, rings } of places) {
      if (rings && pointInRings(x, y, rings)) return 0;
      for (const c of lines) for (let i = 2; i < c.length; i += 2) min = Math.min(min, nearestOnSegment(x, y, c[i - 2], c[i - 1], c[i], c[i + 1]).dist);
    }
    return min;
  };
}
