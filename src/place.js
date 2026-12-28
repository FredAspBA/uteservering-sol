// Panelen för ett valt ställe: beskedet, dagens soltider och hur säkert det är.

import { duration, hhmm } from "./clock.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { VENUE_LABELS, compass } from "./labels.js";
import { isLeafy } from "./ranking.js";
import { meters } from "./rows.js";
import { lookOf, partTitle, splitSides, swedishList } from "./sides.js";
import { hourMarks, positionIn, sunGradient } from "./timeline.js";

const interval = ([a, b]) => `${hhmm(a)}–${hhmm(b)}`;
const intervals = (list) => swedishList(list.map(interval));

/**
 * @typedef {{building: object, distance: number, requiredHeight: number, own: boolean, side: import("./venues.js").Side}} Blocker
 */

const houseName = ({ building, own }) => (own ? "det egna huset" : (building.name ?? (building.street ? `ett hus på ${building.street}` : "ett hus")));
const houseAt = (b) => (b.own ? houseName(b) : `${houseName(b)}, ${Math.max(1, Math.round(b.distance))} m bort`);

/**
 * Stannar solen tills den går ner? Horisontprofilen räknar från solens mitt,
 * almanackan från dess överkant, så några minuter får skilja.
 */
export const lastsToSunset = (moment, sunset) => moment.until >= sunset - 15;

/**
 * Beskedet i rutan: när solen kommer eller går, och varför.
 * @param {import("./ranking.js").Entry} entry
 * @param {object} o
 * @param {Blocker|null} o.blocker - huset som skymmer nu
 * @param {Blocker|null} o.nextBlocker - huset som tar solen sedan, på den första sidan som tappar den
 * @param {number} o.sunset - minuter från midnatt
 * @param {boolean} o.today
 * @param {number[][]} o.tomorrow - soltiderna dagen efter, på minst en sida
 */
export function verdict(entry, { blocker = null, nextBlocker = null, sunset = 1440, today = true, tomorrow = [] } = {}) {
  const { venue, moment, leafUntil = null } = entry;
  const several = venue.sides.length > 1;
  const leaf = leafUntil === null ? "" : ` Till ${hhmm(leafUntil)} skymmer löv troligen solen.`;
  if (moment.part) {
    const { sunny, shady } = splitSides(entry);
    const sun = `Mot ${swedishList(sunny)} ${sunny.length > 1 ? "som längst " : ""}till ${hhmm(moment.until)}.`;
    const shade = blocker && shady.length === 1 ? `Mot ${shady[0]} skuggar ${houseAt(blocker)}.` : `Skugga mot ${swedishList(shady)}.`;
    return { title: partTitle(entry), detail: `${sun} ${shade}${leaf}` };
  }
  if (moment.status === "sun") {
    // Sidorna kan tappa solen olika tider. Då gäller klockslaget den första.
    const first = venue.sides[moment.sides.findIndex((m) => m.until === moment.until)]?.label;
    const later = several && moment.sides.some((m) => m.until > moment.until) ? `Sedan kommer skuggan mot ${first}, senare mot resten.` : null;
    const then = lastsToSunset(moment, sunset) ? "Sedan går solen ner." : (later ?? (nextBlocker ? `Sedan skuggar ${houseAt(nextBlocker)}.` : "Sedan kommer skuggan."));
    return { title: `Sol till ${hhmm(moment.until)}`, detail: `${duration(moment.stay)} kvar. ${then}${leaf}` };
  }
  if (moment.status === "night") {
    if (moment.next) return { title: `Sol från ${hhmm(moment.next[0])}`, detail: `Solen har inte gått upp än.${several ? ` Först mot ${venue.sides[moment.nextSide].label}.` : ""}` };
    const day = today ? "I morgon" : "Dagen efter";
    return { title: "Solen är nere", detail: tomorrow.length ? `${day} är det sol ${intervals(tomorrow)}${several ? " på någon sida av huset" : ""}.` : `${day} når solen inte hit alls.` };
  }
  const now = blocker ? `Skuggas av ${houseAt(blocker)}.` : "Husen runt om skuggar.";
  if (moment.next) return { title: `Skugga till ${hhmm(moment.next[0])}`, detail: `${now} Sedan sol ${several ? `mot ${venue.sides[moment.nextSide].label} ` : ""}i ${duration(moment.next[1] - moment.next[0])}.` };
  return { title: today ? "Ingen mer sol i dag" : "Ingen mer sol den dagen", detail: now };
}

