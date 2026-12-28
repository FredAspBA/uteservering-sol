// Loads the pre-fetched local GeoJSON files and does the one-time
// preprocessing (building buffers/bboxes/heights, terrace representative
// points, home-building lookup) so that per-recompute work in app.js is cheap.

import { prepareBuildingsChunked, findHomeBuilding } from "./shadow.js";
import { yieldToBrowser } from "./yieldToBrowser.js";

/**
 * @returns {Promise<{ terraces: Array, buildings: {list: Array, grid: Map} }>}
 *   terraces: [{ id, name, point (turf Point feature), homeBuilding }]
 *   buildings: output of prepareBuildings() (a spatial-grid-indexed building list)
 */
export async function loadData() {
  const [terracesGeojson, buildingsGeojson, unverifiedGeojson] = await Promise.all([
    fetch("data/terraces.geojson").then((r) => {
      if (!r.ok) throw new Error(`Kunde inte hämta terraces.geojson: ${r.status}`);
      return r.json();
    }),
    fetch("data/buildings.geojson").then((r) => {
      if (!r.ok) throw new Error(`Kunde inte hämta buildings.geojson: ${r.status}`);
      return r.json();
    }),
    // Fas 5, del B: places from Malmö stads serveringstillstånd-register
    // with a confirmed outdoor-seating permit that aren't in OSM at all.
    // Optional on purpose — an older deploy or a fresh checkout before
    // `npm run geocode-unverified-venues` has run should still work with
    // zero of these, not fail to load.
    fetch("data/unverified-venues.geojson")
      .then((r) => (r.ok ? r.json() : { features: [] }))
      .catch(() => ({ features: [] })),
  ]);

  // Chunkad, inte rakt av: förberedelsen av ~25 000 byggnader tar ~31 ms
  // varmt på en stationär dator men ~150–250 ms på en telefon, och under den
  // tiden kan sidan varken måla om eller svara på indata. Se
  // prepareBuildingsChunked() i shadow.js för uppdelningen.
  const buildings = await prepareBuildingsChunked(buildingsGeojson, {
    onYield: yieldToBrowser,
  });

  // Terrassloopen är MEDVETET inte chunkad. Den mäter ~4 ms i Chromium för
  // alla 1 200 (toRepresentativePoint + findHomeBuilding), alltså ~20 ms på
  // en telefon som är fem gånger långsammare — långt under de 50 ms som
  // räknas som en lång uppgift. En chunkning här kostade fem yields à
  // ~1,4 ms för att dela upp 4 ms arbete, vilket är mer overhead än nytta.
  // Chunka den om terrasserna mångdubblas, inte annars.
  const terraceFeatures = [...terracesGeojson.features, ...unverifiedGeojson.features];
  const terraces = [];
  for (let i = 0; i < terraceFeatures.length; i++) {
    const feature = terraceFeatures[i];
    const point = toRepresentativePoint(feature);
    if (!point) continue;
    const name =
      feature.properties?.name ||
      feature.properties?.["addr:street"] ||
      "Namnlös uteservering";
    const id = feature.id ?? feature.properties?.id ?? name;
    const homeBuilding = findHomeBuilding(point, buildings);
    terraces.push({ id, name, point, feature, homeBuilding });
  }

  return { terraces, buildings };
}

/**
 * Reducerar en feature till en representativ Point.
 *
 * Gick tidigare via turf.point()/turf.centroid(). De två anropen var det
 * sista som fanns kvar av turf i browsern efter att src/shadow.js blev
 * turf-fri — och eftersom turf laddades som ett eget CDN-skript (~en halv
 * megabyte, se index.html:s historik) var det värt att bli av med dem för
 * att kunna ta bort skriptet helt.
 *
 * Point-grenen är en ren objektliteral: turf.point() gör inget mer än så.
 *
 * Centroid-grenen replikerar turf.centroid()s definition exakt — medelvärdet
 * av SAMTLIGA hörn, inte areacentroiden (det är turf.center()) — inklusive
 * att varje rings avslutande duplicerade punkt hoppas över, vilket turf gör
 * via coordEach(..., excludeWrapCoord = true). Grenen är idag död i
 * browsern: både terraces.geojson och unverified-venues.geojson innehåller
 * uteslutande Point (verifierat 2026-12-28, 943 + 257 features). Den finns
 * kvar för att osmium-vägen i princip kan leverera polygongeometri för en
 * way-taggad verksamhet — se reduceToRepresentativePoint() i
 * scripts/fetch-data-geofabrik.js, som medvetet duplicerar den här logiken.
 */
function toRepresentativePoint(feature) {
  const geometry = feature.geometry;
  if (!geometry) return null;

  if (geometry.type === "Point") {
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: geometry.coordinates },
      properties: feature.properties,
    };
  }

  let sumX = 0;
  let sumY = 0;
  let count = 0;
  const addRing = (ring, excludeWrap) => {
    // Sista punkten i en polygonring upprepar den första; turf räknar inte
    // den två gånger, så det gör inte vi heller.
    const end = excludeWrap && ring.length > 1 ? ring.length - 1 : ring.length;
    for (let i = 0; i < end; i++) {
      sumX += ring[i][0];
      sumY += ring[i][1];
      count++;
    }
  };

  switch (geometry.type) {
    case "LineString":
    case "MultiPoint":
      addRing(geometry.coordinates, false);
      break;
    case "Polygon":
    case "MultiLineString":
      for (const ring of geometry.coordinates) {
        addRing(ring, geometry.type === "Polygon");
      }
      break;
    case "MultiPolygon":
      for (const polygon of geometry.coordinates) {
        for (const ring of polygon) addRing(ring, true);
      }
      break;
    default:
      return null;
  }

  if (count === 0) return null;
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [sumX / count, sumY / count] },
    properties: feature.properties,
  };
}
