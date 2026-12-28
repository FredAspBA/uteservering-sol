// En rad för ett ställe: i topplistan med nummer, i den långa listan med prick.

import { hhmm } from "./clock.js";
import { h, setText } from "./dom.js";
import { VENUE_LABELS } from "./labels.js";
import { isLeafy } from "./ranking.js";
import { lookOf, sideNote } from "./sides.js";

// Hårt mellanslag, så att siffran och enheten inte hamnar på var sin rad.
export const meters = (m) => (m < 1000 ? `${Math.round(m / 10) * 10}\u00a0m` : `${(m / 1000).toFixed(1).replace(".", ",")}\u00a0km`);

/** Raden under namnet. Det som är osäkert skrivs alltid ut. */
export function metaText(entry) {
  const { venue } = entry;
  return [
    entry.distance !== null && meters(entry.distance),
    VENUE_LABELS[venue.type],
    venue.address ?? venue.street,
    sideNote(entry),
    entry.open?.open === false && "stängt",
    !venue.outdoorSource && "uteservering ej bekräftad",
    venue.source === "osaker" && "osäkert läge",
    entry.leafUntil !== null ? `trolig lövskugga till ${hhmm(entry.leafUntil)}` : isLeafy(entry) && "mycket lövskugga",
  ]
    .filter(Boolean)
    .join(", ");
}

export function timeText({ moment }) {
  if (moment.status === "sun") return `till ${hhmm(moment.until)}`;
  return moment.next ? `från ${hhmm(moment.next[0])}` : "";
}

/**
 * @param {import("./ranking.js").Entry} entry
 * @param {(entry: object) => void} onOpen
 */
export function createRow(entry, onOpen) {
  const mark = h("span.row-mark", { "aria-hidden": "true" });
  const meta = h("span.row-meta");
  const time = h("span.row-time");
  const node = h(
    "li",
    {},
    h("button.row", { type: "button", onclick: () => onOpen(entry) }, mark, h("span.row-main", {}, h("span.row-name", {}, entry.venue.name), meta), time)
  );

  /** Billig: körs för varje synlig rad medan tidsreglaget dras. */
  function update({ number = null } = {}) {
    setText(mark, number === null ? "" : String(number));
    mark.classList.toggle("is-number", number !== null);
    mark.classList.toggle("is-hollow", number === null && !entry.venue.outdoorSource);
    mark.dataset.status = lookOf(entry.moment);
    setText(meta, metaText(entry));
    setText(time, number === null ? timeText(entry) : `Sol ${timeText(entry)}`);
  }

  return { node, update };
}
