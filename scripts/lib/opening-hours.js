// Tolkar de vanliga formerna av OSM:s opening_hours till en vanlig vecka.
//
// Resultatet är sju listor (måndag först) med [öppnar, stänger] i minuter
// från midnatt. Stänger efter midnatt = värde över 1440. Allt som inte är
// en ren vecka (säsonger, "events only", veckonummer) ger null, och appen
// visar då "okänt" i stället för att gissa. Helgdagar (PH) hoppas över.

const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const DAY = "(?:Mo|Tu|We|Th|Fr|Sa|Su)";
const DAY_SPEC = new RegExp(`^(?:${DAY}(?:\\s*-\\s*${DAY})?|PH|SH)(?:\\s*,\\s*(?:${DAY}(?:\\s*-\\s*${DAY})?|PH|SH))*`);
const TIME = /^(\d{1,2})[:.](\d{2})\s*-\s*(\d{1,2})[:.](\d{2})\+?$/;

function expandDays(spec) {
  const out = new Set();
  for (const part of spec.split(",").map((s) => s.trim())) {
    if (part === "PH" || part === "SH") continue;
    const [a, b] = part.split("-").map((s) => DAYS.indexOf(s.trim()));
    if (b === undefined) out.add(a);
    else for (let d = a; ; d = (d + 1) % 7) {
      out.add(d);
      if (d === b) break;
    }
  }
  return [...out];
}

function parseTimes(text) {
  if (/^(off|closed)$/i.test(text)) return [];
  if (text === "24/7") return [[0, 1440]];
  const out = [];
  for (const part of text.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(TIME);
    if (!m) return null;
    const from = +m[1] * 60 + +m[2];
    let to = +m[3] * 60 + +m[4];
    if (+m[1] > 24 || +m[3] > 29 || +m[2] > 59 || +m[4] > 59) return null;
    if (to <= from) to += 1440;
    out.push([from, to]);
  }
  return out.length ? out : null;
}

/** @returns {number[][][]|null} */
export function parseOpeningHours(raw) {
  if (!raw) return null;
  const text = raw.trim();
  if (/["\[\]]|week|easter|sun(rise|set)|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i.test(text)) return null;
  // Komma skiljer ibland regler åt ("Mo-Th 11:00-22:00, Fr 11:00-24:00").
  // Märk de kommana med ";+"; de mellan dagar eller tider får stå.
  const rules = text
    .replace(new RegExp(`(\\d{2}\\+?|off|closed)\\s*,\\s*(?=${DAY}|PH|SH)`, "gi"), "$1;+")
    .split(/;|\|\|/)
    .map((s) => s.trim())
    .filter((s) => s && s !== "+");
  const week = Array.from({ length: 7 }, () => []);
  let any = false;
  for (const part of rules) {
    const adds = part.startsWith("+");
    const rule = adds ? part.slice(1).trim() : part;
    const spec = rule.match(DAY_SPEC)?.[0] ?? "";
    const times = parseTimes(rule.slice(spec.length).replace(/^\s*:?\s*/, "").trim());
    if (times === null) return null;
    const days = spec ? expandDays(spec) : [0, 1, 2, 3, 4, 5, 6];
    // OSM:s regel: efter semikolon ersätts dagens tider, efter komma läggs
    // fler till (lunch för sig och middag för sig).
    for (const d of days) week[d] = adds && times.length ? [...week[d], ...times].sort((a, b) => a[0] - b[0]) : times;
    if (days.length) any = true;
  }
  return any ? week : null;
}
