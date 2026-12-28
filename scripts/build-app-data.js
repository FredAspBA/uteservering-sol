// Bygger filerna som appen läser, av rådatan i data/:
//
//   data/app/venues.json – alla ställen: namn, läge, öppettider, alkohol och
//                          en färdig horisontprofil (se src/horizon.js).
//                          Räcker för hela listan och all sol/skugga.
//   data/app/city.json   – byggnader, gator, vatten och parker för kartan
//                          och skuggvyn. Laddas efteråt.
//
// Körs sist i .github/workflows/refresh-data.yml. Kör för hand efter
// `npm run fetch-data` eller efter en ändring i src/horizon.js,
// src/heights.js eller scripts/lib/:
//
//   npm run build-app-data

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AZ_FROM, AZ_TO, encodeHorizon } from "../src/horizon.js";
import { ORIGIN_LAT, ORIGIN_LON, buildGrid, pointInRings, toLonLat, toMeters } from "../src/geo.js";
import { dataDir, loadCity, loadVenues, readJson } from "./lib/city.js";
import { mergeTrees } from "./lib/city-trees.js";
import { parseOpeningHours } from "./lib/opening-hours.js";
import { assignSeatings, seatPosition } from "./lib/seat-position.js";
import { seaRings } from "./lib/sea.js";
import { TREE_REACH_M, leafSpans, treeShade } from "./lib/tree-shade.js";
import { likelySeats, seatPoints, venueHorizon } from "./lib/venue-horizon.js";
import { encodeLeaf } from "../src/leaf.js";
import { VENUE_LABELS } from "../src/labels.js";

const SAME_TREE_M = 4;
const OSM_CROWN_M = 6;
const TREE_SHADE_MIN = 20; // mindre än så är inte värt en varning

const city = await loadCity();
const allVenues = await loadVenues();
assignSeatings(city.seatings, allVenues);

// ---------- Malmö stads register ----------

const permits = await readJson("serving-permits.json").catch(() => []);
const details = new Map((await readJson("serving-permit-details.json").catch(() => [])).map((d) => [d.registerId, d]));
// Matchningen, med kontroll av avståndet, görs i fetch-serving-permits.js.
const permitByOsmId = new Map(permits.filter((p) => p.matchedOsmId).map((p) => [p.matchedOsmId, p]));

// ---------- Ställen ----------

// Stadens inventering täcker allmän mark, och laserskanningen resten. Träd som
// bara finns i OSM saknar kronbredd och får en vanlig.
const readTrees = async (name) =>
  (await readJson(name).catch(() => [])).map(([lon, lat, crown, guessed]) => {
    const [x, y] = toMeters(lon, lat);
    return { x, y, crown, guessed: guessed === 1, bbox: [x, y, x, y] };
  });
const cityTrees = mergeTrees(await readTrees("city-trees.json"), await readTrees("canopy-trees.json"));
const measured = buildGrid(cityTrees);
const osmTrees = city.layers.tree
  .filter((t) => !measured.query(t.x - SAME_TREE_M, t.y - SAME_TREE_M, t.x + SAME_TREE_M, t.y + SAME_TREE_M).length)
  .map((t) => ({ x: t.x, y: t.y, crown: OSM_CROWN_M, bbox: [t.x, t.y, t.x, t.y] }));
const trees = buildGrid([...cityTrees, ...osmTrees]);

function venueType(p) {
  return [p.amenity, p.shop, p.leisure].find((k) => VENUE_LABELS[k]) ?? null;
}

function describeName(v, type, street) {
  if (v.name) return v.name;
  const label = VENUE_LABELS[type] ?? "Uteservering";
  return street ? `${label} vid ${street}` : label;
}

const round = (n, d) => Number(n.toFixed(d));
const bearing = (deg) => Math.round((deg + 360) % 360) % 360;

