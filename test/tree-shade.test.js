import { test } from "node:test";
import assert from "node:assert/strict";
import { BINS } from "../src/horizon.js";
import { hasLeaves } from "../src/day.js";
import { parseTrees } from "../scripts/lib/city-trees.js";
import { crownBlocks, treeHeight, treeShade } from "../scripts/lib/tree-shade.js";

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
    [13.2, 55.6, 10],
    [13.3, 55.6, 10],
    [13.4, 55.6, 4],
  ]);
  assert.throws(() => parseTrees("a,b\n1,2"), /saknas/);
});

test("träden är kala på vintern", () => {
  assert.deepEqual(["2026-04-30", "2026-05-01", "2026-10-31", "2026-11-01"].map(hasLeaves), [false, true, true, false]);
});
