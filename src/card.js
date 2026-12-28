// Ett ställe i listan: en rad som alltid syns och en detaljdel som byggs
// först när någon öppnar den.

import { duration, hhmm } from "./clock.js";
import { h, setText } from "./dom.js";
import { icon } from "./icons.js";
import { VENUE_LABELS } from "./labels.js";
import { isLeafy } from "./ranking.js";

const STATUS_ICON = { sun: "sun", shade: "shade", night: "night" };
const COMPASS = ["norr", "nordost", "öster", "sydost", "söder", "sydväst", "väster", "nordväst"];
export const compass = (deg) => COMPASS[Math.round(deg / 45) % 8];

export const meters = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);
const interval = ([a, b]) => `${hhmm(a)}–${hhmm(b)}`;

/** Rubriken och raden under, till höger på kortet. */
export function verdict({ moment }, minutes) {
  if (moment.status === "sun") return { title: `Sol till ${hhmm(moment.until)}`, detail: `${duration(moment.until - minutes)} kvar` };
  if (moment.next) return { title: `Sol från ${hhmm(moment.next[0])}`, detail: `till ${hhmm(moment.next[1])}` };
  return moment.status === "night"
    ? { title: "Mörkt", detail: "solen är nere" }
    : { title: "Skugga", detail: "ingen mer sol i dag" };
}

function hoursText({ open, venue }) {
  if (!open) return null;
  if (venue.hours.every((day) => day.some(([a, b]) => a === 0 && b === 1440))) return "Öppet dygnet runt";
  if (open.open) return `Öppet till ${hhmm(open.until)}`;
  return open.opens !== undefined ? `Stängt, öppnar ${hhmm(open.opens)}` : "Stängt";
}

/** Tiderna som en färgad rad. */
function stripGradient(intervals, range, color) {
  const span = range.to - range.from;
  const at = (m) => `${(((Math.min(range.to, Math.max(range.from, m)) - range.from) / span) * 100).toFixed(1)}%`;
  const stops = intervals.flatMap(([a, b]) => [`transparent ${at(a)}`, `${color} ${at(a)}`, `${color} ${at(b)}`, `transparent ${at(b)}`]);
  return stops.length ? `linear-gradient(to right, ${stops.join(", ")})` : "none";
}

/**
 * @param {import("./ranking.js").Entry} entry
 * @param {object} ctx - {onToggle(entry), detail(entry): Node[]}
 */
export function createCard(entry, ctx) {
  const { venue } = entry;
  const iconSlot = h("span.card-status-icon");
  const meta = h("span.card-meta");
  const title = h("span.card-verdict");
  const detail = h("span.card-remaining");
  const strip = h("span.card-strip", { "aria-hidden": "true" }, h("span.card-strip-now"));
  const body = h("div.card-detail", { id: `d-${venue.key}`, hidden: true });
  const summary = h(
    "button.card-summary",
    { type: "button", "aria-expanded": "false", "aria-controls": body.id, onclick: () => ctx.onToggle(entry) },
    iconSlot,
    h("span.card-main", {}, h("span.card-name", {}, venue.name), meta),
    h("span.card-figures", {}, title, detail),
    strip
  );
  const node = h("li.card", { "data-id": venue.id }, summary, body);
  let shownStatus = null;
  let shownDay = null;

  /** Billig uppdatering: körs för varje synligt kort medan slidern dras. */
  function update({ day, minutes, range, expanded, focused }) {
    const { status } = entry.moment;
    if (status !== shownStatus) {
      iconSlot.replaceChildren(icon(STATUS_ICON[status]));
      node.dataset.status = status;
      shownStatus = status;
    }
    const v = verdict(entry, minutes);
    setText(title, v.title);
    setText(detail, v.detail);
    setText(
      meta,
      [
        entry.distance !== null && meters(entry.distance),
        VENUE_LABELS[venue.type],
        venue.address ?? venue.street,
        entry.open?.open === false && "stängt",
        !venue.outdoorSource && "uteservering ej bekräftad",
        venue.source === "osaker" && "osäkert läge",
        entry.leafUntil !== null ? `trolig lövskugga till ${hhmm(entry.leafUntil)}` : isLeafy(entry) && "mycket lövskugga",
      ]
        .filter(Boolean)
        .join(" · ")
    );
    if (day !== shownDay) {
      // Guld där det är sol, dämpat guld där löv troligen skymmer den.
      strip.style.backgroundImage = [
        stripGradient(entry.leaves, range, "var(--color-sun-leafy)"),
        stripGradient(entry.intervals, range, "var(--color-sun)"),
      ].join(", ");
      shownDay = day;
    }
    const pos = (minutes - range.from) / (range.to - range.from);
    strip.firstChild.style.left = `${(Math.min(1, Math.max(0, pos)) * 100).toFixed(1)}%`;
    node.classList.toggle("is-focused", focused);
    summary.setAttribute("aria-expanded", String(expanded));
    body.hidden = !expanded;
    if (!expanded) return;
    // Innehållet byts ut: behåll tangentbordsfokus på samma knapp.
    const controls = () => [...body.querySelectorAll("a, button")];
    const focusedIndex = controls().indexOf(document.activeElement);
    body.replaceChildren(...ctx.detail(entry));
    if (focusedIndex >= 0) controls()[focusedIndex]?.focus({ preventScroll: true });
  }

  return { node, update };
}

