// Shared building post-processing: which tags to keep, and the
// simplify+buffer treatment applied to every building's geometry.
//
// Used by BOTH data-fetch paths (scripts/fetch-data.js via Overpass, and
// scripts/fetch-data-geofabrik.js via Geofabrik+osmium) so the two can
// never quietly drift apart in what a "building" looks like once it lands
// in data/buildings.geojson. If this changes, both paths change with it.

import * as turf from "@turf/turf";

// Only these OSM tags are ever read by src/shadow.js (height resolution)
// or the popup UI (blocker name) — everything else (wikidata, source,
// ref:*, ...) is dead weight once shipped to the browser. Across ~20k
// buildings, dropping unused tags is most of the payload-size win.
//
// The roof:*/est_height/min_height group is kept because ~80% of Malmo's
// buildings carry no height or building:levels at all, so any additional
// real signal beats the estimated fallback in shadow.js. They cost very
// little: only a small minority of buildings have them tagged.
export const BUILDING_PROPS_TO_KEEP = [
  "height",
  "building:levels",
  "building",
  "name",
  "addr:street",
  "roof:levels",
  "roof:height",
  "roof:shape",
  "est_height",
  "min_height",
  "building:min_level",
];

// Douglas-Peucker tolerance in degrees (~0.9m at Malmo's latitude). Building
// footprints have far more vertices (bay windows, rounded corners) than the
// coarse shadow raycast needs; simplifying shrinks both file size and the
// per-building turf.lineIntersect() cost in the browser.
export const SIMPLIFY_TOLERANCE_DEG = 0.000008;

// Must match FOOTPRINT_BUFFER_METERS' consumer assumption in src/shadow.js
// (buildings arrive pre-buffered). Buffering here instead of there means the
// ~500-1000ms-per-building turf.buffer() cost runs once when the data is
// (re)generated, not in every visitor's browser on every first page load.
export const FOOTPRINT_BUFFER_METERS = 0.5;

// Koordinatprecision i den skrivna filen. turf.buffer() nedan räknar i
// float64 och JSON.stringify skriver ut dem i sin helhet — uppmätt upp
// till 15 decimaler, alltså sub-nanometerprecision på en geometri som
// ändå är buffrad med 0,5 m och förenklad med ~0,9 m tolerans. Det är
// ren utfyllnad: varje siffra bortom buffringens egen marginal beskriver
// bara brus från flyttalsaritmetiken.
//
// 6 decimaler är ~0,1 m vid Malmös latitud — fem gånger finare än
// buffringen, och långt under brusnivån i en skuggmodell där ~80 % av
// byggnadshöjderna är gissade (se src/shadow.js resolveBuildingHeights).
//
// Uppmätt effekt på data/buildings.geojson: 10,18 -> 7,29 MB rå, och
// 2,43 -> 1,08 MB gzippad (-56 %). Gzip-siffran är den som betyder något:
// det är vad GitHub Pages faktiskt skickar över nätet, och nedladdningen
// — inte beräkningen — dominerar kall laddning (beräkningskedjan mättes
// till ~288 ms totalt, se PLAN-datakvalitet.md).
//
// Verifierat att det är säkert: sol/skugga-status för alla 1200 terrasser
// över sex tidpunkter ändras i 8 av 7200 fall (0,11 %), uteslutande där
// strålen nuddar en byggnadskant — samma gränsfall som redan skiftar av
// höjdgissningarna.
//
// Bonus för repo-storleken (PLAN-datakvalitet.md, fas 3): avrundade
// koordinater är stabila mellan körningar, så samma indata inte längre kan
// ge byte-skillnader enbart från flyttalsbrus i buffringen — vilket är
// precis vad "en feature per rad" förutsätter för att diffen ska hålla.
export const COORD_DECIMALS = 6;

/** Avrundar varje tal i en GeoJSON-koordinatstruktur, hur djupt nästlad
 * den än är (position, ring, polygon, multipolygon). Typagnostisk med
 * flit: den behöver inte veta vilken geometrityp den fått, och fungerar
 * därmed oförändrat om en framtida ändring börjar skicka något annat än
 * Polygon/MultiPolygon hit. */
function roundCoordsDeep(coords, factor) {
  if (typeof coords[0] === "number") {
    return coords.map((n) => Math.round(n * factor) / factor);
  }
  return coords.map((c) => roundCoordsDeep(c, factor));
}

/**
 * Returnerar geometrin med koordinaterna avrundade till `decimals`
 * decimaler. Muterar inte indata.
 */
export function roundGeometry(geometry, decimals = COORD_DECIMALS) {
  if (!geometry || !Array.isArray(geometry.coordinates)) return geometry;
  const factor = 10 ** decimals;
  return { ...geometry, coordinates: roundCoordsDeep(geometry.coordinates, factor) };
}

/**
 * Strips a raw OSM building feature down to the tags shadow.js/the popup UI
 * actually use, and simplifies+buffers its geometry once so the browser
 * never has to, then rounds the coordinates to COORD_DECIMALS (see that
 * constant for why, and for the measured payload win). Returns null for
 * geometry-less input (skip rather than crash — rare in OSM extracts
 * either way).
 */
export function slimBuilding(feature) {
  if (!feature.geometry) return null;
  const properties = {};
  for (const key of BUILDING_PROPS_TO_KEEP) {
    if (feature.properties?.[key] != null) properties[key] = feature.properties[key];
  }
  let geometry = feature.geometry;
  try {
    const simplified = turf.simplify(feature, {
      tolerance: SIMPLIFY_TOLERANCE_DEG,
      highQuality: false,
    });
    const buffered = turf.buffer(simplified, FOOTPRINT_BUFFER_METERS, { units: "meters" });
    // Buffering can add vertices back (rounding corners) — simplify once
    // more to keep the shipped file size/complexity down.
    geometry = turf.simplify(buffered, {
      tolerance: SIMPLIFY_TOLERANCE_DEG,
      highQuality: false,
    }).geometry;
  } catch {
    // Keep the original (unbuffered) geometry if buffer/simplify chokes on
    // unusual input (e.g. a degenerate ring) rather than dropping the
    // building. A very small number of buildings shipped unbuffered is a
    // negligible accuracy loss for the shadow raycast.
  }
  return { type: "Feature", id: feature.id, properties, geometry: roundGeometry(geometry) };
}
