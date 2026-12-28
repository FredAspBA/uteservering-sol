// Läser data/buildings.geojson och data/basemap.geojson till plana ringar i
// meter, med rutnät för snabba uppslag. Delas av build-app-data.js och
// validate-seat-position.js.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildGrid, ringsBbox, toMeters } from "../../src/geo.js";
import { resolveHeights, taggedHeight } from "../../src/heights.js";
import { ringCentroid } from "./seat-position.js";

export const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");
export const readJson = async (name) => JSON.parse(await readFile(join(dataDir, name), "utf8"));

/** GeoJSON-ring → platt [x0, y0, x1, y1, …] i meter, utan upprepad slutpunkt. */
export function flattenLine(coords, closed) {
  const out = [];
  const n = closed ? coords.length - 1 : coords.length;
  for (let i = 0; i < n; i++) out.push(...toMeters(coords[i][0], coords[i][1]));
  return out;
}

export function flattenPolygons(geometry) {
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  return polys.flatMap((p) => p.map((r) => flattenLine(r, true))).filter((r) => r.length >= 6);
}

export function loadBuildings(geojson) {
  const list = [];
  for (const f of geojson.features) {
    if (!f.geometry) continue;
    const rings = flattenPolygons(f.geometry);
    if (!rings.length) continue;
    const p = f.properties ?? {};
    list.push({
      id: f.id,
      rings,
      bbox: ringsBbox(rings),
      tagged: taggedHeight(p),
      type: p.building || "yes",
      name: p.name || null,
      street: p["addr:street"] || null,
      height: 0,
    });
  }
  resolveHeights(list);
  return list;
}

export function loadBasemap(geojson) {
  const layers = { street: [], water: [], park: [], beach: [], square: [], seating: [], coast: [], tree: [], label: [] };
  for (const f of geojson.features) {
    const { kind, name = null, class: cls } = f.properties;
    const g = f.geometry;
    if (kind === "tree" || kind === "label") {
      const [x, y] = toMeters(g.coordinates[0], g.coordinates[1]);
      layers[kind].push({ id: f.id, name, x, y });
    } else if (kind === "street" || kind === "coast") {
      const lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
      for (const l of lines) {
        const coords = flattenLine(l, false);
        layers[kind].push({ id: f.id, name, class: cls, coords, bbox: ringsBbox([coords]) });
      }
    } else {
      const rings = flattenPolygons(g);
      if (rings.length) layers[kind].push({ id: f.id, name, rings, bbox: ringsBbox(rings) });
    }
  }
  return layers;
}

export async function loadCity() {
  const [buildingsGeo, basemapGeo] = await Promise.all([readJson("buildings.geojson"), readJson("basemap.geojson")]);
  const buildingList = loadBuildings(buildingsGeo);
  const layers = loadBasemap(basemapGeo);
  // En fasad "vetter mot gatan" även om det är ett torg utanför. Torgens
  // kanter får därför räknas som gator.
  const squareEdges = layers.square.flatMap((s) =>
    s.rings.map((r) => ({ id: s.id, name: s.name, class: 4, coords: [...r, r[0], r[1]], bbox: s.bbox }))
  );
  return {
    buildingList,
    layers,
    buildings: buildGrid(buildingList),
    streets: buildGrid([...layers.street, ...squareEdges]),
    seatings: layers.seating.map((s) => {
      const [x, y] = ringCentroid(s.rings[0]);
      return { ...s, x, y };
    }),
  };
}

/**
 * Alla ställen (OSM + Malmö stads register), med läge i meter. Ett
 * registerställe som redan finns i OSM (`sameAs`) blir inget eget ställe,
 * utan markerar OSM-stället med `confirmedByRegister`.
 */
export async function loadVenues() {
  const [osm, register] = await Promise.all([
    readJson("terraces.geojson"),
    readJson("unverified-venues.geojson").catch(() => ({ features: [] })),
  ]);
  const osmIds = new Set(osm.features.map((f) => f.id));
  const sameAs = new Set(register.features.map((f) => f.properties?.sameAs).filter(Boolean));
  // Har OSM-stället tagits bort får registerstället vara kvar som eget.
  return [...osm.features, ...register.features.filter((f) => !osmIds.has(f.properties?.sameAs))]
    .filter((f) => f.geometry?.type === "Point" && f.id)
    .map((f) => {
      const [x, y] = toMeters(...f.geometry.coordinates);
      const p = f.properties ?? {};
      return {
        id: f.id,
        name: p.name || "",
        x,
        y,
        lon: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
        properties: p,
        addrStreet: p["addr:street"] || (p.registerAddress || "").replace(/\s+\d.*$/, "") || "",
        approximate: p.verified === false,
        confirmedByRegister: sameAs.has(f.id),
        isSeating: p.leisure === "outdoor_seating" && !p.amenity,
      };
    });
}
