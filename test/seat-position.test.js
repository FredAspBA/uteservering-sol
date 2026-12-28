import { test } from "node:test";
import assert from "node:assert/strict";
import { assignSeatings, seatPosition } from "../scripts/lib/seat-position.js";
import { venueHorizon } from "../scripts/lib/venue-horizon.js";
import { decodeHorizon, encodeHorizon, statusAt } from "../src/horizon.js";
import { pointInRings } from "../src/geo.js";
import { sunAt } from "../src/sun.js";
import { malmoDate } from "../src/clock.js";
import { box, building, cityOf, near, rect, street } from "./helpers.js";

const venue = (x, y, extra = {}) => ({ id: "node/1", name: "Caféet", x, y, ...extra });
const north = street("Norrgatan", -80, 18, 80, 18);
const south = street("Södergatan", -80, -28, 80, -28);
const east = street("Östergatan", 18, -80, 18, 80);

test("inne i ett hus med gata norrut hamnar platsen norr om fasaden", () => {
  const city = cityOf([box(-10, -10, 10, 10, 10)], [north]);
  const seat = seatPosition(venue(0, 0), city);
  assert.equal(seat.source, "fasad");
  assert.equal(seat.street, "Norrgatan");
  near(assert, seat.y, 13, 0.01);
  near(assert, seat.facingDeg, 0, 0.01);

  const horizon = decodeHorizon(encodeHorizon(venueHorizon(seat, city.buildings)));
  const noon = sunAt(malmoDate("2026-06-21", 13 * 60 + 10));
  assert.equal(statusAt(horizon, noon), "shade", "det egna huset ska skugga mitt på dagen");
});

test("innergården väljs inte när det finns en gata", () => {
  // Punkten ligger 2 m från gården och 10 m från gatufasaden.
  const house = building([rect(-20, -20, 20, 20), rect(-8, -8, 8, 8)], 12);
  const seat = seatPosition(venue(0, -10), cityOf([house], [south]));
  assert.equal(seat.source, "fasad");
  assert.equal(seat.street, "Södergatan");
  near(assert, seat.y, -23, 0.01);
});

test("utan gata tas närmaste fasad men läget kallas osäkert", () => {
  const house = building([rect(-20, -20, 20, 20), rect(-8, -8, 8, 8)], 12);
  const seat = seatPosition(venue(0, -10), cityOf([house]));
  assert.equal(seat.source, "osaker");
  near(assert, seat.y, -5, 0.01);
});

test("i ett hörn vinner gatan i ställets adress", () => {
  const city = cityOf([box(-10, -10, 10, 10, 10)], [north, east]);
  const a = seatPosition(venue(7, 7, { addrStreet: "Östergatan" }), city);
  assert.equal(a.street, "Östergatan");
  near(assert, a.x, 13, 0.01);
  const b = seatPosition(venue(7, 7, { addrStreet: "norrgatan " }), city);
  assert.equal(b.street, "Norrgatan");
  near(assert, b.y, 13, 0.01);
});

test("en inritad uteservering används precis som den är", () => {
  const rings = [rect(30, 30, 36, 34)];
  const city = cityOf([box(-10, -10, 10, 10, 10)], [north], [{ id: "way/9", venueId: "node/1", rings, x: 33, y: 32 }]);
  const seat = seatPosition(venue(0, 0), city);
  assert.equal(seat.source, "yta");
  assert.deepEqual([seat.x, seat.y, seat.rings], [33, 32, rings]);
});

test("djupt inne i ett stort hus blir läget osäkert", () => {
  const seat = seatPosition(venue(0, 0), cityOf([box(-60, -60, 60, 60, 12)], [street("Gatan", -90, 68, 90, 68)]));
  assert.equal(seat.source, "osaker");
});

test("en punkt som redan är ute används som den är", () => {
  const seat = seatPosition(venue(30, 30), cityOf([box(-10, -10, 10, 10, 10)]));
  assert.equal(seat.source, "ute");
  assert.deepEqual([seat.x, seat.y], [30, 30]);
});

test("en punkt tätt intill en vägg skjuts ut till 3 m", () => {
  const house = box(-10, -10, 10, 10, 10);
  const seat = seatPosition(venue(0, 10.5), cityOf([house]));
  near(assert, seat.y, 13, 0.001);
  assert.ok(!pointInRings(seat.x, seat.y, house.rings));
});

test("ett skärmtak räknas inte som ett hus man sitter inne i", () => {
  const roof = box(-10, -10, 10, 10, 3, { type: "roof" });
  const seat = seatPosition(venue(0, 0), cityOf([roof]));
  assert.equal(seat.source, "ute");
});

const area = (id, x, y, name = null) => ({ id, name, rings: [rect(x - 2, y - 2, x + 2, y + 2)], x, y });
const v = (id, x, y, name, extra = {}) => ({ id, name, x, y, ...extra });

test("en namnlös yta går till närmaste stället inom 15 m", () => {
  const s = area("way/1", 0, 0);
  assignSeatings([s], [v("node/far", 14, 0, "B"), v("node/near", 8, 0, "A")]);
  assert.equal(s.venueId, "node/near");
  const t = area("way/2", 0, 0);
  assignSeatings([t], [v("node/1", 20, 0, "A")]);
  assert.equal(t.venueId, undefined);
});

test("samma namn räcker upp till 60 m och går före närhet", () => {
  const s = area("way/1", 0, 0, "Bönan");
  assignSeatings([s], [v("node/near", 5, 0, "Annan"), v("node/same", 50, 0, "Bönan")]);
  assert.equal(s.venueId, "node/same");
});

test("en yta med ett annat namn kopplas inte", () => {
  const s = area("way/1", 0, 0, "Bönan");
  assignSeatings([s], [v("node/1", 5, 0, "Annan")]);
  assert.equal(s.venueId, undefined);
});

test("ett ställe får högst en yta och ungefärliga lägen får ingen", () => {
  const a = area("way/1", 0, 0);
  const b = area("way/2", 10, 0);
  assignSeatings([a, b], [v("node/1", 3, 0, "A")]);
  assert.deepEqual([a.venueId, b.venueId], ["node/1", undefined]);
  const c = area("way/3", 0, 0);
  assignSeatings([c], [v("malmo-register/1", 3, 0, "A", { approximate: true })]);
  assert.equal(c.venueId, undefined);
});

const sidesOf = (seat) => seat.sides.map((s) => s.street);

test("ett hörnhus får en sida per gata, ett hus i raden bara en", () => {
  const corner = seatPosition(venue(5, 7), cityOf([box(-10, -10, 10, 10, 10)], [north, east]));
  assert.equal(corner.street, "Norrgatan");
  assert.deepEqual(sidesOf(corner), ["Östergatan"]);
  near(assert, corner.sides[0].x, 13, 0.01);
  const row = seatPosition(venue(0, 7), cityOf([box(-10, -10, 10, 10, 10)], [north]));
  assert.deepEqual(row.sides, []);
});

test("en sida långt från stället räknas inte", () => {
  // 3 m till Norrgatan, 17 m till Södergatan.
  const seat = seatPosition(venue(0, 7), cityOf([box(-10, -10, 10, 10, 10)], [north, south]));
  assert.deepEqual(sidesOf(seat), []);
});

test("adressgatan är första sidan, men den närmaste följer med", () => {
  const seat = seatPosition(venue(5, 7, { addrStreet: "Östergatan" }), cityOf([box(-10, -10, 10, 10, 10)], [north, east]));
  assert.equal(seat.street, "Östergatan");
  assert.deepEqual(sidesOf(seat), ["Norrgatan"]);
});
