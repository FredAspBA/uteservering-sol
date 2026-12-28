import { test } from "node:test";
import assert from "node:assert/strict";
import { groupOf, matches, pickTop, searchKey, sorted } from "../src/ranking.js";
import { cloudGradient, hourMarks, positionIn, sliderRange, sunGradient } from "../src/timeline.js";
import { verdict } from "../src/place.js";
import { metaText, timeText } from "../src/rows.js";
import { momentOf } from "../src/day.js";

const entry = (name, { left = 0, part = false, stay = left, status = left ? "sun" : "shade", next = null, distance = null, open = null, favorite = false, leafShade = 0, leafUntil = null, ...venue } = {}) => ({
  venue: { id: name, name, source: "fasad", outdoorSource: "osm", x: 0, y: 0, sides: [{ label: null }], ...venue },
  moment: { status, left, stay, next, until: null, part, nextSide: next ? 0 : -1, sides: [{ status }] },
  distance,
  open,
  favorite,
  leafShade,
  leafUntil,
  search: searchKey(name),
});
const names = (list) => list.map((e) => e.venue.name);
const best = (list) => names(sorted(list, "best"));
const found = (list, { query = "", filters = [] } = {}) => names(list.filter((e) => matches(e, new Set(filters), searchKey(query))));

test("stängda, obekräftade och osäkra ställen hamnar efter säkra", () => {
  const list = [
    entry("stängd", { left: 300, open: { open: false } }),
    entry("obekräftad", { left: 300, outdoorSource: undefined }),
    entry("osäkert läge", { left: 300, source: "osaker" }),
    entry("säker", { left: 60 }),
  ];
  assert.equal(best(list)[0], "säker");
  assert.equal(best(list).at(-1), "stängd");
});

test("ett ställe under träd hamnar efter ett öppet", () => {
  const list = [entry("under träden", { left: 300, leafShade: 90 }), entry("lite träd", { left: 90, leafShade: 20 }), entry("öppet", { left: 60 })];
  assert.deepEqual(best(list), ["lite träd", "öppet", "under träden"]);
});

test("står solen bakom löv just då hamnar stället efter ett öppet", () => {
  const list = [entry("bakom löv", { left: 300, leafUntil: 1100 }), entry("öppet", { left: 60 })];
  assert.deepEqual(best(list), ["öppet", "bakom löv"]);
});

test("lövskuggans klockslag står på raden och i beskedet", () => {
  const e = entry("bakom löv", { left: 100, leafShade: 90, leafUntil: 1125 });
  e.moment.until = 1145;
  assert.match(metaText(e), /trolig lövskugga till 18:45$/);
  assert.doesNotMatch(metaText(e), /mycket lövskugga/);
  assert.match(verdict(e, {}).detail, /Till 18:45 skymmer löv troligen solen\.$/);
});

test("sol på alla sidor går före sol på en sida", () => {
  const list = [entry("en sida", { left: 300, part: true, sides: [{ label: "norr" }, { label: "söder" }] }), entry("alla sidor", { left: 60 })];
  assert.deepEqual(best(list), ["alla sidor", "en sida"]);
});

test("nära mig: ett säkert ställe får ligga lite längre bort", () => {
  const list = [entry("osäkert nära", { left: 60, distance: 100, outdoorSource: undefined }), entry("säkert", { left: 60, distance: 300 }), entry("långt", { left: 60, distance: 900 })];
  assert.deepEqual(names(sorted(list, "near")), ["säkert", "osäkert nära", "långt"]);
});

test("grupperna i listan går efter hur länge solen stannar", () => {
  assert.equal(groupOf(entry("a", { left: 120 })), "long");
  assert.equal(groupOf(entry("b", { left: 119 })), "short");
  // Mycket sol totalt i dag, men strax skugga: hör inte hemma i den första.
  assert.equal(groupOf(entry("c", { left: 300, stay: 20 })), "short");
  assert.equal(groupOf(entry("d", { next: [900, 960] })), "later");
  assert.equal(groupOf(entry("e")), "none");
});

test("de tre nålarna sprids ut, men fylls på när det är tätt", () => {
  const list = [entry("ett", { x: 0 }), entry("granne", { x: 10 }), entry("två", { x: 100 }), entry("tre", { x: 200 }), entry("fyra", { x: 300 })];
  assert.deepEqual(names(pickTop(list)), ["ett", "granne", "två"]);
  assert.deepEqual(names(pickTop(list, { spread: 50 })), ["ett", "två", "tre"]);
  assert.deepEqual(names(pickTop(list.slice(0, 3), { spread: 50 })), ["ett", "två", "granne"]);
  assert.deepEqual(pickTop([]), []);
});

test("det som är osäkert skrivs ut på raden", () => {
  const text = metaText(entry("a", { left: 60, distance: 123, type: "pub", street: "Lilla Torg", open: { open: false }, outdoorSource: undefined, source: "osaker", leafShade: 80 }));
  assert.equal(text, "120\u00a0m, Pub, Lilla Torg, stängt, uteservering ej bekräftad, osäkert läge, mycket lövskugga");
  assert.equal(metaText(entry("b", { left: 60, type: "bar" })), "Bar");
  assert.equal(timeText(entry("c", { next: [980, 1000] })), "från 16:20");
  assert.equal(timeText(entry("d")), "");
});

