// Hittar registerställen som redan finns i OSM under nästan samma namn:
// "Hygge" / "Hygge Mat & Bar", "Smak på Malmö Konsthall" / "Smak".
//
// Två steg, eftersom registret bara har adresser:
//   matchByAddress() – i fetch-serving-permits.js, för hela registret. Jämför
//     adresserna, eller hur nära registrets gata OSM-stället ligger.
//   matchNearby()    – i geocode-unverified-venues.js, för ställena som då
//     blir över och har fått en position.
// Utan det här visades var tredje "Inte i OSM"-plats dubbelt, och tillståndet
// kom aldrig fram till OSM-stället.

const NOISE = /\b(restaurang|restaurant|bar|cafe|kafe|och|and|o|the|pizzeria|trattoria|malmö|ab|i|på|kök|pub|inn|krog)\b/g;

// Ord som många ställen har. Är de det enda som två namn delar säger det inget.
const COMMON = new Set("sushi pizza burger burgers grill kebab falafel thai wok asian asia indian kitchen food mat matbar bistro coffee wine vin vinbar öl konditori bageri hotel hotell house lounge garden konferens catering".split(" "));

const SAME_DOOR_M = 40;
const NEAR_M = 75;
const SAME_STREET_M = 250;
const SAME_NAME_M = 130;
const ON_STREET_M = 40; // från gatans mittlinje till stället
const FEW_DOORS = 4; // skillnad i husnummer
const SOME_DOORS = 10;

/** é → e, ü → u, men å, ä och ö är egna bokstäver. */
const foldAccents = (s) => s.normalize("NFC").replace(/[^\x00-\x7fåäöø]/g, (c) => c.normalize("NFD").replace(/\p{M}/gu, ""));

export function nameKey(name) {
  return foldAccents((name || "").toLowerCase())
    .replace(/[´`'’.]/g, "")
    .replace(/[^a-zåäöø0-9]+/g, " ")
    .replace(NOISE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function streetKey(address) {
  return (address || "")
    .toLowerCase()
    .replace(/^s:t[a]?\s/, "sankt ")
    .replace(/\s+\d.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Antal tecken som måste ändras, läggas till eller tas bort. */
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && editDistance(a, b) <= 1);

/** Finns varje ord i det kortare namnet också i det längre? */
function containsWords(x, y) {
  const [few, many] = [x.split(" "), y.split(" ")].sort((p, q) => p.length - q.length);
  return few.every((w) => many.some((m) => sameWord(w, m)));
}

/**
 * "exact": lika. "prefix": det ena namnet börjar med hela det andra.
 * "typo": ett eller två tecken skiljer ("Ölkaféet"/"Ölcafeet").
 * "part": orden i det ena finns i det andra ("Hollandia"/"Konditori Hollandia").
 * De två sista är svaga och kräver att adressen stämmer.
 */
export function namesMatch(a, b) {
  const x = nameKey(a);
  const y = nameKey(b);
  if (x.length < 3 || y.length < 3) return null;
  const [xs, ys] = [x.replaceAll(" ", ""), y.replaceAll(" ", "")];
  if (xs === ys) return "exact";
  const telling = (letters) => [x, y].every((n) => n.split(" ").some((w) => w.length >= letters && !COMMON.has(w)));
  if (x.startsWith(`${y} `) || y.startsWith(`${x} `)) return telling(3) ? "prefix" : null;
  const shortest = Math.min(xs.length, ys.length);
  if (shortest >= 6 && Math.abs(xs.length - ys.length) <= 2 && editDistance(xs, ys) <= (shortest >= 9 ? 2 : 1)) return "typo";
  return telling(4) && containsWords(x, y) ? "part" : null;
}

const doorNumber = (address) => /\s(\d+)/.exec(address || "")?.[1] ?? null;
const doorKey = (address) => `${streetKey(address)} ${doorNumber(address) ?? "?"}`;

const STRENGTH = { exact: 0, prefix: 1, typo: 2, part: 3 };

/**
 * Jämför utan positioner för registret: samma gata och ungefär samma nummer,
 * eller, när OSM saknar adress, att stället ligger vid registrets gata.
 *
 * @param {Array<{id, name, address}>} register
 * @param {Array<{id, name, address, x, y}>} osm
 * @param {(address: string, x: number, y: number) => number|null} distanceToAddress - se named-places.js
 * @returns {Map<string, string>} register-id → OSM-id, högst en träff var.
 *   Är två OSM-ställen lika troliga blir det ingen träff alls.
 */
export function matchByAddress(register, osm, distanceToAddress) {
  const pairs = [];
  for (const r of register) {
    for (const o of osm) {
      const kind = namesMatch(r.name, o.name);
      if (!kind) continue;
      const strong = kind === "exact" || kind === "prefix";
      let doors = 0;
      if (streetKey(o.address)) {
        if (streetKey(o.address) !== streetKey(r.address)) continue;
        const [a, b] = [doorNumber(r.address), doorNumber(o.address)];
        doors = a && b ? Math.abs(a - b) : FEW_DOORS;
        if (doors > (strong ? SOME_DOORS : FEW_DOORS)) continue;
      } else {
        const d = distanceToAddress(r.address, o.x, o.y);
        if (d === null || d > ON_STREET_M) continue;
        doors = FEW_DOORS;
      }
      pairs.push({ r, o, rank: STRENGTH[kind] * 100 + doors });
    }
  }
  pairs.sort((a, b) => a.rank - b.rank);
  const out = new Map();
  const taken = new Set();
  for (const { r, o, rank } of pairs) {
    if (out.has(r.id) || taken.has(o.id)) continue;
    if (pairs.some((p) => p.r === r && p.o !== o && p.rank === rank && !taken.has(p.o.id))) continue;
    out.set(r.id, o.id);
    taken.add(o.id);
  }
  return out;
}

/**
 * @param {Array<{id, name, address, x, y}>} register - utan OSM-träff
 * @param {Array<{id, name, address, x, y}>} osm - utan registerträff
 * @returns {Map<string, string>} register-id → OSM-id, högst en träff var
 */
export function matchNearby(register, osm) {
  const pairs = [];
  for (const r of register) {
    for (const o of osm) {
      const d = Math.hypot(r.x - o.x, r.y - o.y);
      if (d > SAME_STREET_M) continue;
      const kind = namesMatch(r.name, o.name);
      if (!kind) continue;
      // Ett snarlikt namn räcker bara om det också är samma dörr.
      if ((kind === "typo" || kind === "part") && d > SAME_DOOR_M && (doorKey(r.address) !== doorKey(o.address) || doorKey(r.address).endsWith("?"))) continue;
      const sameStreet = streetKey(r.address) !== "" && streetKey(r.address) === streetKey(o.address);
      if (d <= NEAR_M || sameStreet || (kind === "exact" && d <= SAME_NAME_M)) pairs.push({ r, o, d, kind });
    }
  }
  pairs.sort((a, b) => (a.kind === "exact" ? 0 : 1) - (b.kind === "exact" ? 0 : 1) || a.d - b.d);
  const out = new Map();
  const taken = new Set();
  for (const { r, o } of pairs) {
    if (out.has(r.id) || taken.has(o.id)) continue;
    out.set(r.id, o.id);
    taken.add(o.id);
  }
  return out;
}
