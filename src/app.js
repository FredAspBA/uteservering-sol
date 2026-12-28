// Sol-appen. Håller tillståndet (tid, filter, valt ställe) och kopplar ihop
// delarna: listan (card.js, ranking.js), kartan (mapView.js), skuggvyn
// (isoHero.js) och dagskurvan (curve.js).

import { cardDetail, createCard, lookOf, meters, verdict } from "./card.js";
import { loadCity } from "./city.js";
import { addDays, formatDay, hhmm, malmoDate, malmoTime, weekday } from "./clock.js";
import { fetchTagging } from "./cloud.js";
import { cloudBand, curvePath, sliderRange } from "./curve.js";
import { hasLeaves, leafIntervals, leafUntil, leafyWherever, momentOf, overlap, sunIntervals } from "./day.js";
import { h, setText } from "./dom.js";
import { isFavorite, toggleFavorite } from "./favorites.js";
import { distance, pointInRings, toMeters } from "./geo.js";
import { findBlocker } from "./horizon.js";
import { openAt } from "./hours.js";
import { fillIcons } from "./icons.js";
import { createIsoHero } from "./isoHero.js";
import { VENUE_LABELS } from "./labels.js";
import { createMapView } from "./mapView.js";
import { registerServiceWorker } from "./pwa.js";
import { matches, rank, searchKey } from "./ranking.js";
import { sunAt, sunTimes } from "./sun.js";
import { loadVenues } from "./venues.js";
import { clearVotes, exportVotes, getVote, recordVote, voteCount } from "./votes.js";
import { fetchCloudForecast, findClosestForecast } from "./weather.js";

const VIEW_KEY = "uteservering-sol:hero-view-mode";
const PAGE_SIZE = 24;
const RANK_DELAY_MS = 100;
const TICK_MS = 20_000;
const STALE_MS = 3 * 60 * 60 * 1000;
const VOTE_WINDOW_MS = 30 * 60 * 1000;
const FAR_AWAY_M = 15_000;
const CENTER = [13.003, 55.605];

const $ = (id) => document.getElementById(id);
const wide = matchMedia("(min-width: 960px)");

const state = {
  ...malmoTime(new Date()),
  live: true, // följer klockan
  range: null, // reglagets spann, {from, to}
  sun: null,
  query: "",
  filters: new Set(),
  sort: "best",
  limit: PAGE_SIZE,
  focus: null, // markerat ställe på kartan (Entry)
  pinned: null, // ställe som ligger först i listan oavsett sortering
  user: null, // {x, y, accuracy}
  view: "map",
};

// sides: soltiderna för varje sida av huset (se Venue.sides), sideLeaves: när löv
// troligen skymmer där. intervals: sol på minst en sida. everywhere: på alla.
/** @type {Array<import("./ranking.js").Entry & {sides: number[][][], sideLeaves: number[][][], intervals: number[][], everywhere: number[][], expanded: boolean, card: object|null}>} */
let entries = [];
let ranked = [];
let city = null;
let forecast = null;
let map = null;
let iso = null;

const shownDate = () => malmoDate(state.day, state.minutes);
const entryById = (id) => entries.find((e) => e.venue.id === id) ?? null;

// ---------- Tid ----------

function setTime(day, minutes, { live = false } = {}) {
  const newDay = day !== state.day || !state.range;
  Object.assign(state, { day, minutes: Math.min(1439, Math.max(0, minutes)), live });
  if (newDay) {
    state.range = sliderRange(day);
    for (const e of entries) {
      e.sides = e.venue.sides.map((s) => sunIntervals(s.horizon, day));
      e.intervals = overlap(e.sides, 1);
      e.everywhere = overlap(e.sides, e.sides.length);
      e.leafShade = hasLeaves(day) ? (e.venue.treeShade ?? 0) : 0;
      e.sideLeaves = e.venue.sides.map((s, i) => leafIntervals(s.leaf, e.sides[i], day));
      e.leaves = leafyWherever(e.sides, e.sideLeaves);
    }
  }
  state.sun = sunAt(shownDate());
  const wd = weekday(day);
  for (const e of entries) {
    e.moment = momentOf(e.sides, state.sun, state.minutes);
    e.leafUntil = leafUntil(e.leaves, state.minutes, e.moment);
    e.open = openAt(e.venue.hours, wd, state.minutes);
  }
  renderTime();
  renderCards();
  renderHero();
  if (newDay) renderCurve();
  scheduleList();
}

