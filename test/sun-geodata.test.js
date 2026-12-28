import { test } from "node:test";
import assert from "node:assert/strict";
import { sunAt, sunPath, sunTimes } from "../src/sun.js";
import { malmoDate } from "../src/clock.js";
import { resolveHeights, taggedHeight } from "../src/heights.js";
import { seaRings } from "../scripts/lib/sea.js";
import { classifyBasemapFeature, processBasemap } from "../scripts/lib/basemap.js";
import { pointInRings, toLonLat, toMeters } from "../src/geo.js";
import { near } from "./helpers.js";

for (const [day, altitude] of [
  ["2026-06-21", 90 - 55.6 + 23.44],
  ["2026-12-21", 90 - 55.6 - 23.44],
]) {
  test(`solhöjd och riktning mitt på dagen ${day}`, () => {
    const noon = sunPath(day).reduce((a, b) => (b.altitudeDeg > a.altitudeDeg ? b : a));
    near(assert, noon.altitudeDeg, altitude, 0.15, "höjd");
    near(assert, noon.bearingDeg, 180, 1.5, "bäring");
  });
}

test("solen står i öster på morgonen och i väster på kvällen", () => {
  const morning = sunAt(malmoDate("2026-06-21", 7 * 60));
  const evening = sunAt(malmoDate("2026-06-21", 19 * 60));
  assert.ok(morning.bearingDeg > 60 && morning.bearingDeg < 120, `morgon ${morning.bearingDeg}`);
  assert.ok(evening.bearingDeg > 250 && evening.bearingDeg < 300, `kväll ${evening.bearingDeg}`);
});

test("dagens längd är rimlig vid solstånden", () => {
  const hours = (d) => (sunTimes(d).to - sunTimes(d).from) / 60;
  near(assert, hours("2026-06-21"), 17.5, 0.1);
  near(assert, hours("2026-12-21"), 7.05, 0.1);
});

test("soluppgång och solnedgång stämmer med almanackan", () => {
  // Räknat separat med NOAA:s formler för 55,6° N 13,0° Ö.
  near(assert, sunTimes("2026-12-28").from, 8 * 60 + 37, 2);
  near(assert, sunTimes("2026-12-28").to, 15 * 60 + 42, 2);
});

test("meter och grader går fram och tillbaka", () => {
  const [lon, lat] = toLonLat(...toMeters(13.0021, 55.6043));
  near(assert, lon, 13.0021, 1e-9);
  near(assert, lat, 55.6043, 1e-9);
});

test("taggad höjd läses från height eller våningar", () => {
  assert.equal(taggedHeight({ height: "12,5" }), 12.5);
  assert.equal(taggedHeight({ height: "12 m", "building:levels": "9" }), 12);
  assert.equal(taggedHeight({ "building:levels": "4" }), 12);
  assert.equal(taggedHeight({ height: "0" }), null);
  assert.equal(taggedHeight({}), null);
});

test("höjd gissas i ordningen tagg, typ, grannskap, 15 m", () => {
  const at = (x, type, tagged = null) => ({ bbox: [x, 0, x + 10, 10], type, tagged });
  const tagged = [6, 9, 21, 24, 30].map((h, i) => at(i * 20, "yes", h));
  const own = at(100, "house", 7);
  const house = at(120, "house");
  const unknown = at(140, "yes");
  const alone = at(50000, "yes");
  resolveHeights([...tagged, own, house, unknown, alone]);
  assert.equal(own.height, 7);
  assert.equal(house.height, 3);
  assert.equal(unknown.height, 15); // medianen av 6, 7, 9, 21, 24, 30
  assert.equal(alone.height, 15);
  const few = [at(0, "yes", 40), at(20, "yes")];
  resolveHeights(few);
  assert.equal(few[1].height, 15, "ett enda grannhus räcker inte för en median");
});

// Kust från nordost till söder; havet ligger väster om den.
const coast = () => [{ coords: [1000, 1000, 0, 0] }, { coords: [0, 0, 100, -1000] }];

test("havet hamnar väster om strandlinjen och öar blir hål", () => {
  const island = { coords: [-500, 0, -400, 0, -400, 100, -500, 0] };
  const rings = seaRings([...coast().reverse(), island]);
  assert.equal(rings.length, 2);
  assert.ok(pointInRings(-1000, 0, rings), "havet");
  assert.ok(!pointInRings(1000, 0, rings), "land");
  assert.ok(!pointInRings(-420, 20, rings), "ön");
});

test("en strandlinje åt fel håll eller med lucka ger fel", () => {
  const reversed = [{ coords: [100, -1000, 0, 0] }, { coords: [0, 0, 1000, 1000] }];
  assert.throws(() => seaRings(reversed), /nordost/);
  assert.throws(() => seaRings([{ coords: [1000, 1000, 500, 500] }, { coords: [0, 0, 100, -1000] }]), /början/);
});

const line = { type: "LineString", coordinates: [] };
const polygon = { type: "Polygon", coordinates: [] };
const point = { type: "Point", coordinates: [] };

test("kartunderlaget sorteras i rätt slag", () => {
  const cases = [
    [{ leisure: "outdoor_seating", name: "X" }, polygon, { kind: "seating", name: "X" }],
    [{ natural: "water" }, polygon, { kind: "water" }],
    [{ leisure: "park" }, polygon, { kind: "park" }],
    [{ place: "square", name: "Lilla torg" }, polygon, { kind: "square", name: "Lilla torg" }],
    [{ natural: "coastline" }, line, { kind: "coast" }],
    [{ highway: "residential", name: "Gatan" }, line, { kind: "street", class: 3, name: "Gatan" }],
    [{ highway: "footway" }, line, null],
    [{ highway: "footway", name: "Stigen" }, line, { kind: "street", class: 5, name: "Stigen" }],
    [{ highway: "primary", tunnel: "yes" }, line, null],
    [{ highway: "pedestrian", area: "yes" }, line, null],
    [{ natural: "tree" }, point, { kind: "tree" }],
    [{ place: "suburb", name: "Limhamn" }, point, { kind: "label", name: "Limhamn" }],
    [{ building: "yes" }, polygon, null],
  ];
  for (const [tags, geometry, expected] of cases) {
    assert.deepEqual(classifyBasemapFeature(tags, geometry), expected, JSON.stringify(tags));
  }
});

test("en trasig osmium-export ger fel i stället för en tom karta", () => {
  assert.throws(() => processBasemap({}, () => null), /features/);
});