// ---------- Detaljdelen ----------

function positionText({ source, facing, street }) {
  if (source === "yta") return "Uteserveringen är inritad i OpenStreetMap, så läget är exakt.";
  if (source === "ute") return "Läget kommer från OpenStreetMap.";
  if (source === "fasad") return `Uppskattat läge: framför fasaden mot ${compass(facing)}${street ? `, ${street}` : ""}.`;
  return "Osäkert läge: adressen är känd, men inte var uteserveringen ligger.";
}

/** Varför är det sol eller skugga? */
function reason({ entry, sun, blocker }) {
  const height = `Solen står ${sun.altitudeDeg.toFixed(0)}° högt i ${compass(sun.bearingDeg)}`;
  if (entry.moment.status === "night") return "Solen är under horisonten.";
  if (entry.moment.status === "sun") return `${height} och inget hus når över den${entry.leafUntil !== null ? ", men löv skymmer den troligen" : ""}.`;
  if (!blocker) return `${height}, men skyms av hus.`;
  const { building, distance, requiredHeight, own } = blocker;
  const who = own ? "det egna huset" : (building.name ?? (building.street ? `ett hus på ${building.street}` : "ett hus"));
  return `${height} och skyms av ${who}, ${Math.max(1, Math.round(distance))} m bort. Huset är cirka ${Math.round(building.height)} m högt. ${Math.ceil(requiredHeight)} m räcker för att skymma.`;
}

/** Klockslag när de är säkra nog, annars bara hur mycket det rör sig om. */
function leafText(entry) {
  if (!entry.leaves.length && !entry.leafShade) return null;
  const what = entry.leaves.length
    ? `Löv skymmer troligen solen ungefär ${entry.leaves.map(interval).join(", ")}.`
    : `Träd med löv skymmer ${isLeafy(entry) ? "det mesta" : "en del"} av solen här.`;
  return `${what} Det är inte inräknat i soltiderna.`;
}

/**
 * @param {object} o
 * @param {{building, distance, requiredHeight, own: boolean}|null} o.blocker
 * @param {string|null} o.clouds
 * @param {"up"|"down"|null|undefined} o.vote - undefined döljer frågan
 */
export function cardDetail({ entry, sun, blocker, clouds, vote, showOnMap, on }) {
  const { venue } = entry;
  const fact = (name, ...content) => h("p.fact", {}, icon(name), h("span", {}, ...content));
  const link = (href, ...content) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, ...content);
  const edit = `https://www.openstreetmap.org/edit#map=20/${venue.seat[1]}/${venue.seat[0]}`;
  const hours = hoursText(entry);
  const leaves = leafText(entry);

  return [
    h("p.card-reason", {}, reason({ entry, sun, blocker })),
    fact("sun", entry.intervals.length ? `Sol i dag: ${entry.intervals.map(interval).join(", ")}` : "Ingen sol alls den här dagen."),
    clouds && fact("cloud", clouds),
    hours && fact("clock", hours),
    venue.alcohol && fact("glass", venue.alcohol === "yes" ? `Serverar alkohol${venue.alcoholSource === "register" ? " (Malmö stads register)" : ""}` : "Serverar inte alkohol"),
    fact(
      venue.source === "osaker" ? "warning" : "route",
      positionText(venue),
      " ",
      venue.source !== "yta" && link(edit, venue.unverified ? "Lägg till stället i OpenStreetMap" : "Rita in den i OpenStreetMap")
    ),
    !venue.outdoorSource && fact("warning", "Ingen källa bekräftar att stället har uteservering."),
    venue.roof && fact("warning", "Platsen ligger under ett tak, så solen når kanske inte in."),
    leaves && fact("warning", leaves),
    h(
      "div.card-actions",
      {},
      showOnMap && h("button.action", { type: "button", onclick: on.map }, icon("map"), "Visa på kartan"),
      h("button.action", { type: "button", onclick: on.shadow }, icon("cube"), "Se skuggan"),
      link(`https://www.google.com/maps/dir/?api=1&destination=${venue.lat},${venue.lon}`, icon("route"), "Hitta hit"),
      venue.website && link(venue.website, icon("globe"), "Webbplats"),
      h("button.action", { type: "button", onclick: on.share }, icon("share"), "Dela"),
      h(
        "button.action",
        { type: "button", "aria-pressed": String(entry.favorite), onclick: on.favorite },
        icon(entry.favorite ? "starFilled" : "star"),
        "Favorit"
      )
    ),
    vote !== undefined &&
      h(
        "div.card-vote",
        { role: "group", "aria-label": "Stämmer det?" },
        h("span", {}, `Är du där? Stämmer det att det är ${entry.moment.status === "sun" ? "sol" : "skugga"} nu?`),
        h("button.vote", { type: "button", "aria-pressed": String(vote === "up"), onclick: () => on.vote("up") }, icon("up"), "Ja"),
        h("button.vote", { type: "button", "aria-pressed": String(vote === "down"), onclick: () => on.vote("down") }, icon("down"), "Nej")
      ),
  ].filter(Boolean);
}