function hoursText({ open, venue }) {
  if (!open) return null;
  if (venue.hours.every((day) => day.some(([a, b]) => a === 0 && b === 1440))) return "Öppet dygnet runt";
  if (open.open) return `Öppet till ${hhmm(open.until)}`;
  return open.opens !== undefined ? `Stängt, öppnar ${hhmm(open.opens)}` : "Stängt";
}

/** Saknas tillstånd kan det bero på att registret har ett annat namn, så det är inget nej. */
function alcoholText({ alcohol, alcoholSource }) {
  if (!alcohol) return "Alkohol: okänt. Inget serveringstillstånd hittat i Malmö stads register.";
  return alcoholSource === "register" ? "Serveringstillstånd enligt Malmö stads register." : null;
}

function positionText({ source, facing, street, sides }) {
  if (sides.length > 1) return "Ingen vet på vilken sida av huset uteserveringen ligger, så solen räknas för varje sida.";
  if (source === "yta") return "Uteserveringen är inritad i OpenStreetMap, så läget är exakt.";
  if (source === "ute") return "Läget kommer från OpenStreetMap.";
  if (source === "fasad") return `Uppskattat läge: framför fasaden mot ${compass(facing)}${street ? `, ${street}` : ""}.`;
  return "Osäkert läge: adressen är känd, men inte var uteserveringen ligger.";
}

/** Klockslag när de är säkra nog, annars bara hur mycket det rör sig om. */
function leafText(entry) {
  const timed = entry.sideLeaves.some((list) => list.length);
  if (!timed && !entry.leafShade) return null;
  // Med flera sidor står tiderna redan vid varje sida, se sunFacts().
  if (timed && entry.sides.length > 1) return "Grönt är sol som löv troligen skymmer. Det är inte inräknat i soltiderna.";
  const what = timed
    ? `Löv skymmer troligen solen ungefär ${intervals(entry.leaves)}.`
    : `Träd med löv skymmer ${isLeafy(entry) ? "det mesta" : "en del"} av solen här.`;
  return `${what} Det är inte inräknat i soltiderna.`;
}

/** Måtten bakom beskedet. */
function measureText(sun, blocker) {
  const height = `Solen står ${sun.altitudeDeg.toFixed(0)}° högt i ${compass(sun.bearingDeg)}.`;
  if (!blocker) return height;
  return `${height} Huset som skymmer${blocker.side.label ? ` mot ${blocker.side.label}` : ""} är cirka ${Math.round(blocker.building.height)} m högt, och ${Math.ceil(blocker.requiredHeight)} m räcker.`;
}

const sunText = (list, leaves) =>
  `${list.length ? `sol ${intervals(list)}` : "ingen sol den här dagen"}${leaves.length ? `, trolig lövskugga ${intervals(leaves)}` : ""}`;

/** Dagen som en färgad remsa, en per sida när serveringen kan ligga på flera. */
function dayStrips({ venue, sides, sideLeaves }, minutes, range) {
  const strip = (list, i) => {
    const { label } = venue.sides[i];
    // Lövtiderna målas ovanpå soltiderna.
    const colors = [sunGradient(sideLeaves[i], range, "var(--color-sun-leafy)"), sunGradient(list, range, "var(--color-sun)")];
    return [
      label && h("p.strip-side", { "aria-hidden": "true" }, `Mot ${label}`),
      h(
        "div.strip-day",
        { role: "img", "aria-label": `${label ? `Mot ${label}: ` : ""}${sunText(list, sideLeaves[i])}`, style: `background-image: ${colors.join(", ")}` },
        h("span.strip-now", { style: `left: ${positionIn(range, minutes)}%` })
      ),
    ];
  };
  return h(
    sides.length > 1 ? "div.strip.has-sides" : "div.strip",
    {},
    ...sides.flatMap(strip),
    h("div.strip-hours", { "aria-hidden": "true" }, hourMarks(range).map(({ hour, at }) => h("span", { style: `left: ${at}%` }, String(hour))))
  );
}

