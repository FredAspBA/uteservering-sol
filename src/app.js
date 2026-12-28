// Sol-appen. Håller tillståndet (tid, filter, vy, valt ställe) och kopplar ihop
// delarna: kartan (mapView.js), raderna (rows.js) och ställepanelen (place.js).
//
// Tre vyer: "start" (kartan och tre förslag), "list" (allt, i grupper) och
// "place" (ett ställe). På bred skärm syns listan i startvyn.

import { addDays, formatDay, hhmm, malmoDate, malmoTime, weekday } from "./clock.js";
import { loadCity } from "./city.js";
import { fetchTagging } from "./cloud.js";
import { hasLeaves, leafIntervals, leafUntil, leafyWherever, momentOf, overlap, sunIntervals } from "./day.js";
import { arrange, h, setText } from "./dom.js";
import { isFavorite, toggleFavorite } from "./favorites.js";
import { distance, pointInRings, toMeters } from "./geo.js";
import { findBlocker } from "./horizon.js";
import { openAt } from "./hours.js";
import { fillIcons, icon } from "./icons.js";
import { VENUE_LABELS } from "./labels.js";
import { createMapView } from "./mapView.js";
import { lastsToSunset, placePanel, verdict } from "./place.js";
import { registerServiceWorker } from "./pwa.js";
import { GROUPS, groupOf, matches, pickTop, searchKey, sorted } from "./ranking.js";
import { createRow } from "./rows.js";
import { lookOf } from "./sides.js";
import { sunAt, sunTimes } from "./sun.js";
import { cloudGradient, sliderRange } from "./timeline.js";
import { loadVenues } from "./venues.js";
import { clearVotes, exportVotes, getVote, recordVote, voteCount } from "./votes.js";
import { fetchCloudForecast, findClosestForecast } from "./weather.js";

const RENDER_DELAY_MS = 100;
const TICK_MS = 20_000;
const STALE_MS = 3 * 60 * 60 * 1000;
const VOTE_WINDOW_MS = 30 * 60 * 1000;
const FAR_AWAY_M = 15_000;
const WALK_M = 1000;
const CENTER = [13.003, 55.605];
const ROWS = 5; // rader per grupp från början
const MORE_ROWS = 20;
const PIN_SPREAD_PX = 44;
// En numrerad nål ska inte hamna under kartans knappar.
const PIN_ROOM = { side: 24, top: 24, bottom: 76 };
const PIN_ROOM_WIDE = { side: 24, top: 76, bottom: 24 };

const $ = (id) => document.getElementById(id);
// Samma villkor som i style.css.
const wide = matchMedia("(min-width: 960px), (min-width: 640px) and (max-height: 480px)");

// Låga telefoner får två förslag i stället för tre, så att det blir karta kvar.
const short = matchMedia("(max-height: 700px)");

const state = {
  ...malmoTime(new Date()),
  live: true, // följer klockan
  range: null, // reglagets spann, {from, to}
  sun: null,
  query: "",
  filters: new Set(),
  hour: true, // förslagen ska ha minst en timmes sol kvar
  view: "start",
  place: null, // valt ställe (Entry)
  user: null, // {x, y, accuracy}
  nearUser: false, // utgår förslagen från användaren, eller från det som syns på kartan?
  shown: new Set(), // ställena som syns på kartan
  pinnable: new Set(), // de av dem som har plats för en nål
  city: false, // hela Malmö i listan
  open: new Set(["long", "short"]),
  rows: {},
};

// sides: soltiderna för varje sida av huset (se Venue.sides), sideLeaves: när löv
// troligen skymmer där.
/** @type {Array<import("./ranking.js").Entry & {sides: number[][][], sideLeaves: number[][][]}>} */
let entries = [];
let city = null;
let forecast = null;
let map = null;

const shownDate = () => malmoDate(state.day, state.minutes);
const entryById = (id) => entries.find((e) => e.venue.id === id) ?? null;
const isToday = () => state.day === malmoTime(new Date()).day;
const count = (n) => n.toLocaleString("sv-SE");