function goLive() {
  const now = malmoTime(new Date());
  setTime(now.day, now.minutes, { live: true });
}

function tick() {
  if (!state.live || document.hidden) return;
  const now = malmoTime(new Date());
  if (now.day !== state.day || now.minutes !== state.minutes) goLive();
}

function renderTime() {
  const { day, minutes, range, live } = state;
  const slider = $("time-slider");
  slider.min = range.from;
  slider.max = range.to;
  slider.value = minutes;
  slider.setAttribute("aria-valuetext", hhmm(minutes));
  setText($("time-display"), hhmm(minutes));
  // Den som skriver datumet för hand blir av med halva om fältet skrivs om.
  if ($("date-input").value !== day) $("date-input").value = day;
  $("now-button").setAttribute("aria-pressed", String(live));
}

const clearAt = (minutes) => findClosestForecast(forecast, malmoDate(state.day, minutes))?.clearPercent ?? null;

const OVERCAST = 10; // procent klar himmel

function cloudText(minutes) {
  const clear = clearAt(minutes);
  if (clear === null) return null;
  const sky = clear >= 90 ? "klart" : clear >= 65 ? "mest klart" : clear >= 35 ? "halvklart" : clear > OVERCAST ? "mest molnigt" : "mulet";
  return `Prognos från SMHI: ${sky}, ${100 - clear} % moln.`;
}

/** Kurvan visar de ställen som filtren släpper igenom, utom "Sol nu". */
function renderCurve() {
  const { range } = state;
  const filters = new Set([...state.filters].filter((f) => f !== "sun"));
  const query = searchKey(state.query);
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const clouds = cloudBand(range, clearAt);
  const shown = entries.filter((e) => matches(e, filters, query));
  const svg = $("curve");
  svg.setAttribute("viewBox", "0 0 1000 100");
  svg.replaceChildren(
    el("path", { class: "curve-area is-part", d: curvePath(shown.map((e) => e.intervals), range) }),
    el("path", { class: "curve-area", d: curvePath(shown.map((e) => e.everywhere), range) }),
    ...clouds.map(({ x, w, opacity }) => el("rect", { class: "curve-cloud", x, y: 0, width: w, height: 100, opacity }))
  );
  setText($("scale-from"), hhmm(range.from));
  setText($("scale-key"), `Guld: sol. Dämpat: på någon sida.${clouds.length ? " Grått: moln." : ""}`);
  setText($("scale-to"), hhmm(range.to));
}

function renderStatusLine() {
  const { day, minutes, live } = state;
  const today = malmoTime(new Date()).day;
  const when = live ? "just nu" : `${day === today ? "" : `${formatDay(day)} `}kl ${hhmm(minutes)}`;
  const light = sunTimes(day);
  const line = $("status-line");
  if (minutes >= light.to || minutes <= light.from) {
    const over = minutes >= light.to;
    line.replaceChildren(
      over ? `Solen gick ner ${hhmm(light.to)}. ` : `Solen går upp ${hhmm(light.from)}. `,
      over &&
        h("button.link-button", { type: "button", onclick: () => setTime(addDays(day, 1), 12 * 60) }, state.live ? "Se i morgon" : "Se dagen efter")
    );
    return;
  }
  const sunny = entries.filter((e) => e.moment.status === "sun");
  const part = sunny.filter((e) => e.moment.part).length;
  const of = `av ${entries.length} ställen`;
  const sunset = `Solen går ner ${hhmm(light.to)}.`;
  const clouds = cloudText(minutes);
  const overcast = clouds && clearAt(minutes) <= OVERCAST;
  const more = part ? `, och ${part} till på någon sida av huset` : "";
  const text = overcast
    ? [clouds, `${sunny.length} ${of} får sol ${when} om det spricker upp.`, sunset]
    : [`${sunny.length - part} ${of} har sol ${when}${more}.`, sunset, clouds];
  setText(line, text.filter(Boolean).join(" "));
}

// ---------- Listan ----------

let listTimer = null;
function scheduleList() {
  listTimer ??= setTimeout(renderList, RANK_DELAY_MS, { hold: true });
}

const cardState = (e) => ({ day: state.day, minutes: state.minutes, range: state.range, expanded: e.expanded, focused: e === state.focus });

