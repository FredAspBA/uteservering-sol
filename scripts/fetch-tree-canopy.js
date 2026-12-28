// Malmö stads trädkrontäckning: all grönska över två meter, laserskannad i juli
// 2024. Ger träden på privat mark, som inventeringen (fetch-city-trees.js)
// saknar. Öppna data, CC0: https://opendata.malmo.se/
//
// Skriver data/canopy-trees.json i samma form som city-trees.json: en rad per
// krona, [lon, lat, kronbredd i meter]. Bara kronor nära en sittplats, och bara
// de som inventeringen inte redan har en mätt bredd på. Kör därför efter
// fetch-city-trees.
//
// Filen är på 276 MB och läses rad för rad, en yta per rad.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { buildGrid, ringsBbox, toLonLat, toMeters } from "../src/geo.js";
import { dataDir, loadCity, loadVenues, readJson } from "./lib/city.js";
import { assignSeatings, seatPosition } from "./lib/seat-position.js";
import { crownsFromArea, fromSweref1330 } from "./lib/tree-canopy.js";
import { TREE_REACH_M } from "./lib/tree-shade.js";

const DATASET = "https://opendata-api.malmo.se/api/3/action/package_show?id=tradkrontackning-2024";
const NEAR_SEAT_M = TREE_REACH_M + 20;
const MAX_CROWN_M = 30; // samma gräns som i city-trees.js
const file = join(dataDir, "canopy-trees.json");

async function get(url, timeout) {
  const res = await fetch(url, { headers: { "User-Agent": "node" }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status} från ${new URL(url).host}`);
  return res;
}

const point = (x, y, more) => ({ x, y, bbox: [x, y, x, y], ...more });
const city = await loadCity();
const venues = await loadVenues();
assignSeatings(city.seatings, venues);
const seats = buildGrid(venues.map((v) => seatPosition(v, city)).map(({ x, y }) => point(x, y)));
const nearSeat = ([x0, y0, x1, y1]) => seats.query(x0 - NEAR_SEAT_M, y0 - NEAR_SEAT_M, x1 + NEAR_SEAT_M, y1 + NEAR_SEAT_M);
const known = buildGrid(
  (await readJson("city-trees.json")).filter(([, , , guessed]) => !guessed).map(([lon, lat, crown]) => point(...toMeters(lon, lat), { crown }))
);

const { result } = await (await get(DATASET, 60000)).json();
const source = result.resources.find((r) => r.format?.toUpperCase() === "GEOJSON");
if (!source) throw new Error("Datamängden Trädkrontäckning har ingen GeoJSON-fil längre.");

let areas = 0;
let bytes = 0;
const crowns = [];
const body = Readable.fromWeb((await get(source.url, 600000)).body);
body.on("data", (chunk) => (bytes += chunk.length));
for await (const line of createInterface({ input: body })) {
  if (!line.startsWith('{ "type": "Feature"')) continue;
  areas++;
  const { type, coordinates } = JSON.parse(line.replace(/,\s*$/, "")).geometry;
  for (const polygon of type === "MultiPolygon" ? coordinates : [coordinates]) {
    const rings = polygon.map((ring) => ring.slice(0, -1).flatMap(([e, n]) => toMeters(...fromSweref1330(e, n))));
    const box = ringsBbox(rings);
    if (!nearSeat(box).length) continue;
    const reach = MAX_CROWN_M / 2 + 2;
    for (const c of crownsFromArea(rings, known.query(box[0] - reach, box[1] - reach, box[2] + reach, box[3] + reach))) {
      if (nearSeat([c.x, c.y, c.x, c.y]).some((s) => Math.hypot(s.x - c.x, s.y - c.y) <= NEAR_SEAT_M)) crowns.push(c);
    }
  }
}

// En avbruten nedladdning eller ett nytt format ska inte tömma filen.
const previous = JSON.parse(await readFile(file, "utf8").catch(() => "[]"));
if (!crowns.length || crowns.length < previous.length * 0.8) {
  throw new Error(`Bara ${crowns.length} kronor (av ${areas} ytor) mot ${previous.length} förra gången. Skriver inget.`);
}
const rows = crowns
  .map(({ x, y, crown }) => [...toLonLat(x, y).map((n) => Number(n.toFixed(6))), Number(crown.toFixed(1))])
  .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
await writeFile(file, `[\n${rows.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`);
console.log(`${rows.length} kronor ur ${areas} ytor, ${(bytes / 1e6).toFixed(0)} MB (${previous.length} förra gången). Skrev data/canopy-trees.json.`);
