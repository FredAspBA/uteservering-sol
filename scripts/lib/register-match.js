// Hittar registerställen som redan finns i OSM under nästan samma namn:
// "Hygge" / "Hygge Mat & Bar", "Smak på Malmö Konsthall" / "Smak".
//
// scripts/fetch-serving-permits.js matchar bara på exakt lika namn, innan
// registeradressen har någon position. Efter geokodningen finns en position,
// och då räcker det att namnen börjar likadant OCH att ställena ligger intill
// varandra. Utan det här steget visades var tredje "Inte i OSM"-plats dubbelt.

const NOISE = /\b(restaurang|restaurant|bar|cafe|kafe|och|and|o|the|pizzeria|trattoria|malmö|ab|i|på|kök)\b/g;

const SAME_DOOR_M = 40;
const NEAR_M = 75;
const SAME_STREET_M = 250;
const SAME_NAME_M = 130;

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

/**
 * "exact": lika. "prefix": det ena namnet börjar med hela det andra.
 * "typo": ett eller två tecken skiljer ("Ölkaféet"/"Ölcafeet").
 */
export function namesMatch(a, b) {
  const x = nameKey(a);
  const y = nameKey(b);
  if (x.length < 3 || y.length < 3) return null;
  const [xs, ys] = [x.replaceAll(" ", ""), y.replaceAll(" ", "")];
  if (xs === ys) return "exact";
  if (x.startsWith(`${y} `) || y.startsWith(`${x} `)) return "prefix";
  const shortest = Math.min(xs.length, ys.length);
  if (shortest < 6 || Math.abs(xs.length - ys.length) > 2) return null;
  return editDistance(xs, ys) <= (shortest >= 9 ? 2 : 1) ? "typo" : null;
}

const doorKey = (address) => `${streetKey(address)} ${/\s(\d+)/.exec(address || "")?.[1] ?? "?"}`;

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
      if (kind === "typo" && d > SAME_DOOR_M && (doorKey(r.address) !== doorKey(o.address) || doorKey(r.address).endsWith("?"))) continue;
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