/** Uppdaterar de kort som syns, utan att ändra ordningen. */
function renderCards() {
  for (const e of entries) if (e.card) e.card.update(cardState(e));
}

/**
 * @param {{hold?: boolean}} options - hold: öppna kort ligger kvar på sin plats
 *   medan resten sorteras om runt dem. Den som drar i tiden för att se när
 *   solen försvinner från ett ställe ska inte tappa bort det.
 */
function renderList({ hold = false } = {}) {
  clearTimeout(listTimer);
  listTimer = null;
  ranked = rank(entries, state);
  const list = $("results-list");
  const { pinned } = state;
  const held = new Map();
  if (hold) [...list.children].forEach((node, i) => held.set(entries.find((e) => e.expanded && e.card?.node === node), i));
  held.delete(undefined);
  if (pinned) held.set(pinned, 0);
  const visible = ranked.filter((e) => !held.has(e)).slice(0, Math.max(0, state.limit - held.size));
  for (const [e, i] of [...held].sort((a, b) => a[1] - b[1])) visible.splice(i, 0, e);
  const hidden = ranked.filter((e) => !held.has(e)).length + held.size - visible.length;

  // Flytta så få kort som möjligt: ett kort som flyttas tappar tangentbordsfokus.
  const active = document.activeElement;
  const keep = new Set(visible);
  for (const e of entries) {
    if (!e.card || keep.has(e)) continue;
    e.card.node.remove();
    e.card = null;
    e.expanded = false;
  }
  list.querySelector(".empty")?.remove();
  let next = list.firstChild;
  for (const e of visible) {
    if (!e.card) {
      e.card = createCard(e, { onToggle: toggle, detail });
      e.card.update(cardState(e));
    }
    if (e.card.node === next) next = next.nextSibling;
    else list.insertBefore(e.card.node, next);
  }
  if (active !== document.activeElement && active?.isConnected) active.focus({ preventScroll: true });
  if (!visible.length) list.append(emptyNode());

  setText($("result-count"), `${ranked.length.toLocaleString("sv-SE")} ${ranked.length === 1 ? "ställe" : "ställen"}`);
  const more = $("load-more");
  more.hidden = hidden === 0;
  setText(more, `Visa ${Math.min(PAGE_SIZE, hidden)} till`);
  renderStatusLine();
  renderHero();
}

function emptyNode() {
  const night = state.filters.has("sun") && state.sun.altitudeDeg <= 0;
  return h(
    "li.empty",
    {},
    h("p", {}, night ? "Solen är nere, så inget ställe har sol nu." : "Inget ställe matchar."),
    h("button.action", { type: "button", onclick: resetFilters }, "Ta bort alla filter")
  );
}

function resetFilters() {
  state.filters.clear();
  state.query = "";
  $("search-input").value = "";
  for (const chip of document.querySelectorAll("[data-filter]")) chip.setAttribute("aria-pressed", "false");
  filtersChanged();
}

function filtersChanged() {
  state.pinned = null;
  state.limit = PAGE_SIZE;
  setMessage(null);
  renderCurve();
  renderList();
}

function setMessage(text) {
  $("message").hidden = !text;
  setText($("message"), text ?? "");
}

// ---------- Ett ställe ----------

/** Öppnar eller stänger ett kort. Det öppnade stället markeras på kartan. */
function toggle(e) {
  e.expanded = !e.expanded;
  if (e.expanded) focus(e, { pan: true });
  renderCards();
}

function focus(e, { pan }) {
  state.focus = e;
  map.setFocus(e?.venue ?? null, { pan });
  if (e && state.view === "iso") iso.setFocus(e.venue, city);
  renderHero();
}

/** Lägger stället överst i listan, öppet. */
function pin(e, { pan = true } = {}) {
  state.pinned = e;
  e.expanded = true;
  focus(e, { pan });
  renderList();
  renderCards();
}

/** Klick på kartan: ett ställe, eller null när man klickat bredvid. */
function selectOnMap(id) {
  const e = entryById(id);
  if (e) return pin(e, { pan: false });
  focus(null, { pan: false });
  renderCards();
}

/** Huset som skymmer (den första sidan i skugga), eller null om det är sol, natt eller okänt. */
function blockerOf({ venue, moment }) {
  if (!city) return null;
  const side = venue.sides[moment.sides.findIndex((m) => m.status === "shade")];
  const hit = side && findBlocker(side.x, side.y, state.sun, city.buildings);
  if (!hit) return null;
  const [x, y] = toMeters(venue.lon, venue.lat);
  return { ...hit, own: pointInRings(x, y, hit.building.rings), side: side.label };
}

