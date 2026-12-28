// Mäter hur bra scripts/lib/seat-position.js gissar var gästerna sitter.
//
//   node scripts/validate-seat-position.js
//
// Två oberoende facit:
//   A. Adressen. Ställen med addr:street får gissa UTAN att se adressen.
//      Hur ofta vetter den valda fasaden mot rätt gata?
//   B. Inritade uteserveringar i OSM. Stället bredvid får gissa utan att se
//      ytan. Hur långt ifrån hamnar gissningen, och hur ofta blir
//      sol/skugga densamma?
//
// Appen visar solen för varje tänkbar sida av huset (seat.sides). Därför mäts
// även hur ofta rätt gata finns med bland sidorna, och hur ofta svaret stämmer
// när alla sidor är överens.
//
// Båda jämförs med den gamla metoden (punkten inne i huset, det egna huset
// borträknat), räknat över alla soltimmar fyra dagar på säsongen.

import SunCalc from "suncalc";
import { loadCity, loadVenues } from "./lib/city.js";
import { assignSeatings, seatPosition } from "./lib/seat-position.js";
import { venueHorizon } from "./lib/venue-horizon.js";
import { horizonFromPoint, statusAt, encodeHorizon, decodeHorizon } from "../src/horizon.js";
import { pointInRings } from "../src/geo.js";

const DAYS = ["2026-04-20", "2026-05-25", "2026-07-10", "2026-09-05"];
const DEG = 180 / Math.PI;

const moments = DAYS.flatMap((d) => {
  const out = [];
  for (let m = 8 * 60; m <= 21 * 60; m += 15) {
    const date = new Date(`${d}T00:00:00+02:00`);
    date.setMinutes(date.getMinutes() + m);
    const p = SunCalc.getPosition(date, 55.6, 13);
    const altitudeDeg = p.altitude * DEG;
    if (altitudeDeg > 0) out.push({ altitudeDeg, bearingDeg: (p.azimuth * DEG + 180 + 360) % 360 });
  }
  return out;
});

const city = await loadCity();
const venues = await loadVenues();
const blind = { ...city, seatings: [] };
const asBytes = (h) => decodeHorizon(encodeHorizon(h));

/** Gamla appen: stråle från punkten, huset den ligger i räknas inte. */
function oldHorizon(v) {
  const near = city.buildings.query(v.x - 500, v.y - 500, v.x + 500, v.y + 500);
  return asBytes(horizonFromPoint(v.x, v.y, near.filter((b) => !pointInRings(v.x, v.y, b.rings))));
}
const newHorizon = (seat) => asBytes(venueHorizon(seat, city.buildings));
const agreement = (a, b) => moments.filter((s) => statusAt(a, s) === statusAt(b, s)).length / moments.length;
const sunShare = (h) => moments.filter((s) => statusAt(h, s) === "sun").length / moments.length;
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sidesOf = (seat) => [seat, ...(seat.sides ?? [])];
const pct = (v) => `${(100 * v).toFixed(1)} %`;

// ---------- A: gatan ----------
const norm = (s) => (s || "").toLowerCase().trim();
let right = 0;
let wrong = 0;
let none = 0;
let among = 0;
let sideCount = 0;
const oldAgree = [];
const newAgree = [];
for (const v of venues) {
  if (v.approximate || !v.properties["addr:street"]) continue;
  const truth = seatPosition(v, blind);
  if (truth.source !== "fasad" || norm(truth.street) !== norm(v.addrStreet)) continue; // adressgatan syns inte från huset
  const guess = seatPosition({ ...v, addrStreet: "" }, blind);
  if (!guess.street) none++;
  else if (norm(guess.street) === norm(v.addrStreet)) right++;
  else wrong++;
  const streets = sidesOf(guess).map((s) => norm(s.street));
  sideCount += streets.length;
  if (streets.includes(norm(v.addrStreet))) among++;
  const t = newHorizon(truth);
  oldAgree.push(agreement(oldHorizon(v), t));
  newAgree.push(agreement(newHorizon(guess), t));
}
console.log(`A. Rätt gata utan att se adressen: ${right} av ${right + wrong + none} (${pct(right / (right + wrong + none))}), fel gata ${wrong}, ingen gata ${none}`);
console.log(`   Rätt gata bland sidorna: ${among} (${pct(among / oldAgree.length)}), ${(sideCount / oldAgree.length).toFixed(2)} sidor per ställe`);
console.log(`   Samma sol/skugga som framför adressgatans fasad: gamla metoden ${pct(mean(oldAgree))}, blind gissning ${pct(mean(newAgree))}`);

// ---------- B: inritade ytor ----------
assignSeatings(city.seatings, venues);
const dists = [];
const oldB = [];
const newB = [];
let agreed = 0;
let agreedRight = 0;
for (const s of city.seatings) {
  const v = s.venueId && venues.find((x) => x.id === s.venueId);
  if (!v) continue;
  const guess = seatPosition(v, blind);
  const truth = newHorizon(s);
  dists.push(Math.hypot(guess.x - s.x, guess.y - s.y));
  oldB.push(agreement(oldHorizon(v), truth));
  newB.push(agreement(newHorizon(guess), truth));
  const sides = sidesOf(guess).map(newHorizon);
  for (const m of moments) {
    const statuses = new Set(sides.map((h) => statusAt(h, m)));
    if (statuses.size > 1) continue;
    agreed++;
    if (statuses.has(statusAt(truth, m))) agreedRight++;
  }
  console.log(`   ${v.name}: ${dists.at(-1).toFixed(1)} m ifrån, ${guess.source}. Rätt sol/skugga: gammal ${pct(oldB.at(-1))}, ny ${pct(newB.at(-1))}`);
}
dists.sort((a, b) => a - b);
console.log(`B. ${dists.length} inritade ytor. Median ${dists[dists.length >> 1]?.toFixed(1)} m ifrån. Rätt sol/skugga: gammal ${pct(mean(oldB))}, ny ${pct(mean(newB))}`);

console.log(`   Alla sidor överens ${pct(agreed / (moments.length * dists.length))} av tiden, och då rätt i ${pct(agreedRight / agreed)}`);
console.log(`   Solandel på alla ${city.seatings.length} inritade ytor: ${pct(mean(city.seatings.map((s) => sunShare(newHorizon(s)))))}`);

// ---------- Hela listan ----------
const sources = {};
const oldShare = [];
const newShare = [];
for (const v of venues) {
  const seat = seatPosition(v, city);
  sources[seat.source] = (sources[seat.source] ?? 0) + 1;
  oldShare.push(sunShare(oldHorizon(v)));
  newShare.push(sunShare(newHorizon(seat)));
}
console.log(`C. Lägen: ${JSON.stringify(sources)}. Andel "sol" kl. 8–21, april–september: gammal ${pct(mean(oldShare))}, ny ${pct(mean(newShare))}`);
