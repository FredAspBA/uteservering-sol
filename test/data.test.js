// De incheckade filerna i data/ — det användaren faktiskt får.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { decodeVenues } from "../src/venues.js";
import { decodeCity } from "../src/city.js";
import { AZ_FROM, AZ_TO, BINS } from "../src/horizon.js";
import { LEAF_BINS } from "../src/leaf.js";
import { inArea } from "../scripts/lib/area.js";
import { nearestOnSegment, pointInRings, toMeters } from "../src/geo.js";

const file = (name) => new URL(`../data/${name}`, import.meta.url);
const read = (name) => JSON.parse(readFileSync(file(name), "utf8"));

const raw = read("app/venues.json");
const venues = decodeVenues(raw);
const city = decodeCity(read("app/city.json"));

const list = (items) => items.slice(0, 10).join("\n") + (items.length > 10 ? `\n… ${items.length} st` : "");
const none = (items) => assert.equal(items.length, 0, list(items));

test("filerna är inte för stora för mobilen", () => {
  assert.ok(statSync(file("app/venues.json")).size < 1.5 * 1024 * 1024, "venues.json");
  assert.ok(statSync(file("app/city.json")).size < 4 * 1024 * 1024, "city.json");
});

test("venues.json och city.json går att avkoda", () => {
  assert.deepEqual(raw.horizon, { from: AZ_FROM, to: AZ_TO });
  // Ett tomt svar från någon av källorna ska stoppa månadskörningen.
  assert.ok(venues.length > 800, `${venues.length} ställen`);
  const confirmed = venues.filter((v) => v.outdoorSource).length;
  assert.ok(confirmed > 400, `${confirmed} bekräftade uteserveringar`);
  assert.ok(city.buildings.list.length > 1000 && city.streets.list.length > 100);
  none(city.buildings.list.filter((b) => !(b.height > 0) || !b.bbox.every(Number.isFinite)).map((b) => JSON.stringify(b.bbox)));
  none(venues.filter((v) => !v.name || !Number.isFinite(v.x) || !["yta", "ute", "fasad", "osaker"].includes(v.source)).map((v) => v.id));
});

test("varje id är unikt", () => {
  const ids = venues.map((v) => v.id);
  none(ids.filter((id, i) => ids.indexOf(id) !== i));
});

test("andelen lövskugga är rimlig", () => {
  const shaded = venues.filter((v) => v.treeShade);
  none(shaded.filter((v) => !(v.treeShade >= 20 && v.treeShade <= 100)).map((v) => `${v.name}: ${v.treeShade}`));
  // Alla eller inga vore ett fel i trädfilen eller i räkningen.
  assert.ok(shaded.length > venues.length * 0.1 && shaded.length < venues.length * 0.5, `${shaded.length} ställen`);
});

test("tiderna för lövskugga är hela och bara satta där läget är känt", () => {
  const timed = venues.flatMap((v) => v.sides.filter((s) => s.leaf).map((s) => ({ name: v.name, source: v.source, leaf: s.leaf })));
  assert.ok(timed.length > venues.length * 0.2, `${timed.length} ställen`);
  none(timed.filter((v) => v.source === "osaker" || v.leaf.length !== 2 * LEAF_BINS).map((v) => v.name));
  none(timed.filter((v) => v.leaf.some((deg, i) => deg > 58 || (i % 2 && deg < v.leaf[i - 1]))).map((v) => v.name));
});

test("varje horisont har 280 byte", () => {
  none(venues.filter((v) => BINS !== 280 || v.sides.some((s) => s.horizon.length !== BINS)).map((v) => v.id));
});

test("öppettiderna har sju dagar med rimliga tider", () => {
  const bad = (h) => h.length !== 7 || h.some((d) => d.some(([a, b]) => !(a >= 0 && a < b && b <= 30 * 60 + 1440)));
  none(venues.filter((v) => v.hours && bad(v.hours)).map((v) => v.id));
});

test("ställena ligger inom området där vi har husen", () => {
  none(venues.filter((v) => !inArea(v.lon, v.lat)).map((v) => `${v.id} ${v.name}: ${v.lat}, ${v.lon}`));
});

test("varje säker plats ligger inom 120 m från stället", () => {
  const far = venues
    .filter((v) => v.source !== "osaker")
    .map((v) => {
      const [x, y] = toMeters(v.lon, v.lat);
      return { v, d: Math.hypot(v.x - x, v.y - y) };
    })
    .filter(({ d }) => !(d <= 120));
  none(far.map(({ v, d }) => `${v.id} ${v.name}: ${d.toFixed(0)} m`));
});

test("sidorna har olika namn, och bara osäkra lägen saknar sidor", () => {
  const several = venues.filter((v) => v.sides.length > 1);
  none(several.filter((v) => v.source !== "fasad" || new Set(v.sides.map((s) => s.label)).size !== v.sides.length || !v.sides.every((s) => s.label)).map((v) => `${v.id} ${v.name}: ${v.sides.map((s) => s.label)}`));
  // Alla eller inga vore ett fel i seat-position.js.
  assert.ok(several.length > venues.length * 0.2 && several.length < venues.length * 0.7, `${several.length} ställen med flera sidor`);
});

test("ingen plats framför en fasad ligger inne i ett hus", () => {
  const inside = [];
  const seats = venues.filter((v) => v.source === "fasad").flatMap((v) => v.sides.map(({ x, y }) => ({ id: v.id, name: v.name, x, y })));
  for (const v of seats) {
    for (const b of city.buildings.query(v.x, v.y, v.x, v.y)) {
      if (!pointInRings(v.x, v.y, b.rings)) continue;
      let edge = Infinity;
      for (const r of b.rings) {
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          edge = Math.min(edge, nearestOnSegment(v.x, v.y, r[j], r[j + 1], r[i], r[i + 1]).dist);
        }
      }
      // Koordinaterna är avrundade till en decimeter.
      if (edge > 0.15) inside.push(`${v.id} ${v.name}: ${edge.toFixed(2)} m in i ett hus`);
    }
  }
  none(inside);
});

test("varje ställe i terraces.geojson finns med, eller är en sammanslagen yta", () => {
  const ids = new Set(venues.map((v) => v.id));
  const seatings = new Set(
    read("basemap.geojson")
      .features.filter((f) => f.properties.kind === "seating")
      .map((f) => f.id)
  );
  const missing = read("terraces.geojson").features.filter((f) => f.geometry?.type === "Point" && !ids.has(f.id));
  none(missing.filter((f) => !seatings.has(f.id)).map((f) => `${f.id} ${f.properties.name ?? ""}`));
  // Varje bortplockad yta måste ha gett ett ställe sitt läge.
  assert.ok(venues.filter((v) => v.source === "yta").length >= missing.length);
});