function detail(e) {
  const at = shownDate();
  const blocker = blockerOf(e);
  const canVote = e.moment.status !== "night" && Math.abs(Date.now() - at) < VOTE_WINDOW_MS;
  const refresh = () => e.card?.update(cardState(e));
  return cardDetail({
    entry: e,
    sun: state.sun,
    blocker,
    clouds: e.moment.status === "sun" ? cloudText(state.minutes) : null,
    vote: canVote ? getVote(e.venue.id, at.toISOString()) : undefined,
    showOnMap: !wide.matches,
    on: {
      map: () => showInHero(e, "map"),
      shadow: () => showInHero(e, "iso"),
      share: () => share(e),
      favorite: () => {
        e.favorite = toggleFavorite(e.venue.id);
        refresh();
        if (state.filters.has("favorites")) renderList();
      },
      vote: (answer) => {
        recordVote(
          e.venue.id,
          e.venue.name,
          at.toISOString(),
          {
            status: lookOf(e.moment), // "part": Ja betyder sol, Nej skugga
            altitudeDeg: state.sun.altitudeDeg,
            bearingDeg: state.sun.bearingDeg,
            blockerName: blocker ? (blocker.own ? "det egna huset" : (blocker.building.name ?? blocker.building.street ?? undefined)) : undefined,
            distanceMeters: blocker?.distance,
          },
          answer
        );
        refresh();
        renderVoteCount();
      },
    },
  });
}

async function share(e) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("s", e.venue.id);
  if (!state.live) {
    url.searchParams.set("d", state.day);
    url.searchParams.set("t", hhmm(state.minutes));
  }
  const title = `${e.venue.name}: ${verdict(e, state.minutes).title.toLowerCase()}`;
  try {
    if (navigator.share) await navigator.share({ title, url: url.href });
    else {
      await navigator.clipboard.writeText(url.href);
      setMessage(`Länken till ${e.venue.name} är kopierad.`);
    }
  } catch (err) {
    if (err.name !== "AbortError") setMessage(`Kopiera länken själv: ${url.href}`);
  }
}

// ---------- Kartan och skuggvyn ----------

function renderHero() {
  if (!map) return;
  const { sun, focus: e, view } = state;
  $("hero-caption").hidden = !e;
  if (e) {
    const v = verdict(e, state.minutes);
    $("hero-caption").replaceChildren(h("strong", {}, e.venue.name), `: ${v.title}, ${v.detail}`);
  }
  if (view === "iso") {
    if (e) iso.render({ sun, statuses: e.moment.sides.map((m) => m.status), blocker: blockerOf(e)?.building ?? null });
    return;
  }
  map.setSun(sun);
  const shown = e && !ranked.includes(e) ? [e, ...ranked] : ranked;
  map.setVenues(
    shown.map(({ venue, moment, open }) => ({
      id: venue.id,
      x: venue.x,
      y: venue.y,
      name: venue.name,
      status: lookOf(moment),
      uncertain: !venue.outdoorSource,
      dim: open?.open === false,
    }))
  );
}

function setView(view) {
  state.view = view;
  $("map-canvas").hidden = view !== "map";
  $("map-controls").hidden = view !== "map";
  $("legend").hidden = view !== "map";
  $("iso-canvas").hidden = view !== "iso";
  $("view-map").setAttribute("aria-pressed", String(view === "map"));
  $("view-iso").setAttribute("aria-pressed", String(view === "iso"));
  if (view === "iso") {
    state.focus ??= state.pinned ?? ranked[0] ?? null;
    if (state.focus) iso.setFocus(state.focus.venue, city);
    renderCards();
  }
  renderHero();
}

function showInHero(e, view) {
  focus(e, { pan: true });
  setView(view);
  if (!wide.matches) $("hero").scrollIntoView({ block: "start" });
}

// ---------- Nära mig ----------

