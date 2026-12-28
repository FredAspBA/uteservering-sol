// Vet ingen vilken sida av huset serveringen ligger på räknas solen för varje
// tänkbar sida (se Venue.sides). Här finns det som säger det med ord.

/** "sun", "part" (sol på någon sida, men inte alla), "shade" eller "night". */
export const lookOf = ({ status, part }) => (part ? "part" : status);

export const swedishList = (items) => items.join(", ").replace(/, ([^,]*)$/, " och $1");

/** Namnen på sidorna som har sol, och på dem som inte har det. */
export function splitSides({ venue, moment }) {
  const labels = (inSun) => venue.sides.filter((_, i) => (moment.sides[i].status === "sun") === inSun).map((s) => s.label);
  return { sunny: labels(true), shady: labels(false) };
}

/** "Sol på en sida" / "Sol på 2 av 3 sidor", bara när moment.part är sant. */
export function partTitle(entry) {
  const { sunny } = splitSides(entry);
  return sunny.length === 1 ? "Sol på en sida" : `Sol på ${sunny.length} av ${entry.venue.sides.length} sidor`;
}

/** Vilken sida gäller klockslaget på raden? null när det gäller alla, eller den enda. */
export function sideNote(entry) {
  const { moment, venue } = entry;
  if (moment.part) return `sol bara mot ${swedishList(splitSides(entry).sunny)}`;
  const label = moment.next && venue.sides[moment.nextSide].label;
  return label ? `först mot ${label}` : null;
}
