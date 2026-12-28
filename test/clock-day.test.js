import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { addDays, duration, hhmm, malmoDate, malmoTime, weekday } from "../src/clock.js";
import { PATH_STEP, sunAt, sunPath, sunTimes } from "../src/sun.js";
import { momentIn, sunIntervals } from "../src/day.js";
import { AZ_FROM, BINS } from "../src/horizon.js";

const clockUrl = new URL("../src/clock.js", import.meta.url).href;

// Sommartid 2026: 29 mars 02→03 och 25 oktober 03→02.
const MOMENTS = [
  ["2026-03-28", 720, "2026-03-28T11:00:00.000Z"],
  ["2026-03-29", 90, "2026-03-29T00:30:00.000Z"],
  ["2026-03-29", 180, "2026-03-29T01:00:00.000Z"],
  ["2026-03-29", 720, "2026-03-29T10:00:00.000Z"],
  ["2026-10-24", 720, "2026-10-24T10:00:00.000Z"],
  ["2026-10-25", 90, "2026-10-24T23:30:00.000Z"],
  ["2026-10-25", 240, "2026-10-25T03:00:00.000Z"],
  ["2026-10-25", 720, "2026-10-25T11:00:00.000Z"],
  ["2026-12-31", 1439, "2026-12-31T22:59:00.000Z"],
];

test("klockan i Malmö går fram och tillbaka vid båda sommartidsskiftena", () => {
  for (const [day, minutes, utc] of MOMENTS) {
    const date = malmoDate(day, minutes);
    assert.equal(date.toISOString(), utc, `${day} ${hhmm(minutes)}`);
    assert.deepEqual(malmoTime(date), { day, minutes });
  }
});

test("tiden är densamma för den som sitter i New York", () => {
  const code = `
    import { malmoDate, malmoTime, weekday, addDays } from ${JSON.stringify(clockUrl)};
    const moments = ${JSON.stringify(MOMENTS)};
    console.log(JSON.stringify({
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      out: moments.map(([d, m]) => [malmoDate(d, m).toISOString(), malmoTime(malmoDate(d, m))]),
      day: [weekday("2026-03-29"), addDays("2026-03-28", 1)],
    }));`;
  const result = JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, TZ: "America/New_York" } })
  );
  assert.equal(result.zone, "America/New_York");
  assert.deepEqual(result.out, MOMENTS.map(([day, minutes, utc]) => [utc, { day, minutes }]));
  assert.deepEqual(result.day, [6, "2026-03-29"]);
});

test("datum, veckodag, klockslag och längd", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(weekday("2026-12-28"), 0);
  assert.equal(hhmm(930), "15:30");
  assert.equal(hhmm(1500), "01:00");
  assert.equal(duration(130), "2 h 10 min");
  assert.equal(duration(120), "2 h");
  assert.equal(duration(45), "45 min");
});

// Byggda horisonter: solen skyms eller släpps fram vid valda mätpunkter.
const DAY = "2026-06-21";
const path = sunPath(DAY);
const binOf = (i) => Math.round(path[i].bearingDeg) - AZ_FROM;
const horizonWith = (base, value, samples) => {
  const h = new Uint8Array(BINS).fill(base);
  for (const i of samples) h[binOf(i)] = value;
  return h;
};
const open = () => sunIntervals(new Uint8Array(BINS), DAY);
const NOON = 150; // 12:30

test("utan hus är det en enda soltid, från uppgång till nedgång", () => {
  // Soltiderna räknas från att hela solen är uppe, några minuter efter soluppgången.
  const { from, to } = sunTimes(DAY);
  const [[a, b], ...more] = open();
  assert.equal(more.length, 0);
  assert.ok(a > from && a - from <= 15, `${a} mot ${from}`);
  assert.ok(b < to && to - b <= 10, `${b} mot ${to}`);
});

test("ett avbrott kortare än tio minuter räknas inte", () => {
  assert.equal(sunIntervals(horizonWith(0, 255, [NOON]), DAY).length, 1);
});

test("ett avbrott på tio minuter delar soltiden", () => {
  const [[from, to]] = open();
  assert.deepEqual(sunIntervals(horizonWith(0, 255, [NOON, NOON + 1]), DAY), [
    [from, NOON * PATH_STEP],
    [(NOON + 2) * PATH_STEP, to],
  ]);
});

test("en glimt kortare än tio minuter tas bort, tio minuter behålls", () => {
  assert.deepEqual(sunIntervals(horizonWith(255, 0, [NOON]), DAY), []);
  assert.deepEqual(sunIntervals(horizonWith(255, 0, [NOON, NOON + 1]), DAY), [[NOON * PATH_STEP, (NOON + 2) * PATH_STEP]]);
});

test("until, next och left stämmer före, under och efter solen", () => {
  const intervals = [
    [600, 660],
    [900, 960],
  ];
  const up = { altitudeDeg: 30 };
  assert.deepEqual(momentIn(intervals, up, 630), { status: "sun", until: 660, stay: 30, next: null, left: 90 });
  assert.deepEqual(momentIn(intervals, up, 660), { status: "shade", until: null, stay: 0, next: [900, 960], left: 60 });
  assert.deepEqual(momentIn(intervals, up, 1000), { status: "shade", until: null, stay: 0, next: null, left: 0 });
  assert.equal(momentIn(intervals, { altitudeDeg: -5 }, 100).status, "night");
});

for (const day of ["2026-03-29", "2026-10-25"]) {
  test(`soltiderna följer väggklockan dagen med tidsomställning ${day}`, () => {
    // day.js och sunTimes() tolkar plats i som "minut i*5 på klockan".
    for (const minutes of [8 * 60, 12 * 60, 16 * 60]) {
      const expected = sunAt(malmoDate(day, minutes));
      const actual = sunPath(day)[minutes / PATH_STEP];
      assert.ok(
        Math.abs(actual.bearingDeg - expected.bearingDeg) < 0.5,
        `${hhmm(minutes)}: banan har bäring ${actual.bearingDeg.toFixed(1)}, solen står i ${expected.bearingDeg.toFixed(1)}`
      );
    }
  });
}