function locate() {
  if (!navigator.geolocation) return setMessage("Webbläsaren kan inte ge en position.");
  setMessage("Hämtar din position …");
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const [x, y] = toMeters(coords.longitude, coords.latitude);
      const [cx, cy] = toMeters(...CENTER);
      if (distance(x, y, cx, cy) > FAR_AWAY_M) return setMessage("Du verkar inte vara i Malmö, så avstånden visas inte.");
      setUser({ x, y, accuracy: coords.accuracy });
      const sunny = ranked.filter((e) => e.moment.status === "sun").sort((a, b) => a.distance - b.distance);
      const none = `Inget ställe i listan har sol ${state.live ? "just nu" : `kl ${hhmm(state.minutes)}`}.`;
      setMessage(sunny.length ? `Närmast med sol: ${sunny[0].venue.name}, ${meters(sunny[0].distance)} bort.` : none);
    },
    (err) =>
      setMessage(
        err.code === err.PERMISSION_DENIED
          ? "Appen får inte läsa din position. Tillåt det i webbläsarens inställningar för sidan."
          : "Det gick inte att få fram din position. Prova igen."
      ),
    { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
  );
}

function setUser(user) {
  state.user = user;
  for (const e of entries) e.distance = user ? distance(user.x, user.y, e.venue.x, e.venue.y) : null;
  $("near-me").setAttribute("aria-pressed", String(Boolean(user)));
  if (!user && state.sort === "nearest") state.sort = $("sort").value = "best";
  map.setUser(user, { pan: Boolean(user) });
  filtersChanged();
  renderCards();
}

// ---------- Start ----------

function renderVoteCount() {
  const n = voteCount();
  setText($("vote-count"), n ? `${n} svar sparade i webbläsaren.` : "Du har inte svarat om något ställe än.");
  $("export-votes").hidden = $("clear-votes").hidden = !n;
}

/** Den delade taggningslistan döljer ställen och fyller i det som OSM saknar. */
function applyTagging(tags) {
  const before = entries.length;
  entries = entries.filter(({ venue, card }) => {
    const t = tags[venue.key];
    const hide = t && (t.exclude === true || t.outdoor === "no");
    if (hide) card?.node.remove();
    if (t?.outdoor === "yes") venue.outdoorSource ??= "lista";
    if (t?.alcohol) venue.alcohol ??= t.alcohol;
    return !hide;
  });
  if (state.focus && !entries.includes(state.focus)) focus(null, { pan: false });
  if (!entries.includes(state.pinned)) state.pinned = null;
  if (entries.length !== before || Object.keys(tags).length) {
    renderCurve();
    renderList();
    renderCards();
  }
}

/** Ett riktigt datum i vårt århundrade; 2026-02-31 och halvskrivna årtal är det inte. */
const isDay = (text) => /^20\d\d-\d\d-\d\d$/.test(text ?? "") && !Number.isNaN(Date.parse(text)) && addDays(text, 0) === text;

function readLink() {
  const params = new URLSearchParams(location.search);
  const day = isDay(params.get("d")) ? params.get("d") : null;
  const t = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(params.get("t") ?? "");
  const link = { day, minutes: t ? Number(t[1]) * 60 + Number(t[2]) : null, venue: params.get("s") };
  // Länken gäller en gång. Annars visar en flik som laddas om i morgon gårdagens tid.
  if (day || t || link.venue) history.replaceState(null, "", location.pathname);
  return link;
}

