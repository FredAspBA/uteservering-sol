import { test } from "node:test";
import assert from "node:assert/strict";
import { rank, searchKey } from "../src/ranking.js";
import { cloudBand, curvePath, sliderRange } from "../src/curve.js";
import { verdict } from "../src/card.js";
import { momentOf } from "../src/day.js";

const entry = (name, { left = 0, part = false, status = left ? "sun" : "shade", next = null, distance = null, open = null, favorite = false, leafShade = 0, leafUntil = null, ...venue } = {}) => ({
  venue: { id: name, name, source: "fasad", outdoorSource: "osm", ...venue },
  moment: { status, left, next, until: null, part },
  distance,
  open,
  favorite,
  leafShade,
  leafUntil,
  search: searchKey(name),
});
const names = (entries, options = {}) => rank(entries, { filters: new Set(), query: "", sort: "best", ...options }).map((e) => e.venue.name);

test("bäst just nu: sol först, sedan sol senare, sist ingen sol", () => {
  assert.deepEqual(names([entry("aldrig"), entry("senare", { next: [900, 960] }), entry("nu", { left: 60 })]), ["nu", "senare", "aldrig"]);
});

test("stängda, obekräftade och osäkra ställen hamnar efter säkra", () => {
  const list = [
    entry("stängd", { left: 300, open: { open: false } }),
    entry("obekräftad", { left: 300, outdoorSource: undefined }),
    entry("osäkert läge", { left: 300, source: "osaker" }),
    entry("säker", { left: 60 }),
  ];
  assert.equal(names(list)[0], "säker");
  assert.equal(names(list).at(-1), "stängd");
  assert.equal(names(list, { sort: "longest" }).at(-1), "osäkert läge");
});

test("ett ställe under träd hamnar efter ett öppet", () => {
  const list = [entry("under träden", { left: 300, leafShade: 90 }), entry("lite träd", { left: 90, leafShade: 20 }), entry("öppet", { left: 60 })];
  assert.deepEqual(names(list), ["lite träd", "öppet", "under träden"]);
  assert.deepEqual(names(list, { sort: "longest" }), ["lite träd", "öppet", "under träden"]);
});

test("står solen bakom löv just då hamnar stället efter ett öppet", () => {
  const list = [entry("bakom löv", { left: 300, leafUntil: 1100 }), entry("öppet", { left: 60 })];
  assert.deepEqual(names(list), ["öppet", "bakom löv"]);
});

test("nära mig: ett säkert ställe får ligga lite längre bort", () => {
  const list = [entry("osäkert nära", { left: 60, distance: 100, outdoorSource: undefined }), entry("säkert", { left: 60, distance: 300 }), entry("långt", { left: 60, distance: 900 })];
  assert.deepEqual(names(list), ["säkert", "osäkert nära", "långt"]);
  assert.deepEqual(names(list, { sort: "nearest" }), ["osäkert nära", "säkert", "långt"]);
});

test("sol på alla sidor går före sol på en sida, som går före skugga", () => {
  const list = [entry("en sida", { left: 300, part: true }), entry("skugga", { next: [900, 960] }), entry("alla sidor", { left: 60 })];
  assert.deepEqual(names(list), ["alla sidor", "en sida", "skugga"]);
  assert.deepEqual(names(list, { filters: new Set(["sun"]) }), ["alla sidor", "en sida"]);
});

test("filter och sökning gäller samtidigt", () => {
  const list = [entry("Café Rost", { left: 60, alcohol: "yes" }), entry("Café Mån", { alcohol: "yes" }), entry("Bar Rost", { left: 60 })];
  assert.deepEqual(names(list, { query: "cafe", filters: new Set(["sun"]) }), ["Café Rost"]);
  assert.deepEqual(names(list, { query: "rost caf" }), ["Café Rost"]);
  assert.deepEqual(names(list, { filters: new Set(["alcohol"]), sort: "name" }), ["Café Mån", "Café Rost"]);
  assert.deepEqual(names(list, { filters: new Set(["open"]) }), []); // okända tider räknas inte som öppet
});

test("kurvan visar andelen ställen med sol", () => {
  const range = { from: 600, to: 700 };
  const heights = curvePath([[[620, 660]], [[640, 700]]], range)
    .match(/L[\d.]+ [\d.]+/g)
    .slice(0, 11)
    .map((p) => 100 - Number(p.split(" ")[1]));
  const at = (minutes) => heights[(minutes - range.from) / 10];
  assert.equal(at(610), 0);
  assert.equal(at(620), 48); // ett av två
  assert.equal(at(650), 96); // båda
  assert.equal(at(670), 48);
});

test("reglaget täcker hela dagen, och moln utan prognos ritas inte", () => {
  for (const day of ["2026-06-21", "2026-12-21"]) {
    const { from, to } = sliderRange(day);
    assert.ok(from % 30 === 0 && to % 30 === 0 && from < to);
  }
  const range = { from: 600, to: 750 };
  assert.deepEqual(cloudBand(range, () => null), []);
  const band = cloudBand(range, () => 0);
  assert.equal(band.length, 3);
  assert.ok(Math.abs(band.reduce((sum, b) => sum + b.w, 0) - 1000) < 1e-6);
});

test("kortets besked i alla lägen", () => {
  const say = (moment) => verdict({ venue: { sides: [{ label: null }] }, moment: { nextSide: moment.next ? 0 : -1, ...moment } }, 600);
  assert.deepEqual(say({ status: "sun", until: 730 }), { title: "Sol till 12:10", detail: "2 h 10 min kvar" });
  assert.deepEqual(say({ status: "shade", next: [700, 800] }), { title: "Sol från 11:40", detail: "till 13:20" });
  assert.equal(say({ status: "shade", next: null }).title, "Skugga");
  assert.equal(say({ status: "night", next: null }).title, "Mörkt");
});

test("kortets besked när serveringen kan ligga på flera sidor", () => {
  const venue = { sides: ["Kalendegatan", "Stora Nygatan", "söder"].map((label) => ({ label })) };
  const day = (minutes, ...lists) => {
    const v = { sides: venue.sides.slice(0, lists.length) };
    return verdict({ venue: v, moment: momentOf(lists, { altitudeDeg: 30 }, minutes) }, minutes);
  };
  assert.deepEqual(day(610, [[600, 700]], [[800, 900]]), { title: "Sol på en sida", detail: "mot Kalendegatan till 11:40" });
  assert.deepEqual(day(500, [[600, 700]], [[550, 590]]), { title: "Sol från 09:10", detail: "mot Stora Nygatan till 09:50" });
  assert.deepEqual(day(610, [[600, 700]], [[600, 660]]), { title: "Sol till 11:00", detail: "50 min kvar" });
  assert.deepEqual(day(610, [[600, 700]], [[600, 660]], []), { title: "Sol på 2 av 3 sidor", detail: "inte mot söder" });
});
