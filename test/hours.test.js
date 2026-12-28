import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOpeningHours } from "../scripts/lib/opening-hours.js";
import { openAt } from "../src/hours.js";

const h = (hours, minutes = 0) => hours * 60 + minutes;

test("vanliga veckor tolkas rätt", () => {
  const week = parseOpeningHours("Mo-Th 11:00-22:00, Fr-Sa 11:00-01:00; Su off");
  assert.deepEqual(week, [
    ...Array(4).fill([[h(11), h(22)]]),
    [[h(11), h(25)]],
    [[h(11), h(25)]],
    [],
  ]);
  assert.deepEqual(parseOpeningHours("24/7"), Array(7).fill([[0, 1440]]));
  assert.deepEqual(parseOpeningHours("11:00-14:00,17:00-22:00")[6], [
    [h(11), h(14)],
    [h(17), h(22)],
  ]);
});

test("en senare regel ersätter en tidigare och PH hoppas över", () => {
  const week = parseOpeningHours("Mo-Su 10:00-18:00; Su 12:00-16:00; PH off");
  assert.deepEqual(week[5], [[h(10), h(18)]]);
  assert.deepEqual(week[6], [[h(12), h(16)]]);
});

test("efter komma läggs tiderna till, efter semikolon ersätts de", () => {
  const week = parseOpeningHours("Tu-Fr 11:15-14:00, Mo-We 17:00-21:00");
  assert.deepEqual(week[0], [[h(17), h(21)]]);
  assert.deepEqual(week[2], [[h(11) + 15, h(14)], [h(17), h(21)]]);
  assert.deepEqual(week[3], [[h(11) + 15, h(14)]]);
  assert.deepEqual(parseOpeningHours("Mo-Su 11:00-22:00, Su off")[6], []);
});

test("dagintervall kan gå runt veckoskiftet", () => {
  const week = parseOpeningHours("Fr-Mo 10:00-12:00");
  assert.deepEqual(week.map((d) => d.length), [1, 0, 0, 0, 1, 1, 1]);
});

test("det som inte går att tolka ger null, aldrig en gissning", () => {
  for (const raw of [
    undefined,
    "",
    '"events only"',
    "May 20-Sep 30 11:00-22:00",
    "Mo-Th 16:00+; Fr 15:00+; Sa 12:00+; Su off",
    "Tu-Su 11:00-19:00; PH unknown",
    "Mo-Su 11:00-17:30; Jun 11:00-22:00",
    "Mo-Fr 11:30-15:00, Tu-Sa 17:00+",
    "Mo-Fr 10-18",
    "Mo-Fr",
    "PH off",
    "sunrise-sunset",
    "week 1-10 Mo 10:00-12:00",
    "Mon 10:00-18:00",
  ]) {
    assert.equal(parseOpeningHours(raw), null, String(raw));
  }
});

test("öppet över midnatt gäller även efter dygnsskiftet", () => {
  const week = parseOpeningHours("Fr-Sa 17:00-02:00");
  assert.deepEqual(openAt(week, 4, h(23)), { open: true, until: h(26) });
  assert.deepEqual(openAt(week, 6, h(1)), { open: true, until: h(2) }); // natten mot söndag
  assert.deepEqual(openAt(week, 6, h(2)), { open: false });
  assert.deepEqual(openAt(week, 4, h(1)), { open: false, opens: h(17) }); // natten mot fredag
});

test("öppnar senare, har stängt och okänt skiljs åt", () => {
  const week = parseOpeningHours("Mo 11:00-14:00,17:00-22:00");
  assert.deepEqual(openAt(week, 0, h(15)), { open: false, opens: h(17) });
  assert.deepEqual(openAt(week, 1, h(15)), { open: false });
  assert.equal(openAt(undefined, 0, 0), null);
});
