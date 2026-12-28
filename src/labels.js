// Svenska namn på ställenas typ. Delas av appen och databygget.
export const VENUE_LABELS = {
  restaurant: "Restaurang",
  cafe: "Kafé",
  fast_food: "Snabbmat",
  bakery: "Bageri",
  confectionery: "Konditori",
  ice_cream: "Glass",
  bar: "Bar",
  pub: "Pub",
  biergarten: "Ölträdgård",
  food_court: "Food court",
  outdoor_seating: "Uteservering",
};

const COMPASS = ["norr", "nordost", "öster", "sydost", "söder", "sydväst", "väster", "nordväst"];
export const compass = (deg) => COMPASS[Math.round(deg / 45) % 8];

/**
 * Vad sidorna kallas: "Kalendegatan", eller väderstrecket när gatan saknar
 * namn eller går runt hörnet. Skrivs alltid efter "mot".
 * @param {Array<{facing: number, street?: string}>} sides
 */
export function sideLabels(sides) {
  return sides.map(({ facing, street }) => (street && sides.filter((s) => s.street === street).length === 1 ? street : compass(facing)));
}