test("filter och sökning gäller samtidigt", () => {
  const list = [entry("Café Rost", { left: 60, alcohol: "yes" }), entry("Café Mån", { alcohol: "yes" }), entry("Bar Rost", { left: 60 })];
  assert.deepEqual(found(list, { query: "cafe" }), ["Café Rost", "Café Mån"]);
  assert.deepEqual(found(list, { query: "rost caf" }), ["Café Rost"]);
  assert.deepEqual(found(list, { query: "rost", filters: ["alcohol"] }), ["Café Rost"]);
  assert.deepEqual(found(list, { filters: ["open"] }), []); // okända tider räknas inte som öppet
});

test("reglaget går från soluppgång till solnedgång", () => {
  assert.deepEqual(sliderRange("2026-06-18"), { from: 260, to: 1315 });
  for (const day of ["2026-06-21", "2026-12-21"]) {
    const { from, to } = sliderRange(day);
    assert.ok(from % 5 === 0 && to % 5 === 0 && from < to);
  }
  const range = { from: 600, to: 700 };
  assert.equal(positionIn(range, 625), 25);
  assert.equal(positionIn(range, 1200), 100);
  assert.deepEqual(hourMarks({ from: 520, to: 940 }).map((m) => m.hour), [9, 12, 15]);
});

test("dagsremsan är gul precis när det är sol", () => {
  const range = { from: 600, to: 700 };
  assert.equal(sunGradient([], range, "gul"), "none");
  assert.equal(sunGradient([[620, 650]], range, "gul"), "linear-gradient(to right, transparent 20%, gul 20%, gul 50%, transparent 50%)");
});

test("moln utan prognos ritas inte", () => {
  const range = { from: 600, to: 720 };
  assert.equal(cloudGradient(range, () => null), null);
  assert.equal(cloudGradient(range, (m) => (m === 600 ? 100 : 0)), "linear-gradient(to right, rgb(255, 196, 0) 0%, rgb(141, 151, 181) 50%, rgb(141, 151, 181) 100%)");
});

test("beskedet i alla lägen", () => {
  const say = (moment, o) => verdict({ venue: { sides: [{ label: null }] }, moment: { nextSide: moment.next ? 0 : -1, sides: [moment], ...moment } }, o);
  const house = (own, extra) => ({ own, distance: 42.6, building: { name: null, street: "Skolgatan", ...extra } });
  const sun = { status: "sun", until: 730, stay: 130 };
  assert.deepEqual(say(sun, { nextBlocker: house(false) }), { title: "Sol till 12:10", detail: "2 h 10 min kvar. Sedan skuggar ett hus på Skolgatan, 43 m bort." });
  assert.match(say(sun, { nextBlocker: house(true) }).detail, /Sedan skuggar det egna huset\.$/);
  assert.match(say(sun).detail, /Sedan kommer skuggan\.$/); // husen är inte laddade än
  assert.match(say(sun, { nextBlocker: house(false), sunset: 740 }).detail, /Sedan går solen ner\.$/);
  assert.deepEqual(say({ status: "shade", next: [700, 800] }, { blocker: house(false, { name: "Rådhuset" }) }), {
    title: "Skugga till 11:40",
    detail: "Skuggas av Rådhuset, 43 m bort. Sedan sol i 1 h 40 min.",
  });
  assert.equal(say({ status: "shade", next: null }).title, "Ingen mer sol i dag");
  assert.equal(say({ status: "shade", next: null }, { today: false }).title, "Ingen mer sol den dagen");
  assert.equal(say({ status: "night", next: [540, 600] }).title, "Sol från 09:00");
  assert.deepEqual(say({ status: "night", next: null }, { tomorrow: [[600, 660], [700, 760]] }), {
    title: "Solen är nere",
    detail: "I morgon är det sol 10:00–11:00 och 11:40–12:40.",
  });
  assert.match(say({ status: "night", next: null }).detail, /når solen inte hit/);
});

test("beskedet och raden när serveringen kan ligga på flera sidor", () => {
  const labels = ["Kalendegatan", "Stora Nygatan", "söder"];
  const day = (minutes, ...lists) => {
    const moment = momentOf(lists, { altitudeDeg: 30 }, minutes);
    const e = entry("a", { sides: labels.slice(0, lists.length).map((label) => ({ label })) });
    Object.assign(e, { moment });
    return { ...verdict(e, {}), row: metaText(e), time: timeText(e) };
  };
  assert.deepEqual(day(610, [[600, 700]], [[800, 900]]), {
    title: "Sol på en sida",
    detail: "Mot Kalendegatan till 11:40. Skugga mot Stora Nygatan.",
    row: "sol bara mot Kalendegatan",
    time: "till 11:40",
  });
  assert.deepEqual(day(500, [[600, 700]], [[550, 590]]), {
    title: "Skugga till 09:10",
    detail: "Husen runt om skuggar. Sedan sol mot Stora Nygatan i 40 min.",
    row: "först mot Stora Nygatan",
    time: "från 09:10",
  });
  // Klockslaget gäller den första sidan som tappar solen.
  assert.deepEqual(day(610, [[600, 700]], [[600, 660]]), {
    title: "Sol till 11:00",
    detail: "50 min kvar. Sedan kommer skuggan mot Stora Nygatan, senare mot resten.",
    row: "",
    time: "till 11:00",
  });
  const two = day(610, [[600, 700]], [[600, 660]], []);
  assert.equal(two.title, "Sol på 2 av 3 sidor");
  assert.equal(two.detail, "Mot Kalendegatan och Stora Nygatan som längst till 11:40. Skugga mot söder.");
  assert.equal(two.row, "sol bara mot Kalendegatan och Stora Nygatan");
});
