// Panelen för ett valt ställe: beskedet, dagens soltider och hur säkert det är.

import { duration, hhmm } from "./clock.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { VENUE_LABELS } from "./labels.js";
import { isLeafy } from "./ranking.js";
import { meters } from "./rows.js";
import { hourMarks, positionIn, sunGradient } from "./timeline.js";

const COMPASS = ["norr", "nordost", "öster", "sydost", "söder", "sydväst", "väster", "nordväst"];
const compass = (deg) => COMPASS[Math.round(deg / 45) % 8];
const interval = ([a, b]) => `${hhmm(a)}–${hhmm(b)}`;
const intervals = (list) => list.map(interval).join(" och ");

/**
 * @typedef {{building: object, distance: number, requiredHeight: number, own: boolean}} Blocker
 */

const houseName = ({ building, own }) => (own ? "det egna huset" : (building.name ?? (building.street ? `ett hus på ${building.street}` : "ett hus")));
const houseAt = (b) => (b.own ? houseName(b) : `${houseName(b)}, ${Math.max(1, Math.round(b.distance))} m bort`);

/**
 * Beskedet i rutan: när solen kommer eller går, och varför.
 * @param {import("./ranking.js").Entry} entry
 * @param {object} o
 * @param {Blocker|null} o.blocker - huset som skymmer nu
 * @param {Blocker|null} o.nextBlocker - huset som tar solen sedan
 * @param {number} o.sunset - minuter från midnatt
 * @param {boolean} o.today
 * @param {number[][]} o.tomorrow - soltiderna dagen efter
 */
export function verdict({ moment }, { blocker = null, nextBlocker = null, sunset = 1440, today = true, tomorrow = [] } = {}) {
  if (moment.status === "sun") {
    // Horisontprofilen räknar från solens mitt, almanackan från dess överkant.
    const then = moment.until >= sunset - 15 ? "Sedan går solen ner." : nextBlocker ? `Sedan skuggar ${houseAt(nextBlocker)}.` : "Sedan kommer skuggan.";
    return { title: `Sol till ${hhmm(moment.until)}`, detail: `${duration(moment.stay)} kvar. ${then}` };
  }
  if (moment.status === "night") {
    if (moment.next) return { title: `Sol från ${hhmm(moment.next[0])}`, detail: "Solen har inte gått upp än." };
    const day = today ? "I morgon" : "Dagen efter";
    return { title: "Solen är nere", detail: tomorrow.length ? `${day} är det sol ${intervals(tomorrow)}.` : `${day} når solen inte hit alls.` };
  }
  const now = blocker ? `Skuggas av ${houseAt(blocker)}.` : "Husen runt om skuggar.";
  if (moment.next) return { title: `Skugga till ${hhmm(moment.next[0])}`, detail: `${now} Sedan sol i ${duration(moment.next[1] - moment.next[0])}.` };
  return { title: today ? "Ingen mer sol i dag" : "Ingen mer sol den dagen", detail: now };
}

function hoursText({ open, venue }) {
  if (!open) return null;
  if (venue.hours.every((day) => day.some(([a, b]) => a === 0 && b === 1440))) return "Öppet dygnet runt";
  if (open.open) return `Öppet till ${hhmm(open.until)}`;
  return open.opens !== undefined ? `Stängt, öppnar ${hhmm(open.opens)}` : "Stängt";
}

function positionText({ source, facing, street }) {
  if (source === "yta") return "Uteserveringen är inritad i OpenStreetMap, så läget är exakt.";
  if (source === "ute") return "Läget kommer från OpenStreetMap.";
  if (source === "fasad") return `Uppskattat läge: framför fasaden mot ${compass(facing)}${street ? `, ${street}` : ""}.`;
  return "Osäkert läge: adressen är känd, men inte var uteserveringen ligger.";
}

/** Måtten bakom beskedet. */
function measureText(sun, blocker) {
  const height = `Solen står ${sun.altitudeDeg.toFixed(0)}° högt i ${compass(sun.bearingDeg)}.`;
  if (!blocker) return height;
  return `${height} Huset som skymmer är cirka ${Math.round(blocker.building.height)} m högt, och ${Math.ceil(blocker.requiredHeight)} m räcker.`;
}

function dayStrip(entry, minutes, range) {
  const text = entry.intervals.length ? `Sol ${intervals(entry.intervals)}` : "Ingen sol den här dagen";
  return h(
    "div.strip",
    { role: "img", "aria-label": text },
    h("div.strip-day", { style: `background-image: ${sunGradient(entry.intervals, range, "var(--color-sun)")}` }, h("span.strip-now", { style: `left: ${positionIn(range, minutes)}%` })),
    h("div.strip-hours", {}, hourMarks(range).map(({ hour, at }) => h("span", { style: `left: ${at}%` }, String(hour))))
  );
}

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
    h("div.verdict", { "data-status": moment.status }, h("p.verdict-title", {}, message.title), h("p", {}, message.detail)),
    dayStrip(entry, minutes, range),
    // Det som gör beskedet osäkert ska inte behöva letas fram.
    !venue.outdoorSource && fact("warning", "Ingen källa bekräftar att stället har uteservering."),
    venue.source === "osaker" && fact("warning", positionText(venue)),
    venue.roof && fact("warning", "Platsen ligger under ett tak, så solen når kanske inte in."),
    entry.leafShade > 0 && fact("warning", `Träd med löv skymmer ${isLeafy(entry) ? "det mesta" : "en del"} av solen här. Det är inte inräknat i soltiderna.`),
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
        { role: "group", "aria-label": "Stämmer det på plats?" },
        h("span", {}, vote ? "Tack, det gör beräkningen bättre." : "Stämmer det på plats?"),
        h("button.button", { type: "button", "aria-pressed": String(vote === "up"), onclick: () => on.vote("up") }, "Ja"),
        h("button.button", { type: "button", "aria-pressed": String(vote === "down"), onclick: () => on.vote("down") }, "Nej")
      ),
    h(
      "div.facts",
      {},
      hours && fact("clock", hours),
      entry.intervals.length > 0 && fact("sun", `Sol den här dagen: ${intervals(entry.intervals)}`),
      moment.status !== "night" && fact("shade", measureText(sun, blocker)),
      clouds && fact("cloud", clouds),
      venue.alcoholSource === "register" && fact("glass", "Serveringstillstånd enligt Malmö stads register."),
      venue.source !== "yta" &&
        fact("route", venue.source !== "osaker" && `${positionText(venue)} `, link(edit, venue.unverified ? "Lägg till stället i OpenStreetMap" : "Rita in uteserveringen i OpenStreetMap")),
      venue.source === "yta" && fact("route", positionText(venue)),
      venue.website && fact("globe", link(venue.website, "Webbplats"))
    ),
  ].filter(Boolean);
}
