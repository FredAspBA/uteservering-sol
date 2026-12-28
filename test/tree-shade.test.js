import { test } from "node:test";
import assert from "node:assert/strict";
import { BINS } from "../src/horizon.js";
import { hasLeaves, leafIntervals, sunIntervals } from "../src/day.js";
import { LEAF_BINS, decodeLeaf, encodeLeaf, leafAt } from "../src/leaf.js";
import { mergeTrees, parseTrees } from "../scripts/lib/city-trees.js";
import { crownBlocks, leafSpans, treeHeight, treeShade } from "../scripts/lib/tree-shade.js";
import { crownsFromArea, fromSweref1330 } from "../scripts/lib/tree-canopy.js";
import { likelySeats } from "../scripts/lib/venue-horizon.js";
import { box, cityOf, rect } from "./helpers.js";

const open = new Float32Array(BINS);
const tree = (x, y, crown) => ({ x, y, crown });

test("under kronan är det skugga, bredvid beror det på solens höjd", () => {
  // Inte 100: låg kvällssol går in under en krona som börjar 3 m upp.
  const under = treeShade([[0, 0]], open, [tree(0, 0, 12)]);
  assert.ok(under > 75 && under < 90, `${under} %`);
  assert.equal(treeShade([[0, 0]], open, []), 0);
  // Trädet står 20 m söderut och är 13,4 m högt.
  const south = tree(0, -20, 8);
  const slope = (deg) => Math.tan((deg * Math.PI) / 180);
  assert.equal(crownBlocks(0, 0, south, 0, -1, slope(20)), true);
  assert.equal(crownBlocks(0, 0, south, 0, -1, slope(50)), false); // solen går över
  assert.equal(crownBlocks(0, 0, south, 0, -1, slope(2)), false); // solen går under kronan
  assert.equal(crownBlocks(0, 0, south, 0, 1, slope(20)), false); // solen står i norr
  assert.equal(crownBlocks(0, 0, south, -1, 0, slope(20)), false); // solen står i väster
  assert.ok(treeHeight(30) <= 28);
});

test("ett träd norrut spelar ingen roll, ett söderut tar en del", () => {
  assert.equal(treeShade([[0, 0]], open, [tree(0, 15, 8)]), 0);
  const south = treeShade([[0, 0]], open, [tree(0, -8, 8)]);
  assert.ok(south > 5 && south < 60, `${south} %`);
});

test("sol som husen redan skymmer räknas inte", () => {
  assert.equal(treeShade([[0, 0]], new Float32Array(BINS).fill(90), [tree(0, 0, 12)]), 0);
});

test("trädfilen: citerade fält, saknad bredd och felskriven bredd", () => {
  const csv = [
    "\ufeffobjnr,svenskt namn,planteringsår,krondiameter,geom_wkt",
    '2,"Lind, bred",1950,10,POINT Z (13.0 55.6 0)',
    "1,Bok,1951,8,POINT Z (13.1 55.6 0)",
    "3,Bok,1952,,POINT Z (13.2 55.6 0)",
    "4,Bok,1953,300,POINT Z (13.3 55.6 0)",
    "5,Ask,2024,,POINT Z (13.4 55.6 0)",
    "6,Ask,2024,1,",
  ].join("\r\n");
  assert.deepEqual(parseTrees(csv), [
    [13.1, 55.6, 8],
    [13, 55.6, 10],
    [13.2, 55.6, 10, 1],
    [13.3, 55.6, 10, 1],
    [13.4, 55.6, 4, 1],
  ]);
  assert.throws(() => parseTrees("a,b\n1,2"), /saknas/);
});

test("träden är kala på vintern", () => {
  assert.deepEqual(["2026-04-30", "2026-05-01", "2026-10-31", "2026-11-01"].map(hasLeaves), [false, true, true, false]);
});

test("klockslag ges bara när nästan alla tänkbara platser ligger bakom kronan", () => {
  const seats = [[-6, 0], [0, 0], [6, 0]];
  const day = "2026-06-20";
  const sun = sunIntervals(new Uint8Array(BINS), day);
  const times = (trees) => {
    const spans = leafSpans(seats, trees);
    if (!spans) return [];
    assert.equal(spans.length, LEAF_BINS);
    const leaf = decodeLeaf(encodeLeaf(spans));
    assert.deepEqual([...leaf], spans.flat());
    return leafIntervals(leaf, sun, day);
  };
  // En smal krona skymmer en av platserna, en bred skymmer alla.
  assert.deepEqual(times([tree(0, -12, 6)]), []);
  const wide = times([tree(0, -12, 24)]);
  assert.equal(wide.length, 1);
  assert.ok(wide[0][0] < 13 * 60 && wide[0][1] > 13 * 60, `söder är cirka kl 13: ${wide}`);
  assert.deepEqual(leafIntervals(decodeLeaf(encodeLeaf(leafSpans(seats, [tree(0, -12, 24)]))), sun, "2026-12-20"), []);
  assert.equal(leafSpans(seats, []), null);
});