function wire() {
  const shift = (n) => isDay(addDays(state.day, n)) && setTime(addDays(state.day, n), state.minutes);
  $("date-prev").addEventListener("click", () => shift(-1));
  $("date-next").addEventListener("click", () => shift(1));
  $("date-input").addEventListener("change", (ev) => isDay(ev.target.value) && setTime(ev.target.value, state.minutes));
  $("date-input").addEventListener("blur", renderTime);
  $("time-slider").addEventListener("input", (ev) => setTime(state.day, Number(ev.target.value)));
  $("now-button").addEventListener("click", goLive);

  let queryTimer = null;
  $("search-input").addEventListener("input", (ev) => {
    state.query = ev.target.value;
    clearTimeout(queryTimer);
    queryTimer = setTimeout(filtersChanged, 120);
  });
  for (const chip of document.querySelectorAll("[data-filter]")) {
    chip.addEventListener("click", () => {
      const f = chip.dataset.filter;
      const on = !state.filters.delete(f);
      if (on) state.filters.add(f);
      chip.setAttribute("aria-pressed", String(on));
      filtersChanged();
    });
  }
  $("sort").addEventListener("change", (ev) => {
    state.sort = ev.target.value;
    filtersChanged();
    if (state.sort === "nearest" && !state.user) locate();
  });
  $("near-me").addEventListener("click", () => {
    if (!state.user) return locate();
    setUser(null);
  });
  $("load-more").addEventListener("click", () => {
    const first = state.limit;
    state.limit += PAGE_SIZE;
    renderList({ hold: true });
    $("results-list").children[first]?.querySelector("button").focus({ preventScroll: true });
  });

  for (const view of ["map", "iso"]) {
    $(`view-${view}`).addEventListener("click", () => {
      setView(view);
      try {
        localStorage.setItem(VIEW_KEY, view);
      } catch {
        // Privat läge: valet gäller bara den här gången.
      }
    });
  }
  $("zoom-in").addEventListener("click", () => map.zoomBy(1.6));
  $("zoom-out").addEventListener("click", () => map.zoomBy(1 / 1.6));
  $("locate").addEventListener("click", locate);
  $("hero-caption").addEventListener("click", () => {
    pin(state.focus, { pan: false });
    state.focus.card.node.scrollIntoView({ block: "center" });
    state.focus.card.node.querySelector("button").focus({ preventScroll: true });
  });

  $("export-votes").addEventListener("click", () => {
    const href = URL.createObjectURL(new Blob([exportVotes()], { type: "application/json" }));
    h("a", { href, download: "uteservering-svar.json" }).click();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
  });
  $("clear-votes").addEventListener("click", () => {
    if (!confirm("Rensa alla svar som är sparade i den här webbläsaren?")) return;
    clearVotes();
    renderVoteCount();
    renderCards();
  });

  setInterval(tick, TICK_MS);
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = Date.now();
    // Den som kommer tillbaka efter flera timmar vill veta hur det är nu.
    else if (hiddenAt && Date.now() - hiddenAt > STALE_MS) goLive();
    else tick();
  });
}

async function init() {
  fillIcons();
  registerServiceWorker();
  map = createMapView($("map-canvas"), {
    onSelect: selectOnMap,
    // aria-disabled, inte disabled: annars tappar knappen tangentbordsfokus.
    onZoom({ canZoomIn, canZoomOut }) {
      $("zoom-in").setAttribute("aria-disabled", String(!canZoomIn));
      $("zoom-out").setAttribute("aria-disabled", String(!canZoomOut));
    },
  });
  iso = createIsoHero($("iso-canvas"));

  let venues;
  try {
    venues = await loadVenues();
  } catch (err) {
    console.error(err);
    $("status-line").replaceChildren(
      "Uteserveringarna kunde inte hämtas. Kontrollera nätet. ",
      h("button.link-button", { type: "button", onclick: () => location.reload() }, "Försök igen")
    );
    return;
  }
  entries = venues.map((venue) => ({
    venue,
    sides: [],
    intervals: [],
    everywhere: [],
    sideLeaves: [],
    moment: null,
    open: null,
    distance: null,
    favorite: isFavorite(venue.id),
    leafShade: 0,
    leaves: [],
    leafUntil: null,
    search: searchKey([venue.name, venue.address, venue.street, VENUE_LABELS[venue.type]].filter(Boolean).join(" ")),
    expanded: false,
    card: null,
  }));

  // Fälten kan vara ifyllda redan: man hann skriva, eller kom tillbaka hit.
  state.query = $("search-input").value;
  if ($("sort").value === "nearest") $("sort").value = "best"; // kräver platsen
  state.sort = $("sort").value;

  const link = readLink();
  const now = malmoTime(new Date());
  if (link.day || link.minutes !== null) setTime(link.day ?? now.day, link.minutes ?? now.minutes);
  else setTime(now.day, now.minutes, { live: true });
  wire();
  renderVoteCount();
  document.body.classList.add("is-ready");

  const linked = entryById(link.venue);
  if (linked) pin(linked);
  try {
    if (localStorage.getItem(VIEW_KEY) === "iso") setView("iso");
  } catch {
    // Privat läge.
  }

  // Resten kommer när det kommer; listan väntar inte på något av det.
  loadCity().then((c) => {
    city = c;
    map.setCity(c);
    setView(c ? state.view : "map");
    if (!c) setMessage("Husen på kartan kunde inte hämtas. Listan och soltiderna fungerar ändå.");
    renderCards();
  });
  fetchTagging().then(applyTagging);
  fetchCloudForecast(CENTER[1], CENTER[0]).then((f) => {
    forecast = f;
    renderCurve();
    renderStatusLine();
    renderCards();
  });
}

init();
