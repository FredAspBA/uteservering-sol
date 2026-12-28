// Vilka ställen som visas, och i vilken ordning. Rena funktioner.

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
  sun: (e) => e.moment.status === "sun",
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

const byName = (a, b) => a.venue.name.localeCompare(b.venue.name, "sv");

function statusRank({ moment }) {
  if (moment.status === "sun") return 0;
  return moment.next ? 1 : 2;
}

const unplaced = ({ venue }) => (venue.source === "osaker" || venue.roof ? 1 : 0);

/** Står det träd i vägen för det mesta av solen under dagen? */
export const isLeafy = (e) => e.leafShade >= 50;

const leafDoubt = (e) => (isLeafy(e) || e.leafUntil !== null ? 1 : 0);

/** Hur säkert är det att man faktiskt kan sätta sig där, i den solen? Lägre är bättre. */
function doubt(e) {
  return (e.open?.open === false ? 2 : 0) + (e.venue.outdoorSource ? 0 : 1) + unplaced(e) + leafDoubt(e) + (e.moment.part ? 1 : 0);
}

/** Soltiden kan vara fel: läget är osäkert, eller så står det träd i vägen. */
const shaky = (e) => (unplaced(e) || isLeafy(e) ? 1 : 0);

// Så mycket längre får man gå till ett säkert ställe än till ett osäkert.
const DETOUR_M = 400;

const SORTS = {
  best: (a, b) =>
    statusRank(a) - statusRank(b) ||
    (a.distance !== null && b.distance !== null
      ? a.distance + doubt(a) * DETOUR_M - (b.distance + doubt(b) * DETOUR_M)
      : doubt(a) - doubt(b) || b.moment.left - a.moment.left) ||
    byName(a, b),
  // Ett ställe med okänt läge får ofta sol hela dagen bara för att punkten
  // hamnat mitt på en öppen yta. Sådana ska inte toppa listan.
  longest: (a, b) => shaky(a) - shaky(b) || b.moment.left - a.moment.left || doubt(a) - doubt(b) || byName(a, b),
  nearest: (a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity) || byName(a, b),
  name: byName,
};

/** @returns {Entry[]} */
export function rank(entries, { filters, query, sort }) {
  const q = searchKey(query);
  return entries.filter((e) => matches(e, filters, q)).sort(SORTS[sort] ?? SORTS.best);
}
