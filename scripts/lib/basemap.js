// Kartunderlaget (data/basemap.geojson): gator, vatten, parker, torg, träd,
// områdesnamn och inritade uteserveringar ur samma OSM-extrakt som
// terrasserna och byggnaderna.
//
// Används till två saker:
//   1. scripts/build-app-data.js behöver gatorna för att avgöra vilken
//      fasad ett ställe vetter mot (se scripts/lib/seat-position.js).
//   2. Kartan i appen ritar dem, så att man ser VAR i Malmö man är.
//
// Varje feature får en kort `kind` i stället för OSM:s råtaggar.

const STREET_CLASSES = {
  motorway: 1,
  motorway_link: 1,
  trunk: 1,
  trunk_link: 1,
  primary: 1,
  primary_link: 1,
  secondary: 2,
  secondary_link: 2,
  tertiary: 2,
  tertiary_link: 2,
  unclassified: 3,
  residential: 3,
  living_street: 3,
  pedestrian: 4,
};

// Gångstråk tas bara med om de har ett namn (Ribersborgsstigen m.fl.).
// Namnlösa trottoarer och cykelbanor är tusentals och säger ingenting här.
const NAMED_ONLY_CLASSES = new Set(["footway", "path", "cycleway", "service", "track"]);

const PLACE_LABELS = new Set(["suburb", "quarter", "neighbourhood"]);

/** Uttryck till `osmium tags-filter`. */
export const BASEMAP_FILTER_EXPRESSIONS = [
  "w/highway",
  "wr/natural=water,coastline,beach",
  "wr/waterway=dock,riverbank",
  "wr/leisure=park,outdoor_seating",
  "wr/place=square",
  "n/natural=tree",
  `n/place=${[...PLACE_LABELS].join(",")}`,
];

const isPolygon = (g) => g?.type === "Polygon" || g?.type === "MultiPolygon";
const isLine = (g) => g?.type === "LineString" || g?.type === "MultiLineString";

/**
 * @param {object} p - OSM-taggar
 * @param {object} geometry - GeoJSON-geometri
 * @returns {{kind: string, name?: string, class?: number} | null} null om
 *   featuren inte hör hemma i underlaget. osmium exporterar slutna vägar både
 *   som linje och yta, så geometrityp ingår i villkoret.
 */
export function classifyBasemapFeature(p = {}, geometry) {
  const name = p.name || undefined;
  const withName = (o) => (name ? { ...o, name } : o);

  if (isPolygon(geometry)) {
    if (p.leisure === "outdoor_seating") return withName({ kind: "seating" });
    if (p.natural === "water" || p.waterway === "dock" || p.waterway === "riverbank") return { kind: "water" };
    if (p.natural === "beach") return { kind: "beach" };
    if (p.leisure === "park") return withName({ kind: "park" });
    if (p.place === "square" || (p.highway === "pedestrian" && p.area === "yes")) return withName({ kind: "square" });
    return null;
  }
  if (isLine(geometry)) {
    if (p.natural === "coastline") return { kind: "coast" };
    if (!p.highway || p.area === "yes") return null;
    if (p.tunnel === "yes" && p.highway !== "pedestrian") return null;
    if (STREET_CLASSES[p.highway]) return withName({ kind: "street", class: STREET_CLASSES[p.highway] });
    if (NAMED_ONLY_CLASSES.has(p.highway) && name) return { kind: "street", class: 5, name };
    return null;
  }
  if (geometry?.type === "Point") {
    if (p.natural === "tree") return { kind: "tree" };
    if (PLACE_LABELS.has(p.place) && name) return { kind: "label", name };
  }
  return null;
}

const round = (n) => Math.round(n * 1e6) / 1e6; // ~0,1 m
function roundCoords(c) {
  return typeof c[0] === "number" ? [round(c[0]), round(c[1])] : c.map(roundCoords);
}

/**
 * @param {{features: Array}} raw - osmium-exporten
 * @param {(properties: object) => {id: string, properties: object}|null} restoreOsmId
 */
export function processBasemap(raw, restoreOsmId) {
  if (!Array.isArray(raw?.features)) {
    throw new Error("processBasemap: raw input has no features array — osmium export likely failed");
  }
  const out = [];
  for (const feature of raw.features) {
    const restored = restoreOsmId(feature.properties);
    if (!restored || !feature.geometry) continue;
    const properties = classifyBasemapFeature(restored.properties, feature.geometry);
    if (!properties) continue;
    out.push({
      type: "Feature",
      id: restored.id,
      properties,
      geometry: { type: feature.geometry.type, coordinates: roundCoords(feature.geometry.coordinates) },
    });
  }
  return { type: "FeatureCollection", features: out };
}
