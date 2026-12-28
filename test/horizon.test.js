import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AZ_FROM,
  BINS,
  decodeHorizon,
  encodeHorizon,
  findBlocker,
  horizonAt,
  horizonFromPoint,
  medianHorizon,
  samplePoints,
  statusAt,
} from "../src/horizon.js";
import { buildGrid, pointInRings } from "../src/geo.js";
import { sunPath } from "../src/sun.js";
import { box, building, near, random, rect } from "./helpers.js";

const at = (h, bearing) => h[bearing - AZ_FROM];
const deg = (rad) => (rad * 180) / Math.PI;
const profile = (buildings, x = 0, y = 0) => decodeHorizon(encodeHorizon(horizonFromPoint(x, y, buildings)));

// En tunn vägg 20 m österut, 11 m hög (10 m över den sittande).
const eastWall = box(20, -50, 20.1, 50, 11);

test("en vägg rakt österut ger atan((h-1)/d) i öster och 0 i väster", () => {
  const h = horizonFromPoint(0, 0, [eastWall]);
  near(assert, at(h, 90), deg(Math.atan(10 / 20)), 0.01);
  assert.equal(at(h, 270), 0);
  // Snett: avståndet längs strålen är 20 / sin(bäring).
  near(assert, at(h, 60), deg(Math.atan(10 / (20 / Math.sin(Math.PI / 3)))), 0.01);
});

test("en vägg rakt söderut täcker skarven vid ±180 grader", () => {
  const h = horizonFromPoint(0, 0, [box(-20, -30.1, 20, -30, 11)]);
  near(assert, at(h, 180), deg(Math.atan(10 / 30)), 0.01);
  assert.ok(at(h, 150) > 0 && at(h, 210) > 0);
  assert.equal(at(h, 90), 0);
  assert.equal(at(h, 270), 0);
});

test("en vägg tvärs över norr stör inte söder och syns på båda sidor", () => {
  // Från nordväst till nordost, på 10 m avstånd norrut.
  const h = horizonFromPoint(0, 0, [box(-30, 10, 30, 10.1, 11)]);
  assert.ok(at(h, 45) > 0, "nordost");
  assert.ok(at(h, 315) > 0, "nordväst");
  assert.equal(at(h, 90 + 45), 0);
  assert.equal(at(h, 180), 0);
  assert.equal(at(h, 225), 0);
});

test("ett hus i öster skymmer morgonsolen men inte kvällssolen", () => {
  const h = profile([box(10, -10, 20, 10, 20)]);
  assert.equal(statusAt(h, { altitudeDeg: 25, bearingDeg: 90 }), "shade");
  assert.equal(statusAt(h, { altitudeDeg: 25, bearingDeg: 270 }), "sun");
});

test("mitt på en innergård skymmer huset åt alla håll", () => {
  const house = building([rect(-20, -20, 20, 20), rect(-5, -5, 5, 5)], 16);
  const h = horizonFromPoint(0, 0, [house]);
  for (const b of [45, 90, 135, 180, 225, 270, 315]) assert.ok(at(h, b) > 40, `bäring ${b}: ${at(h, b)}`);
  near(assert, at(h, 180), deg(Math.atan(15 / 5)), 0.01);
});

test("horisonten överlever kodning och avkodning inom en kvarts grad", () => {
  const r = random(1);
  const angles = Float32Array.from({ length: BINS }, () => r() * 60);
  const bytes = decodeHorizon(encodeHorizon(angles));
  assert.equal(bytes.length, 280);
  for (let i = 0; i < BINS; i++) near(assert, horizonAt(bytes, i + AZ_FROM), angles[i], 0.1251, `bin ${i}`);
  assert.equal(horizonAt(bytes, 10), 0);
  assert.equal(horizonAt(bytes, 340), 0);
});

test("sol under horisonten ger natt", () => {
  assert.equal(statusAt(new Uint8Array(BINS), { altitudeDeg: -1, bearingDeg: 90 }), "night");
});

test("solen rör sig aldrig utanför de sparade bäringarna", () => {
  for (const day of ["2026-06-21", "2026-12-21", "2026-03-20"]) {
    for (const s of sunPath(day)) {
      if (s.altitudeDeg <= 0) continue;
      assert.ok(s.bearingDeg >= AZ_FROM && s.bearingDeg <= 319, `${day}: ${s.bearingDeg}`);
    }
  }
});

test("findBlocker säger samma sak som profilen i slumpade kvarter", () => {
  const r = random(7);
  let shade = 0;
  let sun = 0;
  for (let scene = 0; scene < 20; scene++) {
    const buildings = Array.from({ length: 25 }, () => {
      const x = -400 + r() * 800;
      const y = -400 + r() * 800;
      return box(x, y, x + 5 + r() * 40, y + 5 + r() * 40, 2 + r() * 40);
    });
    const grid = buildGrid(buildings);
    for (let p = 0; p < 10; p++) {
      const x = -150 + r() * 300;
      const y = -150 + r() * 300;
      if (buildings.some((b) => pointInRings(x, y, b.rings))) continue;
      const h = profile(buildings, x, y);
      for (let k = 0; k < 20; k++) {
        // Hela grader, så att profilens avrundning inte spelar in.
        const position = { bearingDeg: AZ_FROM + Math.floor(r() * BINS), altitudeDeg: 1 + r() * 56 };
        if (Math.abs(position.altitudeDeg - horizonAt(h, position.bearingDeg)) < 0.25) continue;
        const status = statusAt(h, position);
        const blocker = findBlocker(x, y, position, grid);
        assert.equal(blocker ? "shade" : "sun", status, `scen ${scene}, punkt ${x},${y}, ${JSON.stringify(position)}`);
        if (blocker) shade++;
        else sun++;
      }
    }
  }
  assert.ok(shade > 100 && sun > 100, `för ensidigt test: ${shade} skugga, ${sun} sol`);
});

test("findBlocker pekar ut huset som når högst och hur högt det måste vara", () => {
  const low = box(10, -5, 15, 5, 8);
  const tall = box(30, -5, 35, 5, 40);
  const hit = findBlocker(0, 0, { altitudeDeg: 20, bearingDeg: 90 }, buildGrid([low, tall]));
  assert.equal(hit.building, tall);
  near(assert, hit.distance, 30, 0.001);
  near(assert, hit.requiredHeight, 30 * Math.tan((20 * Math.PI) / 180) + 1, 0.001);
});

test("medianen kräver att minst hälften av punkterna har sol", () => {
  const f = (v) => new Float32Array(BINS).fill(v);
  assert.equal(medianHorizon([f(30), f(0), f(0)])[0], 0);
  assert.equal(medianHorizon([f(30), f(30), f(0)])[0], 30);
});

test("punkter längs fasaden som hamnar i ett hus räknas bort", () => {
  // Fasaden vetter norrut, så punkterna ligger 4 m öster och väster.
  const points = samplePoints([0, 0], 0, [box(2, -5, 10, 5, 10)]);
  assert.equal(points.length, 2);
  near(assert, points[1][0], -4, 1e-9);
});
