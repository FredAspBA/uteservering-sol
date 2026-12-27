// Laddar data/app/city.json (byggnader, gator, vatten, parker) till plana
// ringar i meter. Formatet skrivs av scripts/build-app-data.js.

import { buildGrid, ringsBbox } from "./geo.js";

function unpack(packed, unit = 10) {
  const out = new Float32Array(packed.length);
  let x = 0;
  let y = 0;
  for (let i = 0; i < packed.length; i += 2) {
    x += packed[i];
    y += packed[i + 1];
    out[i] = x / unit;
    out[i + 1] = y / unit;
  }
  return out;
}

const area = (rings) => {
  const r = rings.map((p) => unpack(p));
  return { rings: r, bbox: ringsBbox(r) };
};

/**
 * @typedef {{rings: Float32Array[], bbox: number[], height: number, name: string|null, street: string|null}} Building
 * @typedef {{
 *   buildings: ReturnType<typeof buildGrid>,
 *   streets: ReturnType<typeof buildGrid>,
 *   sea: Float32Array[], water: Array, parks: Array, beaches: Array, squares: Array, seatings: Array,
 *   trees: Float32Array, labels: Array<{name: string, x: number, y: number}>,
 * }} City
 *   Varje yta är {rings, bbox}; varje gata {class: 1–5, name, coords, bbox}
 *   där 1 är störst, 4 gågata och 5 namngivet gångstråk. Allt i meter, x
 *   österut och y norrut (se geo.js).
 */

/** @returns {City} */
export function decodeCity(raw) {
  const nameOf = (i) => (i < 0 ? null : raw.names[i]);
  const areas = (list) => list.map(area);
  return {
    buildings: buildGrid(
      raw.buildings.map(([h, name, street, ...rings]) => ({ ...area(rings), height: h / 10, name: nameOf(name), street: nameOf(street) }))
    ),
    streets: buildGrid(
      raw.streets.map(([cls, name, packed]) => {
        const coords = unpack(packed);
        return { class: cls, name: nameOf(name), coords, bbox: ringsBbox([coords]) };
      }),
      200
    ),
    sea: raw.sea.map((r) => unpack(r, 1)),
    water: areas(raw.water),
    parks: areas(raw.parks),
    beaches: areas(raw.beaches),
    squares: areas(raw.squares),
    seatings: areas(raw.seatings),
    trees: unpack(raw.trees, 1),
    labels: raw.labels.map(([name, x, y]) => ({ name, x, y })),
  };
}

let promise = null;
/** Hämtas en gång. Kastar inte om data saknas — listan fungerar ändå. */
export function loadCity() {
  promise ??= fetch("data/app/city.json")
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then(decodeCity)
    .catch((err) => {
      console.warn("Kartan kunde inte laddas:", err);
      promise = null;
      return null;
    });
  return promise;
}