function buildVenue(v) {
  const p = v.properties;
  const type = venueType(p);
  const seat = seatPosition(v, city);
  const [seatLon, seatLat] = toLonLat(seat.x, seat.y);
  const permit = permitByOsmId.get(v.id);
  const detail = permit && details.get(permit.registerId);

  const drinksByType = type === "bar" || type === "pub" || type === "biergarten" || p.microbrewery === "yes";
  let alcohol = null;
  let alcoholSource = null;
  if (p.alcohol === "no") [alcohol, alcoholSource] = ["no", "osm"];
  else if (v.approximate || v.confirmedByRegister || (permit?.hasAlcoholPermit && detail?.allmanheten !== false)) [alcohol, alcoholSource] = ["yes", "register"];
  else if (p.alcohol === "yes" || drinksByType) [alcohol, alcoholSource] = ["yes", "osm"];

  let outdoorSource = null;
  if (seat.source === "yta" || p.leisure === "outdoor_seating" || (p.outdoor_seating && p.outdoor_seating !== "no")) outdoorSource = "osm";
  else if (v.approximate || v.confirmedByRegister || (detail?.uteservering && detail?.allmanheten)) outdoorSource = "register";

  const sides = [seat, ...(seat.sides ?? [])].map((s) => {
    const horizon = venueHorizon(s, city.buildings);
    const nearTrees = trees.query(s.x - TREE_REACH_M, s.y - TREE_REACH_M, s.x + TREE_REACH_M, s.y + TREE_REACH_M);
    return {
      ...s,
      horizon,
      shade: treeShade(seatPoints(s, city.buildings), horizon, nearTrees),
      // Är läget okänt går det inte att säga när träden skymmer.
      leaf: seat.source === "osaker" ? null : leafSpans(likelySeats(s, city.buildings), nearTrees),
    };
  });
  // Går sidan inte att avgöra är snittet den rimligaste varningen.
  const shade = Math.round(sides.reduce((sum, s) => sum + s.shade, 0) / sides.length);
  const address =
    p.registerAddress?.replace(/\s+/g, " ") ??
    (p["addr:street"] ? [p["addr:street"], p["addr:housenumber"]].filter(Boolean).join(" ") : null);
  const street = seat.street ?? p["addr:street"] ?? nearestStreet(seat.x, seat.y);

  const out = {
    id: v.id,
    name: describeName(v, type, street),
    type,
    lon: round(v.lon, 6),
    lat: round(v.lat, 6),
    seat: [round(seatLon, 6), round(seatLat, 6)],
    source: seat.source,
    horizon: encodeHorizon(sides[0].horizon),
  };
  if (seat.facingDeg != null) out.facing = bearing(seat.facingDeg);
  if (street) out.street = street;
  if (sides.length > 1) {
    out.sides = sides.slice(1).map((s) => ({
      seat: toLonLat(s.x, s.y).map((c) => round(c, 6)),
      facing: bearing(s.facingDeg),
      ...(s.street && { street: s.street }),
      horizon: encodeHorizon(s.horizon),
      ...(s.leaf && { leaf: encodeLeaf(s.leaf) }),
    }));
  }
  if (address) out.address = address;
  if (alcohol) Object.assign(out, { alcohol, alcoholSource });
  if (outdoorSource) out.outdoorSource = outdoorSource;
  else if (detail && !detail.uteservering) out.indoorPermit = true;
  const hours = parseOpeningHours(p.opening_hours);
  if (hours) out.hours = hours;
  const website = p.website || p["contact:website"];
  if (/^https?:\/\//i.test(website ?? "")) out.website = website;
  if (city.buildings.query(seat.x, seat.y, seat.x, seat.y).some((b) => b.type === "roof" && pointInRings(seat.x, seat.y, b.rings))) out.roof = true;
  if (shade >= TREE_SHADE_MIN) out.treeShade = shade;
  if (sides[0].leaf) out.leaf = encodeLeaf(sides[0].leaf);
  if (v.approximate) out.unverified = true;
  return out;
}

function nearestStreet(x, y) {
  let best = null;
  let min = 60;
  for (const s of city.streets.query(x - 60, y - 60, x + 60, y + 60)) {
    if (!s.name) continue;
    for (let i = 2; i < s.coords.length; i += 2) {
      const dx = s.coords[i] - s.coords[i - 2];
      const dy = s.coords[i + 1] - s.coords[i - 1];
      const t = Math.max(0, Math.min(1, ((x - s.coords[i - 2]) * dx + (y - s.coords[i - 1]) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(x - s.coords[i - 2] - t * dx, y - s.coords[i - 1] - t * dy);
      if (d < min) {
        min = d;
        best = s.name;
      }
    }
  }
  return best;
}

// En inritad yta som hör till ett ställe är inte ett eget ställe.
const merged = new Set(city.seatings.filter((s) => s.venueId).map((s) => s.id));
const venues = allVenues.filter((v) => !merged.has(v.id)).map(buildVenue);
venues.sort((a, b) => (a.id < b.id ? -1 : 1)); // fast ordning ger små diffar

// ---------- Staden ----------

// Decimeter från origo, delta-kodat: heltal på en till tre siffror i stället
// för tjugo tecken långa koordinater.
const names = [];
const nameIndex = new Map();
function nameRef(name) {
  if (!name) return -1;
  if (!nameIndex.has(name)) nameIndex.set(name, names.push(name) - 1);
  return nameIndex.get(name);
}
function pack(coords, unit = 10) {
  const out = [];
  let px = 0;
  let py = 0;
  for (let i = 0; i < coords.length; i += 2) {
    const x = Math.round(coords[i] * unit);
    const y = Math.round(coords[i + 1] * unit);
    if (i && x === px && y === py) continue;
    out.push(x - px, y - py);
    px = x;
    py = y;
  }
  return out;
}

const sorted = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
let sea = [];
try {
  sea = seaRings(city.layers.coast).map((r) => pack(r, 1));
} catch (err) {
  console.warn(`Havet ritas inte: ${err.message}`);
}

const cityOut = {
  origin: [ORIGIN_LON, ORIGIN_LAT],
  sea,
  buildings: sorted(city.buildingList).map((b) => [Math.round(b.height * 10), nameRef(b.name), nameRef(b.street), ...b.rings.map((r) => pack(r))]),
  streets: sorted(city.layers.street).map((s) => [s.class, nameRef(s.name), pack(s.coords)]),
  water: sorted(city.layers.water).map((w) => w.rings.map((r) => pack(r))),
  parks: sorted(city.layers.park).map((w) => w.rings.map((r) => pack(r))),
  beaches: sorted(city.layers.beach).map((w) => w.rings.map((r) => pack(r))),
  squares: sorted(city.layers.square).map((w) => w.rings.map((r) => pack(r))),
  seatings: sorted(city.seatings).map((w) => w.rings.map((r) => pack(r))),
  trees: pack(sorted(city.layers.tree).flatMap((t) => [t.x, t.y]), 1),
  labels: sorted(city.layers.label).map((l) => [l.name, Math.round(l.x), Math.round(l.y)]),
  names,
};

// En rad per ställe/byggnad: läsbara diffar och små git-objekt.
const lines = (list) => `[\n${list.map((v) => JSON.stringify(v)).join(",\n")}\n]`;
const venuesText = `{"horizon":${JSON.stringify({ from: AZ_FROM, to: AZ_TO })},"venues":${lines(venues)}}\n`;
const cityText = `{${Object.entries(cityOut)
  .map(([k, v]) => `${JSON.stringify(k)}:${k === "buildings" || k === "streets" ? lines(v) : JSON.stringify(v)}`)
  .join(",\n")}}\n`;

await mkdir(join(dataDir, "app"), { recursive: true });
await writeFile(join(dataDir, "app", "venues.json"), venuesText);
await writeFile(join(dataDir, "app", "city.json"), cityText);

const count = (f) => venues.filter(f).length;
console.log(`${venues.length} ställen (${merged.size} inritade ytor hopslagna med sitt ställe)`);
console.log(`  läge: yta ${count((v) => v.source === "yta")}, ute ${count((v) => v.source === "ute")}, fasad ${count((v) => v.source === "fasad")}, osäkert ${count((v) => v.source === "osaker")}`);
console.log(`  antal sidor: ${[1, 2, 3, 4].map((n) => `${n}: ${count((v) => (v.sides?.length ?? 0) + 1 === n)}`).join(", ")}`);
console.log(`  bekräftad uteservering: ${count((v) => v.outdoorSource)} (OSM ${count((v) => v.outdoorSource === "osm")}, register ${count((v) => v.outdoorSource === "register")}), tillstånd bara inomhus: ${count((v) => v.indoorPermit)}`);
console.log(`  serverar alkohol: ${count((v) => v.alcohol === "yes")} (register ${count((v) => v.alcoholSource === "register")}), öppettider: ${count((v) => v.hours)}, mycket lövskugga: ${count((v) => v.treeShade >= 50)}, tider för lövskugga: ${count((v) => v.leaf || v.sides?.some((s) => s.leaf))}`);
console.log(`Skrev data/app/venues.json (${(venuesText.length / 1024).toFixed(0)} kB) och data/app/city.json (${(cityText.length / 1024).toFixed(0)} kB)`);
