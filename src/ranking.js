// Vilka ställen som visas, i vilken grupp och i vilken ordning. Rena funktioner.

/**
 * @typedef {{
 *   venue: import("./venues.js").Venue,
 *   moment: ReturnType<import("./day.js").momentOf>,
 *   open: ReturnType<import("./hours.js").openAt>,
 *   distance: number|null,
 *   favorite: boolean,
 *   leafShade: number,   // procent av solen bakom träd, 0 när träden är kala
 *   leaves: number[][],  // när löv troligen skymmer solen på varje sida som har den, [från, till]
 *   leafUntil: number|null, // skymmer löv den troligen vid den valda tiden? Till när
 *   search: string,
 * }} Entry
 */

const TESTS = {
  // Okända öppettider räknas inte som öppet: då är svaret inte känt.
  open: (e) => e.open?.open === true,
  confirmed: (e) => Boolean(e.venue.outdoorSource),
  alcohol: (e) => e.venue.alcohol === "yes",
  favorites: (e) => e.favorite,
};

/** Gemener utan accenter, så att "cafe" hittar "Café" (å, ä och ö behålls). */
export function searchKey(text) {
  return text
    .toLowerCase()
    .replace(/[éèê]/g, "e")
    .replace(/[´`'’.]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function matches(entry, filters, query) {
  for (const f of filters) if (!TESTS[f](entry)) return false;
  return query.split(" ").every((word) => entry.search.includes(word));
}

const { compare } = new Intl.Collator("sv");
const byName = (a, b) => compare(a.venue.name, b.venue.name);

const unplaced = ({ venue }) => (venue.source === "osaker" || venue.roof ? 1 : 0);

/** Står det träd i vägen för det mesta av solen under dagen? */
export const isLeafy = (e) => e.leafShade >= 50;

const leafDoubt = (e) => (isLeafy(e) || e.leafUntil !== null ? 1 : 0);

/** Hur säkert är det att man faktiskt kan sätta sig där, i den solen? Lägre är bättre. */
function doubt(e) {
  return (e.open?.open === false ? 2 : 0) + (e.venue.outdoorSource ? 0 : 1) + unplaced(e) + leafDoubt(e) + (e.moment.part ? 1 : 0);
}

// Så mycket längre får man gå till ett säkert ställe än till ett osäkert.
const DETOUR_M = 400;

const SORTS = {
  // Ett ställe med okänt läge får ofta sol hela dagen bara för att punkten
  // hamnat mitt på en öppen yta. Därför går säkert före länge.
  best: (a, b) => doubt(a) - doubt(b) || b.moment.left - a.moment.left || byName(a, b),
  near: (a, b) => a.distance + doubt(a) * DETOUR_M - (b.distance + doubt(b) * DETOUR_M) || byName(a, b),
};

/**
 * @param {"best"|"near"} sort - "near" kräver att avståndet är känt
 * @returns {Entry[]}
 */
export const sorted = (entries, sort) => [...entries].sort(SORTS[sort]);

/** Grupperna i listan, i den ordning de visas. */
export const GROUPS = ["long", "short", "later", "none"];
const LONG_MIN = 120;

export function groupOf({ moment }) {
  if (moment.status === "sun") return moment.stay >= LONG_MIN ? "long" : "short";
  return moment.next ? "later" : "none";
}

/**
 * De tre som får nummer på kartan. Med `spread` hoppas ställen över som ligger
 * närmare än så (i meter) ett redan valt, så att nålarna går att skilja åt.
 * Räcker inte de utspridda fylls det på med de bästa av resten.
 * @param {Entry[]} list - redan sorterad
 */
export function pickTop(list, { count = 3, spread = 0 } = {}) {
  const apart = (a, b) => Math.hypot(a.venue.x - b.venue.x, a.venue.y - b.venue.y) >= spread;
  const picked = [];
  for (const e of list) {
    if (picked.length === count) return picked;
    if (picked.every((p) => apart(p, e))) picked.push(e);
  }
  for (const e of list) if (picked.length < count && !picked.includes(e)) picked.push(e);
  return picked;
}