/** Dagens soltider i ord, en rad per sida. */
const sunFacts = ({ venue, sides, sideLeaves }, fact) =>
  sides.map((list, i) => {
    const { label } = venue.sides[i];
    if (label) return fact(list.length ? "sun" : "shade", `Mot ${label}: ${sunText(list, sideLeaves[i])}`);
    return list.length > 0 && fact("sun", `Sol den här dagen: ${intervals(list)}`);
  });

/**
 * @param {object} o
 * @param {"up"|"down"|null|undefined} o.vote - undefined döljer frågan
 * @returns {Node[]}
 */
export function placePanel({ entry, minutes, range, sun, message, blocker, clouds, vote, on }) {
  const { venue, moment } = entry;
  const fact = (name, ...content) => h("p.fact", {}, icon(name), h("span", {}, ...content));
  const link = (href, ...content) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, ...content);
  const edit = `https://www.openstreetmap.org/edit#map=20/${venue.seat[1]}/${venue.seat[0]}`;
  const hours = hoursText(entry);
  const leaves = leafText(entry);
  // Med sol på bara någon sida finns det inget besked att hålla med om.
  const question = moment.part ? "Har uteserveringen sol nu?" : "Stämmer det på plats?";
  const about = [
    VENUE_LABELS[venue.type],
    venue.alcohol && (venue.alcohol === "yes" ? "serverar alkohol" : "serverar inte alkohol"),
    entry.distance !== null && `${meters(entry.distance)} bort`,
    venue.address ?? venue.street,
  ].filter(Boolean);

  return [
    h(
      "header.place-head",
      {},
      h("div", {}, h("h1", { tabindex: "-1" }, venue.name), about.length > 0 && h("p", {}, about.join(", "))),
      h("button.icon-button", { type: "button", "aria-label": "Stäng", onclick: on.close }, icon("close"))
    ),
    h("div.verdict", { "data-status": lookOf(moment) }, h("p.verdict-title", {}, message.title), h("p", {}, message.detail)),
    dayStrips(entry, minutes, range),
    // Det som gör beskedet osäkert ska inte behöva letas fram.
    !venue.outdoorSource && fact("warning", `Ingen källa bekräftar att stället har uteservering.${venue.indoorPermit ? " Serveringstillståndet hos Malmö stad gäller inte uteservering." : ""}`),
    venue.sides.length > 1 && fact("warning", positionText(venue)),
    venue.source === "osaker" && fact("warning", positionText(venue)),
    venue.roof && fact("warning", "Platsen ligger under ett tak, så solen når kanske inte in."),
    leaves && fact("warning", leaves),
    h(
      "div.place-actions",
      {},
      h("a.button.is-primary", { href: `https://www.google.com/maps/dir/?api=1&destination=${venue.lat},${venue.lon}`, target: "_blank", rel: "noopener noreferrer" }, "Vägbeskrivning"),
      h("button.button", { type: "button", "aria-pressed": String(entry.favorite), onclick: on.favorite }, icon(entry.favorite ? "starFilled" : "star"), entry.favorite ? "Sparad" : "Spara"),
      h("button.button", { type: "button", "aria-label": "Dela", onclick: on.share }, icon("share"))
    ),
    vote !== undefined &&
      h(
        "div.vote",
        { role: "group", "aria-label": question },
        h("span", {}, vote ? "Tack, det gör beräkningen bättre." : question),
        h("button.button", { type: "button", "aria-pressed": String(vote === "up"), onclick: () => on.vote("up") }, "Ja"),
        h("button.button", { type: "button", "aria-pressed": String(vote === "down"), onclick: () => on.vote("down") }, "Nej")
      ),
    h(
      "div.facts",
      {},
      hours && fact("clock", hours),
      ...sunFacts(entry, fact),
      moment.status !== "night" && fact("shade", measureText(sun, blocker)),
      clouds && fact("cloud", clouds),
      alcoholText(venue) && fact("glass", alcoholText(venue)),
      venue.source !== "yta" &&
        fact("route", venue.source !== "osaker" && venue.sides.length === 1 && `${positionText(venue)} `, link(edit, venue.unverified ? "Lägg till stället i OpenStreetMap" : "Rita in uteserveringen i OpenStreetMap")),
      venue.source === "yta" && fact("route", positionText(venue)),
      venue.website && fact("globe", link(venue.website, "Webbplats"))
    ),
  ].filter(Boolean);
}
