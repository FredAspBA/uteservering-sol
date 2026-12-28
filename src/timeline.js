// Tidsreglaget och dagsremsan: spann, timmar och färger längs dagen.

import { sunTimes } from "./sun.js";

const CLEAR = [255, 196, 0];
const CLOUDY = [141, 151, 181];

/** Reglagets spann: soluppgång till solnedgång, på hela femminutrar. */
export function sliderRange(day) {
  const sun = sunTimes(day);
  return { from: Math.floor(sun.from / 5) * 5, to: Math.ceil(sun.to / 5) * 5 };
}

/** Var på linjen en minut hamnar, i procent. Utanför spannet blir det kanten. */
export function positionIn(range, minutes) {
  const share = (minutes - range.from) / (range.to - range.from);
  return Math.round(Math.min(1, Math.max(0, share)) * 1000) / 10;
}

/** Klockslag att skriva under dagsremsan: var tredje timme. */
export function hourMarks(range) {
  const out = [];
  for (let h = Math.ceil(range.from / 180) * 3; h * 60 <= range.to; h += 3) out.push({ hour: h, at: positionIn(range, h * 60) });
  return out;
}

/** Dagens soltider som bakgrund: `sun` där det är sol, annars genomskinligt. */
export function sunGradient(intervals, range, sun) {
  const stops = intervals.flatMap(([a, b]) => {
    const [from, to] = [positionIn(range, a), positionIn(range, b)];
    return [`transparent ${from}%`, `${sun} ${from}%`, `${sun} ${to}%`, `transparent ${to}%`];
  });
  return stops.length ? `linear-gradient(to right, ${stops.join(", ")})` : "none";
}

/**
 * Molnprognosen längs reglaget: gult när det är klart, grått när det är mulet.
 * @param {(minutes: number) => number|null} clearPercentAt
 * @returns {string|null} null när det inte finns någon prognos för dagen
 */
export function cloudGradient(range, clearPercentAt) {
  const stops = [];
  for (let m = range.from; m <= range.to; m += 60) {
    const clear = clearPercentAt(m);
    if (clear === null) continue;
    const color = CLEAR.map((c, i) => Math.round(CLOUDY[i] + ((c - CLOUDY[i]) * clear) / 100));
    stops.push(`rgb(${color.join(", ")}) ${positionIn(range, m)}%`);
  }
  return stops.length > 1 ? `linear-gradient(to right, ${stops.join(", ")})` : null;
}