// ---------- Tid ----------

function setTime(day, minutes, { live = false } = {}) {
  const newDay = day !== state.day || !state.range;
  Object.assign(state, { day, minutes: Math.min(1439, Math.max(0, minutes)), live });
  if (newDay) {
    state.range = sliderRange(day);
    for (const e of entries) {
      e.sides = e.venue.sides.map((s) => sunIntervals(s.horizon, day));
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
  renderDock();
  if (newDay) renderDay();
  paintMap();
  if (state.view === "place") renderPlace();
  // Förslagen och listan sorteras om i lugnare takt än fingret rör sig.
  renderTimer ??= setTimeout(render, RENDER_DELAY_MS);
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

function renderDock() {
  const { minutes, range, live } = state;
  const slider = $("time-slider");
  slider.min = range.from;
  slider.max = range.to;
  slider.value = minutes;
  slider.setAttribute("aria-valuetext", hhmm(minutes));
  setText($("time-display"), hhmm(minutes));
  $("now-button").setAttribute("aria-pressed", String(live));
  setText($("cloud-text"), skyText(minutes) ?? "");
}

/** Det i dockan som bara ändras när dagen eller prognosen gör det. */
function renderDay() {
  const { day, range } = state;
  const light = sunTimes(day);
  const year = day.slice(0, 4) === malmoTime(new Date()).day.slice(0, 4) ? {} : { year: "numeric" };
  setText($("date-text"), formatDay(day, { weekday: "short", day: "numeric", month: "long", ...year }));
  // Den som skriver datumet för hand blir av med halva om fältet skrivs om.
  if ($("date-input").value !== day) $("date-input").value = day;
  setText($("sun-up"), `Sol upp ${hhmm(light.from)}`);
  setText($("sun-down"), `Sol ner ${hhmm(light.to)}`);
  $("slider-track").style.backgroundImage = cloudGradient(range, clearAt) ?? "";
  setText($("cloud-text"), skyText(state.minutes) ?? "");
}

const clearAt = (minutes) => findClosestForecast(forecast, malmoDate(state.day, minutes))?.clearPercent ?? null;

const OVERCAST = 10; // procent klar himmel

function skyText(minutes) {
  const clear = clearAt(minutes);
  if (clear === null) return null;
  return clear >= 90 ? "Klart" : clear >= 65 ? "Mest klart" : clear >= 35 ? "Halvklart" : clear > OVERCAST ? "Mest molnigt" : "Mulet";
}

// ---------- Vilka ställen ----------

const filtered = () => {
  const query = searchKey(state.query);
  return entries.filter((e) => matches(e, state.filters, query));
};

/**
 * Vilka ställen vyerna handlar om just nu. Den som söker eller tittar på sina
 * sparade vill se dem var de än ligger; annars gäller det som är nära.
 */
function selection() {
  const all = filtered();
  if (searchKey(state.query)) return { list: all, title: "Sökträffar", top: "Sökträffar i solen", more: "träffar" };
  if (state.filters.has("favorites")) return { list: all, title: "Sparade", top: "Sparade i solen", more: "sparade" };
  if (state.nearUser) return { list: all.filter((e) => e.distance <= WALK_M), title: "Inom gångavstånd", top: "Närmast dig i solen", more: "inom gångavstånd", all };
  return { list: all.filter((e) => state.shown.has(e)), title: "På kartan", top: "Bäst sol på kartan", more: "på kartan", all };
}

/** Läser av kartan: vad syns, och är användaren där? */
function readMap() {
  const room = wide.matches ? PIN_ROOM_WIDE : PIN_ROOM;
  state.shown = new Set(entries.filter((e) => map.isVisible(e.venue)));
  state.pinnable = new Set(entries.filter((e) => map.isVisible(e.venue, room)));
  state.nearUser = Boolean(state.user && map.isVisible(state.user));
}

const sortKey = () => (state.nearUser ? "near" : "best");

function topPicks({ list, all }) {
  const min = state.hour ? 60 : 1;
  // Närmast kan ligga längre bort än gångavstånd när det är ont om sol.
  const pool = sorted((state.nearUser && all ? all : list).filter((e) => e.moment.stay >= min), sortKey());
  // Hellre nålar som syns helt än sådana som hamnar under en knapp, om de räcker.
  const clear = pool.filter((e) => state.pinnable.has(e));
  const count = short.matches ? 2 : 3;
  return pickTop(all && !state.nearUser && clear.length >= count ? clear : pool, { count, spread: state.nearUser ? 0 : map.metersPer(PIN_SPREAD_PX) });
}

// ---------- Panelen ----------

let renderTimer = null;

const listShows = () => state.view === "list" || (state.view === "start" && wide.matches);

/** Visar rätt delar av panelen för vyn. */
function layout() {
  const { view } = state;
  const list = listShows();
  $("app").dataset.view = view;
  $("start-view").hidden = view !== "start";
  $("list-view").hidden = !list;
  $("place-view").hidden = view !== "place";
  $("panel-head").hidden = $("filters").hidden = view === "place";
  $("to-map").hidden = view !== "list" || wide.matches;
  $("hour").hidden = view === "list";
}

function render() {
  clearTimeout(renderTimer);
  renderTimer = null;
  if (!entries.length) return;
  const { view } = state;
  layout();
  map.setHidden(view === "list" && !wide.matches);
  renderMap();
  $("note").hidden = true;
  if (view === "place") return map.setPins([]);
  const chosen = selection();
  const top = topPicks(chosen);
  renderNote(chosen, top);
  map.setPins(view === "start" ? top.map((e) => e.venue.id) : []);
  if (view === "start") renderStart(chosen, top);
  else setText($("panel-title"), state.city && chosen.all ? "Hela Malmö" : chosen.title);
  // På bred skärm står förslagen redan ovanför listan.
  if (listShows()) renderList(chosen, view === "start" ? top : []);
}

const rowPool = () => {
  const rows = new WeakMap();
  const rowFor = (e, options) => {
    if (!rows.has(e)) rows.set(e, createRow(e, openPlace));
    rows.get(e).update(options);
    return rows.get(e).node;
  };
  /** Knappen i raden, om den syns just nu. */
  rowFor.visibleButton = (e) => {
    const button = rows.get(e)?.node.querySelector("button");
    return button?.offsetParent ? button : null;
  };
  return rowFor;
};
const topRow = rowPool();
const listRow = rowPool();

const isDark = () => {
  const light = sunTimes(state.day);
  return state.minutes >= light.to || state.minutes <= light.from;
};

function renderStart(chosen, top) {
  const dark = isDark();
  setText($("panel-title"), dark ? "Solen är nere" : chosen.top);
  arrange($("top-list"), dark ? [] : top.map((e, i) => topRow(e, { number: i + 1 })));
  const more = $("open-list");
  more.hidden = !chosen.list.length || wide.matches;
  setText(more, `Visa alla ${count(chosen.list.length)} ${chosen.more}`);
}

/** Raden under rubriken: när solen är nere, när det är mulet och när inget passar. */
function renderNote({ list }, top) {
  const note = $("note");
  const parts = [];
  const button = (text, onclick) => h("button.button", { type: "button", onclick }, text);
  if (!list.length) {
    const filters = state.filters.size || state.query;
    parts.push(h("p", {}, filters ? "Inget ställe matchar." : "Inga uteserveringar här. Flytta kartan eller zooma ut."));
    if (filters) parts.push(button("Ta bort alla filter", resetFilters));
  } else if (isDark()) {
    const light = sunTimes(state.day);
    const after = state.minutes >= light.to;
    const next = after ? addDays(state.day, 1) : state.day;
    parts.push(h("p", {}, after ? `Den gick ner ${hhmm(light.to)}.` : `Den går upp ${hhmm(light.from)}.`));
    parts.push(button(after ? (isToday() ? "Se i morgon kl 12" : "Se dagen efter kl 12") : "Se kl 12", () => setTime(next, 720)));
  } else {
    const clear = clearAt(state.minutes);
    if (clear !== null && clear <= OVERCAST) parts.push(h("p", {}, "Mulet enligt SMHI. Så här blir det om det spricker upp."));
    if (state.view === "start" && !top.length) {
      const sunny = list.some((e) => e.moment.status === "sun");
      parts.push(h("p", {}, sunny ? "Inget ställe här har sol en timme till." : "Inget ställe här har sol nu."));
      if (sunny) parts.push(button("Visa kortare sol", () => $("hour").click()));
    }
  }
  // Byt bara ut det som ändrats, annars tappar knappen tangentbordsfokus.
  if (note.textContent !== parts.map((p) => p.textContent).join("")) note.replaceChildren(...parts);
  note.hidden = !parts.length;
}

/** Listans grupper. Skapas en gång; bara raderna i dem byts. */
const sections = Object.fromEntries(
  GROUPS.map((key) => {
    const rows = h("ul.group-rows", { id: `group-${key}` });
    const name = h("span.group-name");
    const size = h("span.group-size");
    const head = h("button.group-head", { type: "button", "aria-controls": rows.id, onclick: () => toggleGroup(key) }, name, size, icon("chevron"));
    const more = h("button.link-button", { type: "button", onclick: () => showMore(key) });
    return [key, { node: h("section.group", {}, h("h2", {}, head), rows, more), head, name, size, rows, more }];
  })
);

function groupName(key) {
  if (key === "long") return "Sol i minst två timmar";
  if (key === "short") return "Sol en stund till";
  if (key === "later") return state.sun.altitudeDeg > 0 ? "Skugga nu, sol senare" : "Sol senare";
  return isToday() ? "Ingen mer sol i dag" : "Ingen mer sol den dagen";
}

function renderList(chosen, above) {
  const list = (state.city && chosen.all ? chosen.all : chosen.list).filter((e) => !above.includes(e));
  const groups = Object.fromEntries(GROUPS.map((key) => [key, []]));
  for (const e of sorted(list, sortKey())) groups[groupOf(e)].push(e);
  // Finns det ingen sol att visa ska listan inte se tom ut.
  const lit = groups.long.length + groups.short.length > 0;
  arrange(
    $("groups"),
    GROUPS.filter((key) => groups[key].length).map((key) => {
      const s = sections[key];
      const all = groups[key];
      const open = state.open.has(key) || Boolean(state.query) || !lit;
      const rows = open ? all.slice(0, state.rows[key] ?? ROWS) : [];
      setText(s.name, groupName(key));
      setText(s.size, count(all.length));
      s.head.setAttribute("aria-expanded", String(open));
      arrange(s.rows, rows.map((e) => listRow(e)));
      s.more.hidden = !open || rows.length === all.length;
      setText(s.more, `Visa ${Math.min(MORE_ROWS, all.length - rows.length)} till`);
      return s.node;
    })
  );
  const whole = $("whole-city");
  whole.hidden = !chosen.all || chosen.all.length === chosen.list.length;
  setText(whole, state.city ? `Visa bara ${chosen.more}` : `Visa hela Malmö, ${count(chosen.all?.length ?? 0)} ställen`);
}

function toggleGroup(key) {
  if (sections[key].head.getAttribute("aria-expanded") === "true") state.open.delete(key);
  else state.open.add(key);
  render();
}

function showMore(key) {
  const first = state.rows[key] ?? ROWS;
  state.rows[key] = first + MORE_ROWS;
  render();
  sections[key].rows.children[first]?.querySelector("button").focus({ preventScroll: true });
}

function filtersChanged() {
  state.rows = {};
  setMessage(null);
  render();
}

function resetFilters() {
  state.filters.clear();
  state.query = $("search-input").value = "";
  for (const chip of document.querySelectorAll("[data-filter]")) chip.setAttribute("aria-pressed", "false");
  filtersChanged();
}

function setMessage(text) {
  $("message").hidden = !text;
  setText($("message"), text ?? "");
}

// ---------- Gå mellan vyerna ----------
// Varje steg bort från kartan blir ett steg i webbläsarens historik, så att
// telefonens bakåtknapp stänger panelen i stället för appen.

const depth = () => history.state?.depth ?? 0;

function show(view, place = null) {
  const last = state.place;
  Object.assign(state, { view, place: view === "place" ? place : null });
  setMessage(null);
  map.setFocus(state.place?.venue ?? null);
  if (place) renderPlace();
  if (view === "start") {
    // Vad som syns beror på hur stor panelen är, så den måste byta vy först.
    layout();
    measure();
    readMap();
  }
  render();
  $("panel-body").scrollTop = place ? 0 : (scrolled ?? 0);
  if (place) $("place-view").querySelector("h1").focus({ preventScroll: true });
  // Tillbaka till raden man kom från.
  else if (last) (topRow.visibleButton(last) ?? listRow.visibleButton(last))?.focus({ preventScroll: true });
}

let scrolled = 0; // hur långt ner i listan man var

function openPlace(e) {
  if (state.view === "place") {
    history.replaceState({ view: "place", id: e.venue.id, depth: depth() }, "");
  } else {
    scrolled = $("panel-body").scrollTop;
    history.pushState({ view: "place", id: e.venue.id, depth: depth() + 1 }, "");
  }
  show("place", e);
}

function openList() {
  if (state.view !== "start" || wide.matches) return;
  scrolled = 0;
  history.pushState({ view: "list", depth: depth() + 1 }, "");
  show("list");
}

const back = () => (depth() ? history.back() : show("start"));

function toStart() {
  scrolled = 0;
  if (depth()) history.go(-depth());
  else show("start");
}

function onPopState(ev) {
  const { view = "start", id } = ev.state ?? {};
  const place = entryById(id);
  if (view === "place" && !place) return show("start");
  show(view === "list" && wide.matches ? "start" : view, place);
}

// ---------- Ett ställe ----------

/** Huset som skymmer en sida av stället i en viss sol, eller null. */
function blockerAt({ venue }, side, sun) {
  const hit = city && side && findBlocker(side.x, side.y, sun, city.buildings);
  if (!hit) return null;
  const [x, y] = toMeters(venue.lon, venue.lat);
  return { ...hit, bearingDeg: sun.bearingDeg, own: pointInRings(x, y, hit.building.rings), side };
}

let after = {}; // senaste svaret från blockerAfter()

/** Huset som tar solen från den första sidan som tappar den. Samma svar tills dess, så det sparas. */
function blockerAfter(e) {
  const { day } = state;
  const { until } = e.moment;
  if (after.e !== e || after.day !== day || after.until !== until || after.city !== city) {
    after = { e, day, until, city, house: blockerAt(e, e.venue.sides[e.moment.sides.findIndex((m) => m.until === until)], sunAt(malmoDate(day, until))) };
  }
  return after.house;
}

function renderPlace() {
  const e = state.place;
  const { moment, venue } = e;
  const at = shownDate();
  const sunset = sunTimes(state.day).to;
  const blocker = blockerAt(e, venue.sides[moment.sides.findIndex((m) => m.status === "shade")], state.sun);
  const nextBlocker = moment.status === "sun" && !moment.part && !lastsToSunset(moment, sunset) ? blockerAfter(e) : null;
  const message = verdict(e, {
    blocker,
    nextBlocker,
    sunset,
    today: isToday(),
    tomorrow: moment.status === "night" ? overlap(venue.sides.map((s) => sunIntervals(s.horizon, addDays(state.day, 1))), 1) : [],
  });
  const sky = moment.status === "sun" ? skyText(state.minutes) : null;
  const canVote = moment.status !== "night" && Math.abs(Date.now() - at) < VOTE_WINDOW_MS;

  // Innehållet byts ut: behåll tangentbordsfokus på samma knapp.
  const view = $("place-view");
  const controls = () => [...view.querySelectorAll("h1, a, button")];
  const focused = controls().indexOf(document.activeElement);
  view.replaceChildren(
    ...placePanel({
      entry: e,
      minutes: state.minutes,
      range: state.range,
      sun: state.sun,
      message,
      blocker,
      clouds: sky && `Prognos från SMHI: ${sky.toLowerCase()}, ${100 - clearAt(state.minutes)} % moln.`,
      vote: canVote ? getVote(venue.id, at.toISOString()) : undefined,
      on: {
        close: back,
        share: () => share(e, message),
        favorite: () => {
          e.favorite = toggleFavorite(venue.id);
          renderPlace();
        },
        vote: (answer) => vote(e, blocker, answer),
      },
    })
  );
  if (focused >= 0) controls()[focused]?.focus({ preventScroll: true });

  const house = blocker ?? nextBlocker;
  const toward = house && (house.bearingDeg * Math.PI) / 180;
  map.setPlace({
    sides: venue.sides.map(({ x, y }, i) => ({ x, y, status: moment.sides[i].status })),
    blocker: house && { from: house.side, x: house.side.x + Math.sin(toward) * house.distance, y: house.side.y + Math.cos(toward) * house.distance },
  });
}

function vote(e, blocker, answer) {
  recordVote(
    e.venue.id,
    e.venue.name,
    shownDate().toISOString(),
    {
      status: lookOf(e.moment), // "part": Ja betyder sol, Nej skugga
      altitudeDeg: state.sun.altitudeDeg,
      bearingDeg: state.sun.bearingDeg,
      blockerName: blocker ? (blocker.own ? "det egna huset" : (blocker.building.name ?? blocker.building.street ?? undefined)) : undefined,
      distanceMeters: blocker?.distance,
    },
    answer
  );
  renderPlace();
  renderVoteCount();
}

async function share(e, message) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("s", e.venue.id);
  if (!state.live) {
    url.searchParams.set("d", state.day);
    url.searchParams.set("t", hhmm(state.minutes));
  }
  const title = `${e.venue.name}: ${message.title.toLowerCase()}`;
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

// ---------- Kartan ----------

let onMap = []; // ställena på kartan, det säkraste först: det ritas överst

function renderMap() {
  const list = filtered();
  const { place } = state;
  if (place && !list.includes(place)) list.push(place);
  onMap = sorted(list, "best");
  paintMap();
}

/** Färgerna och skuggorna vid vald tid. Körs för varje steg på reglaget. */
function paintMap() {
  map.setSun(state.sun);
  map.setVenues(
    onMap.map(({ venue, moment, open }) => ({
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

function mapMoved(byUser) {
  // Listan ligger kvar som den var medan man tittar på ett ställe i den.
  if (!byUser && state.view !== "start") return;
  readMap();
  if (byUser) {
    state.city = false;
    state.rows = {};
  }
  render();
}

/** Talar om för kartan hur mycket panelen täcker. */
function measure() {
  const sheet = $("sheet").getBoundingClientRect();
  const dock = $("time-dock").getBoundingClientRect();
  $("app").style.setProperty("--sheet-h", `${Math.round(sheet.height)}px`);
  if (wide.matches) return map.setInsets({ top: 0, right: 0, bottom: innerHeight - dock.top, left: 0 });
  // I listan syns ingen karta. Då får den stå kvar som den var.
  if (state.view === "list") return;
  const filters = state.view === "start" ? $("filters").getBoundingClientRect().bottom : 0;
  // Panelens rundade hörn är 20 px höga, och där syns kartan.
  map.setInsets({ top: filters, right: 0, bottom: sheet.height, left: 0 }, sheet.height - 20);
}

// ---------- Nära mig ----------

function locate({ quiet = false } = {}) {
  const say = quiet ? () => {} : setMessage;
  if (!navigator.geolocation) return say("Webbläsaren kan inte ge en position.");
  say("Hämtar din position …");
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const [x, y] = toMeters(coords.longitude, coords.latitude);
      const [cx, cy] = toMeters(...CENTER);
      if (distance(x, y, cx, cy) > FAR_AWAY_M) return say("Du verkar inte vara i Malmö, så avstånden visas inte.");
      say(null);
      state.user = { x, y, accuracy: coords.accuracy };
      for (const e of entries) e.distance = distance(x, y, e.venue.x, e.venue.y);
      $("locate").classList.add("is-on");
      map.setUser(state.user);
      if (state.view === "place") return renderPlace();
      state.nearUser = true;
      map.fitTo([state.user, ...topPicks(selection()).map((e) => e.venue)]);
      render();
    },
    (err) =>
      say(
        err.code === err.PERMISSION_DENIED
          ? "Appen får inte läsa din position. Tillåt det i webbläsarens inställningar för sidan."
          : "Det gick inte att få fram din position. Prova igen."
      ),
    { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
  );
}

/** Den som redan har gett lov ska slippa trycka. */
async function locateIfAllowed() {
  try {
    const { state: permission } = await navigator.permissions.query({ name: "geolocation" });
    if (permission === "granted") locate({ quiet: true });
  } catch {
    // Äldre webbläsare: knappen finns kvar.
  }
}

// ---------- Start ----------

function renderVoteCount() {
  const n = voteCount();
  setText($("vote-count"), n ? `${n} svar sparade i webbläsaren.` : "Du har inte svarat om något ställe än.");
  $("export-votes").hidden = $("clear-votes").hidden = !n;
}

/** Den delade taggningslistan döljer ställen och fyller i det som OSM saknar. */
function applyTagging(tags) {
  if (!Object.keys(tags).length) return;
  entries = entries.filter(({ venue }) => {
    const t = tags[venue.key];
    if (t?.outdoor === "yes") venue.outdoorSource ??= "lista";
    if (t?.alcohol) venue.alcohol ??= t.alcohol;
    return !(t && (t.exclude === true || t.outdoor === "no"));
  });
  if (state.place && !entries.includes(state.place)) return toStart();
  if (state.place) renderPlace();
  render();
}

/** Ett riktigt datum i vårt århundrade; 2026-02-31 och halvskrivna årtal är det inte. */
const isDay = (text) => /^20\d\d-\d\d-\d\d$/.test(text ?? "") && !Number.isNaN(Date.parse(text)) && addDays(text, 0) === text;

function readLink() {
  const params = new URLSearchParams(location.search);
  const day = isDay(params.get("d")) ? params.get("d") : null;
  const t = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(params.get("t") ?? "");
  // Länken gäller en gång. Annars visar en flik som laddas om i morgon gårdagens tid.
  history.replaceState({ view: "start", depth: 0 }, "", location.pathname);
  return { day, minutes: t ? Number(t[1]) * 60 + Number(t[2]) : null, venue: params.get("s") };
}

function wire() {
  const shift = (n) => isDay(addDays(state.day, n)) && setTime(addDays(state.day, n), state.minutes);
  $("date-prev").addEventListener("click", () => shift(-1));
  $("date-next").addEventListener("click", () => shift(1));
  const date = $("date-input");
  date.addEventListener("change", () => isDay(date.value) && setTime(date.value, state.minutes));
  date.addEventListener("blur", () => (date.value = state.day));
  // Fältet ligger osynligt över datumet. På dator öppnas väljaren annars bara
  // från dess egen lilla ikon.
  date.addEventListener("click", () => {
    try {
      date.showPicker();
    } catch {
      // Äldre webbläsare: datumet går att skriva in.
    }
  });
  $("time-slider").addEventListener("input", (ev) => setTime(state.day, Number(ev.target.value)));
  $("now-button").addEventListener("click", goLive);

  let queryTimer = null;
  $("search-input").addEventListener("focus", openList);
  $("search-input").addEventListener("input", (ev) => {
    state.query = ev.target.value;
    clearTimeout(queryTimer);
    queryTimer = setTimeout(filtersChanged, 120);
  });
  // Tangentbordet täcker halva skärmen. Sök-knappen på det fäller ner det.
  $("search-input").addEventListener("keydown", (ev) => ev.key === "Enter" && ev.target.blur());
  for (const chip of document.querySelectorAll("[data-filter]")) {
    chip.addEventListener("click", () => {
      const f = chip.dataset.filter;
      const on = !state.filters.delete(f);
      if (on) state.filters.add(f);
      chip.setAttribute("aria-pressed", String(on));
      filtersChanged();
    });
  }
  $("hour").addEventListener("click", () => {
    state.hour = !state.hour;
    $("hour").setAttribute("aria-pressed", String(state.hour));
    filtersChanged();
  });
  $("open-list").addEventListener("click", openList);
  $("to-map").addEventListener("click", back);
  $("whole-city").addEventListener("click", () => {
    state.city = !state.city;
    state.rows = {};
    render();
    $("panel-body").scrollTop = 0;
  });
  $("zoom-in").addEventListener("click", () => map.zoomBy(1.6));
  $("zoom-out").addEventListener("click", () => map.zoomBy(1 / 1.6));
  $("locate").addEventListener("click", () => locate());
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && state.view !== "start" && ev.target !== $("search-input")) back();
  });
  addEventListener("popstate", onPopState);

  $("export-votes").addEventListener("click", () => {
    const href = URL.createObjectURL(new Blob([exportVotes()], { type: "application/json" }));
    h("a", { href, download: "uteservering-svar.json" }).click();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
  });
  $("clear-votes").addEventListener("click", () => {
    if (!confirm("Rensa alla svar som är sparade i den här webbläsaren?")) return;
    clearVotes();
    renderVoteCount();
  });

  const sizes = new ResizeObserver(measure);
  for (const id of ["sheet", "time-dock", "filters"]) sizes.observe($(id));
  wide.addEventListener("change", () => {
    if (state.view === "list" && wide.matches) toStart();
    render();
    measure();
  });

  short.addEventListener("change", render);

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
    onSelect(id) {
      const e = entryById(id);
      if (e) openPlace(e);
      else if (state.view === "place") toStart();
    },
    // aria-disabled, inte disabled: annars tappar knappen tangentbordsfokus.
    onZoom({ canZoomIn, canZoomOut }) {
      $("zoom-in").setAttribute("aria-disabled", String(!canZoomIn));
      $("zoom-out").setAttribute("aria-disabled", String(!canZoomOut));
    },
    onMove: mapMoved,
  });

  let venues;
  try {
    venues = await loadVenues();
  } catch (err) {
    console.error(err);
    setText($("panel-title"), "Ställena kunde inte hämtas");
    $("note").hidden = false;
    $("note").replaceChildren(h("p", {}, "Kontrollera nätet."), h("button.button", { type: "button", onclick: () => location.reload() }, "Försök igen"));
    return;
  }
  entries = venues.map((venue) => ({
    venue,
    sides: [],
    sideLeaves: [],
    moment: null,
    open: null,
    distance: null,
    favorite: isFavorite(venue.id),
    leafShade: 0,
    leaves: [],
    leafUntil: null,
    search: searchKey([venue.name, venue.address, venue.street, VENUE_LABELS[venue.type]].filter(Boolean).join(" ")),
  }));

  // Fältet kan vara ifyllt redan: man hann skriva, eller kom tillbaka hit.
  state.query = $("search-input").value;

  const link = readLink();
  const now = malmoTime(new Date());
  if (link.day || link.minutes !== null) setTime(link.day ?? now.day, link.minutes ?? now.minutes);
  else setTime(now.day, now.minutes, { live: true });
  wire();
  measure();
  renderVoteCount();
  document.body.classList.add("is-ready");

  const linked = entryById(link.venue);
  if (linked) openPlace(linked);
  else locateIfAllowed();

  // Resten kommer när det kommer; listan väntar inte på något av det.
  loadCity().then((c) => {
    city = c;
    map.setCity(c);
    if (!c) setMessage("Husen på kartan kunde inte hämtas. Listan och soltiderna fungerar ändå.");
    if (state.place) renderPlace();
  });
  fetchTagging().then(applyTagging);
  fetchCloudForecast(CENTER[1], CENTER[0]).then((f) => {
    forecast = f;
    renderDay();
    if (state.place) renderPlace();
    render();
  });
}

init();