test("lövtiderna ligger inom soltiderna", () => {
  const leaf = decodeLeaf(encodeLeaf(Array.from({ length: LEAF_BINS }, () => [1, 58])));
  assert.deepEqual(leafIntervals(leaf, [[600, 700]], "2026-07-01"), [[600, 700]]);
  assert.deepEqual(leafIntervals(null, [[600, 700]], "2026-07-01"), []);
  assert.equal(leafAt(leaf, { altitudeDeg: 30, bearingDeg: 20 }), false); // utanför profilen
  assert.equal(leafAt(leaf, { altitudeDeg: 30, bearingDeg: 180 }), true);
  assert.equal(leafAt(decodeLeaf(encodeLeaf(Array.from({ length: LEAF_BINS }, () => [0, 0]))), { altitudeDeg: 0, bearingDeg: 180 }), false);
});

test("tänkbara platser: längs och ut från fasaden, aldrig inne i ett hus", () => {
  const { buildings } = cityOf([box(-20, 0, 20, 10, 12)]); // fasaden vetter mot söder
  const seats = likelySeats({ x: 0, y: -3, facingDeg: 180 }, buildings);
  assert.equal(seats.length, 9);
  assert.deepEqual([Math.min(...seats.map((s) => s[1])), Math.max(...seats.map((s) => s[1]))].map(Math.round), [-7, -2]);
  assert.ok(likelySeats({ x: 0, y: -3, facingDeg: null }, buildings).every(([, y]) => y < 0));
});

test("SWEREF 99 13 30 blir rätt lon/lat", () => {
  // Facit från PROJ (EPSG:3008 → 4326).
  const [lon, lat] = fromSweref1330(125307.035133609, 6157544.203177279);
  assert.ok(Math.abs(lon - 13.108854123122) < 1e-9 && Math.abs(lat - 55.541140782123) < 1e-9, `${lon}, ${lat}`);
});

test("en kronyta blir runda kronor, utan de träd som redan är inventerade", () => {
  const round = [Array.from({ length: 32 }, (_, i) => [4 * Math.cos((i * Math.PI) / 16), 4 * Math.sin((i * Math.PI) / 16)]).flat()];
  const [crown, ...rest] = crownsFromArea(round);
  assert.ok(Math.hypot(crown.x, crown.y) < 0.6 && Math.abs(crown.crown - 8) < 1, JSON.stringify(crown));
  assert.ok(rest.every((c) => c.crown <= crown.crown));
  assert.deepEqual(crownsFromArea(round, [tree(0, 0, 8)]), []);
  assert.deepEqual(crownsFromArea([rect(0, 0, 40, 2)]), []); // en häck
  // En trädrad delas upp, och kronorna håller sig inne på ytan.
  const row = crownsFromArea([rect(0, 0, 60, 8)]);
  assert.ok(row.length >= 7, `${row.length} kronor`);
  for (const { x, y, crown: w } of row) assert.ok(x - w / 2 > -0.5 && x + w / 2 < 60.5 && y - w / 2 > -0.5 && y + w / 2 < 8.5 && w <= 10);
  // Ett hål i ytan är inte träd.
  const holed = crownsFromArea([rect(0, 0, 30, 30), rect(10, 10, 20, 20)]);
  assert.ok(holed.length && holed.every((c) => !(c.x > 10 && c.x < 20 && c.y > 10 && c.y < 20)));
});

test("lasern ersätter gissade kronbredder men inte mätta", () => {
  const at = (x, crown, guessed) => ({ x, y: 0, crown, guessed, bbox: [x, 0, x, 0] });
  const widths = (inventory, laser) => mergeTrees(inventory, laser).map((t) => [t.x, t.crown]).sort((a, b) => a[0] - b[0]);
  const laser = [at(0.5, 4)];
  assert.deepEqual(widths([at(0, 11, true)], laser), [[0.5, 4]]); // beskuret träd: laserns bredd gäller
  assert.deepEqual(widths([at(0, 11, false)], laser), [[0, 11], [0.5, 4]]);
  assert.deepEqual(widths([at(50, 11, true)], laser), [[0.5, 4], [50, 3]]); // lasern ser inget där
  assert.deepEqual(widths([at(50, 11, true)], []), [[50, 11]]); // ingen laserfil
});

test("korta glapp i lövskuggan slås ihop, men aldrig över husens skugga", () => {
  const all = decodeLeaf(encodeLeaf(Array.from({ length: LEAF_BINS }, () => [1, 58])));
  assert.deepEqual(leafIntervals(all, [[600, 700], [720, 800]], "2026-07-01"), [[600, 700], [720, 800]]);
  assert.deepEqual(leafIntervals(all, [[600, 620]], "2026-07-01"), []);
});
