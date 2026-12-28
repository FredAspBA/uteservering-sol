// src/mapView.js — top-down canvas map for the "Karta" hero view (sibling
// to src/isoHero.js, which stays the isometric local shadow scene). See
// docs/superpowers/specs/2026-08-18-map-view-toggle-design.md for the full
// design decisions this module implements.
//
// Factory pattern matches createIsoHero exactly: app.js pushes data in as
// parameters (setData/render/panTo), this module never reads app.js's
// internal state directly (see spec §1's post-critique correction).

import { buildGrid, queryNearby, pointBboxMeters } from "./shadow.js";

// Same Malmö-center flat local-meters projection origin app.js uses for its
// own MALMO_CENTER constant — duplicated rather than imported, same call
// isoHero.js already made for its own local projector (a two-line formula,
// not worth widening a module's public surface for).
const MALMO_CENTER = [55.605, 13.0038];

const NEIGHBOURHOOD_RADIUS_M = 1000; // spec §2 "Standardvy": ~1 km, not full coverage
const MIN_RADIUS_M = 25; // tightest zoom-in: one city block, so neighbouring dots come apart
const MAX_RADIUS_M = 6000; // zoomed out to roughly the whole coverage area
const ZOOM_STEP = 0.85; // one wheel tick
const BUTTON_ZOOM_STEP = ZOOM_STEP ** 3; // four presses from the standard view to fully out, eight to fully in
const CLICK_HIT_RADIUS_PX = 14;
const PADDING_PX = 20;
const DRAG_CLICK_SUPPRESS_PX = 5; // cumulative pointer movement beyond this means "drag", not "click"

function makeProjector(originLon, originLat) {
  const midLatRad = (originLat * Math.PI) / 180;
  const lonScale = 111320 * Math.cos(midLatRad);
  const latScale = 110540;
  return {
    toMeters: (lon, lat) => [(lon - originLon) * lonScale, (lat - originLat) * latScale],
    metersToDeg: (mx, my) => [originLon + mx / lonScale, originLat + my / latScale],
  };
}

/** Adds the bbox that encloses every item to a grid index, for queryVisible(). */
function withBounds(index) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { bbox } of index.list) {
    bounds[0] = Math.min(bounds[0], bbox[0]);
    bounds[1] = Math.min(bounds[1], bbox[1]);
    bounds[2] = Math.max(bounds[2], bbox[2]);
    bounds[3] = Math.max(bounds[3], bbox[3]);
  }
  return { ...index, bounds };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {HTMLElement} controlsEl - empty container this module populates
 *   with its own "Visa mig" button + status text (task 6) and zoom buttons.
 * @param {{ onSelectTerrace: (terraceId: string) => void }} callbacks
 * @returns {{
 *   setData: (data: { buildings: object, entries: Array, focusedTerraceId: string|null }) => void,
 *   render: (frame: { statusColorFor: (status: string) => string }) => void,
 *   panTo: (terraceId: string) => void,
 *   hasScene: () => boolean,
 *   setFocusedTerrace: (terraceId: string|null) => void,
 * }}
 */
export function createMapView(canvas, controlsEl, { onSelectTerrace } = {}) {
  const ctx = canvas.getContext("2d");
  let scene = null; // { buildings, entries, focusedTerraceId, terraceIndex }
  let viewport = { lon: MALMO_CENTER[1], lat: MALMO_CENTER[0], radiusMeters: NEIGHBOURHOOD_RADIUS_M };
  let lastStatusColorFor = (status) => ({ sun: "#d4af37", shade: "#85acc9", night: "#8f8f88", anomaly: "#e2703f" }[status] || "#8f8f88");

  function terraceBbox(terrace) {
    return pointBboxMeters(terrace.point, 1); // 1m pad, same margin prepareBuildings() uses for buildings
  }

  function buildTerraceIndex(entries) {
    const list = entries.map((entry) => ({
      entry,
      bbox: terraceBbox(entry.terrace),
    }));
    return withBounds({ list, grid: buildGrid(list) });
  }

  function setData({ buildings, entries, focusedTerraceId }) {
    // The search field and filters work from the first paint, so this can be
    // called before the building data has arrived.
    if (!buildings) return;
    scene = {
      buildings: withBounds(buildings),
      entries,
      focusedTerraceId,
      terraceIndex: buildTerraceIndex(entries),
    };
  }

  function hasScene() {
    return scene !== null;
  }

  /** Updates which terrace is drawn with the gold focus ring, without
   * rebuilding the terrace spatial index — cheap enough to call on every
   * card click (see docs/superpowers/sdd/2026-08-19-map-view-toggle/task-4-report.md
   * fix-report for why this exists separately from setData()). */
  function setFocusedTerrace(terraceId) {
    if (!scene) return;
    scene.focusedTerraceId = terraceId;
  }

  /** Centres the map on a terrace and keeps the zoom the user has chosen.
   * The ~1 km standard view (spec §2) is the viewport's initial value, so it
   * only applies until someone zooms. */
  function panTo(terraceId) {
    if (!scene) return;
    const entry = scene.entries.find((e) => e.terrace.id === terraceId);
    if (!entry) return;
    const [lon, lat] = entry.terrace.point.geometry.coordinates;
    viewport = { ...viewport, lon, lat };
  }

  function pxPerMeter(radiusMeters) {
    const side = Math.min(canvas.clientWidth, canvas.clientHeight);
    return (side - PADDING_PX * 2) / (radiusMeters * 2);
  }

  /** Everything the canvas shows. The canvas is wider than it is high, so this
   * reaches well past radiusMeters sideways. The margin keeps a dot whose
   * centre is just outside the edge both drawn and clickable. */
  function visibleBboxDeg() {
    const scale = pxPerMeter(viewport.radiusMeters);
    const halfWidth = (canvas.clientWidth / 2 + CLICK_HIT_RADIUS_PX) / scale;
    const halfHeight = (canvas.clientHeight / 2 + CLICK_HIT_RADIUS_PX) / scale;
    const { metersToDeg } = makeProjector(viewport.lon, viewport.lat);
    return [...metersToDeg(-halfWidth, -halfHeight), ...metersToDeg(halfWidth, halfHeight)];
  }

  /** queryNearby() walks every grid cell in the bbox, and zoomed out most of
   * the visible ones lie outside the city, so only look where there is data. */
  function queryVisible(index) {
    const [minX, minY, maxX, maxY] = visibleBboxDeg();
    const [dataMinX, dataMinY, dataMaxX, dataMaxY] = index.bounds;
    return queryNearby(index, [Math.max(minX, dataMinX), Math.max(minY, dataMinY), Math.min(maxX, dataMaxX), Math.min(maxY, dataMaxY)]);
  }

  function drawBuildingOutline(ctx, toScreen, feature) {
    const geom = feature.geometry;
    if (!geom) return;
    const rings = geom.type === "Polygon" ? [geom.coordinates[0]] : geom.type === "MultiPolygon" ? geom.coordinates.map((p) => p[0]) : [];
    for (const ring of rings) {
      ctx.beginPath();
      ring.forEach(([lon, lat], i) => {
        const p = toScreen(lon, lat);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.stroke();
    }
  }

  function drawTerracePoint(ctx, toScreen, entry, statusColorFor, isFocused) {
    const [lon, lat] = entry.terrace.point.geometry.coordinates;
    const p = toScreen(lon, lat);
    const color = statusColorFor(entry.lastResult?.status) || statusColorFor("night");
    if (isFocused) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
      ctx.strokeStyle = "#d4af37";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#141412";
    ctx.stroke();
  }

  function resizeForDpr() {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawPlaceholder(ctx, w, h, text) {
    ctx.fillStyle = "rgba(214, 214, 206, 0.55)";
    ctx.font = "13px 'IBM Plex Mono', ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2, h / 2);
  }

  function render({ statusColorFor }) {
    lastStatusColorFor = statusColorFor;
    // aria-disabled rather than disabled: a disabled button drops keyboard
    // focus the moment the limit is reached.
    zoomInButton.setAttribute("aria-disabled", String(viewport.radiusMeters <= MIN_RADIUS_M));
    zoomOutButton.setAttribute("aria-disabled", String(viewport.radiusMeters >= MAX_RADIUS_M));
    resizeForDpr();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);

    if (!scene) {
      drawPlaceholder(ctx, w, h, "Väljer en uteservering …");
      return;
    }

    const projector = makeProjector(viewport.lon, viewport.lat);
    const scale = pxPerMeter(viewport.radiusMeters);
    const toScreen = (lon, lat) => {
      const [mx, my] = projector.toMeters(lon, lat);
      return { x: w / 2 + mx * scale, y: h / 2 - my * scale };
    };

    ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue("--color-surface-border").trim() || "#3c3c35";
    ctx.lineWidth = 1;
    const nearbyBuildings = queryVisible(scene.buildings);
    for (const b of nearbyBuildings) drawBuildingOutline(ctx, toScreen, b.feature);

    const nearbyTerraces = queryVisible(scene.terraceIndex);
    for (const item of nearbyTerraces) {
      drawTerracePoint(ctx, toScreen, item.entry, statusColorFor, item.entry.terrace.id === scene.focusedTerraceId);
    }

    drawPositionDot(toScreen);

    if (!nearbyBuildings.length && !nearbyTerraces.length) {
      drawPlaceholder(ctx, w, h, "Inga ställen i det här kartutsnittet");
    }
  }

  // Fingers (or the mouse) currently down on the canvas: pointerId -> {x, y}
  // in canvas px. One pointer pans, two pinch-zoom, any further ones are
  // ignored.
  const pointers = new Map();
  // Viewport and pointer positions the ongoing gesture is measured from.
  // Retaken every time a pointer lands or lifts, so the map stays put when a
  // pan becomes a pinch or the other way round.
  let gesture = null; // { viewport, span }
  let gestureDistance = 0; // cumulative pointer movement (px) since the first pointer landed
  // gestureDistance of the most recently completed gesture. Read by the click
  // handler — the synthetic `click` event fires *after* pointerup, when the
  // gesture itself is already over.
  let lastDragDistance = 0;

  function canvasPoint(ev) {
    const rect = canvas.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  /** Midpoint of the active pointers and the distance between them. A single
   * pointer gets a constant spread, which makes a pan the special case of a
   * pinch that never changes the zoom. */
  function pointerSpan() {
    const [a, b = a] = pointers.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  function startGesture() {
    gesture = { viewport, span: pointerSpan() };
  }

  function clampRadius(radiusMeters) {
    return Math.min(MAX_RADIUS_M, Math.max(MIN_RADIUS_M, radiusMeters));
  }

  /** The viewport that keeps whatever `start` showed at `from` under `to`. */
  function anchoredViewport(start, from, to, radiusMeters) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const startScale = pxPerMeter(start.radiusMeters);
    const scale = pxPerMeter(radiusMeters);
    const mx = (from.x - w / 2) / startScale - (to.x - w / 2) / scale;
    const my = (to.y - h / 2) / scale - (from.y - h / 2) / startScale;
    const [lon, lat] = makeProjector(start.lon, start.lat).metersToDeg(mx, my);
    return { lon, lat, radiusMeters };
  }

  // A pinch sends pointermove from both fingers and a full redraw of the
  // whole coverage area is slow, so redraw at most once per frame.
  let renderQueued = false;
  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      render({ statusColorFor: lastStatusColorFor });
    });
  }

  function zoomBy(factor) {
    if (!scene) return;
    viewport = { ...viewport, radiusMeters: clampRadius(viewport.radiusMeters * factor) };
    if (pointers.size) startGesture();
    queueRender();
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (!scene) return;
    // A primary pointer means no other finger is down, so anything still
    // listed is a leftover whose pointerup never arrived. Without this it
    // would turn every later pan into a pinch.
    if (ev.isPrimary) pointers.clear();
    if (pointers.size === 2) return;
    if (pointers.size === 0) gestureDistance = 0;
    pointers.set(ev.pointerId, canvasPoint(ev));
    if (pointers.size === 2) gestureDistance = Infinity; // a pinch never counts as a click
    startGesture();
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Capture is best-effort — if it fails the drag still tracks fine as
      // long as the pointer stays over the canvas, it just won't keep
      // receiving pointermove once the cursor leaves canvas bounds.
    }
  });

  canvas.addEventListener("pointermove", (ev) => {
    const previous = pointers.get(ev.pointerId);
    if (!previous || canvas.hidden) return;
    const point = canvasPoint(ev);
    gestureDistance += Math.hypot(point.x - previous.x, point.y - previous.y);
    pointers.set(ev.pointerId, point);
    const span = pointerSpan();
    const radiusMeters = clampRadius((gesture.viewport.radiusMeters * gesture.span.spread) / span.spread);
    viewport = anchoredViewport(gesture.viewport, gesture.span, span, radiusMeters);
    queueRender();
  });

  function endPointer(ev) {
    if (!pointers.delete(ev.pointerId)) return;
    if (pointers.size) startGesture();
    else lastDragDistance = gestureDistance;
    try {
      canvas.releasePointerCapture(ev.pointerId);
    } catch {
      // Best-effort: the browser may already have released capture itself.
    }
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);

  canvas.addEventListener(
    "wheel",
    (ev) => {
      if (!scene) return;
      ev.preventDefault();
      zoomBy(ev.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    },
    { passive: false }
  );

  const locateButton = document.createElement("button");
  locateButton.type = "button";
  locateButton.id = "map-locate-button";
  locateButton.textContent = "Visa mig";
  const locateStatus = document.createElement("span");
  locateStatus.id = "map-locate-status";
  controlsEl.appendChild(locateButton);
  controlsEl.appendChild(locateStatus);

  function createZoomButton(id, label, iconPath, factor) {
    const button = document.createElement("button");
    button.type = "button";
    button.id = id;
    button.setAttribute("aria-label", label);
    button.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${iconPath}" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>`;
    button.addEventListener("click", () => zoomBy(factor));
    return button;
  }
  const zoomInButton = createZoomButton("map-zoom-in-button", "Zooma in", "M3 8 H13 M8 3 V13", BUTTON_ZOOM_STEP);
  const zoomOutButton = createZoomButton("map-zoom-out-button", "Zooma ut", "M3 8 H13", 1 / BUTTON_ZOOM_STEP);
  const zoomGroup = document.createElement("div");
  zoomGroup.className = "map-zoom";
  zoomGroup.append(zoomInButton, zoomOutButton);
  controlsEl.appendChild(zoomGroup);

  let userPosition = null; // { lon, lat } | null — never persisted, spec §4

  function drawPositionDot(toScreen) {
    if (!userPosition) return;
    const p = toScreen(userPosition.lon, userPosition.lat);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = getComputedStyle(canvas).getPropertyValue("--color-position").trim() || "#9a86c9";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#141412";
    ctx.stroke();
  }

  locateButton.addEventListener("click", () => {
    if (!navigator.geolocation) {
      locateStatus.textContent = "Din webbläsare stödjer inte platsdelning.";
      return;
    }
    locateButton.disabled = true;
    locateStatus.textContent = "Hämtar din plats…";
    navigator.geolocation.getCurrentPosition(
      (position) => {
        userPosition = { lon: position.coords.longitude, lat: position.coords.latitude };
        locateStatus.textContent = "";
        locateButton.disabled = false;
        render({ statusColorFor: lastStatusColorFor });
      },
      (err) => {
        locateStatus.textContent = err.code === err.PERMISSION_DENIED ? "Platsdelning nekades — kan inte visa din position." : "Kunde inte hämta din plats just nu.";
        locateButton.disabled = false;
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  });

  canvas.addEventListener("click", (ev) => {
    if (!scene || pointers.size) return;
    // A completed drag's release fires a synthetic `click` after pointerup
    // has already emptied pointers, so that check alone never catches it —
    // lastDragDistance (set by endPointer, read here) is what actually
    // distinguishes "this click ended a drag" from "this was a plain click".
    if (lastDragDistance > DRAG_CLICK_SUPPRESS_PX) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = ev.clientX - rect.left;
    const clickY = ev.clientY - rect.top;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const scale = pxPerMeter(viewport.radiusMeters);
    const projector = makeProjector(viewport.lon, viewport.lat);
    const toScreen = (lon, lat) => {
      const [mx, my] = projector.toMeters(lon, lat);
      return { x: w / 2 + mx * scale, y: h / 2 - my * scale };
    };
    const nearby = queryVisible(scene.terraceIndex);
    let closest = null;
    let closestDistPx = CLICK_HIT_RADIUS_PX;
    for (const item of nearby) {
      const [lon, lat] = item.entry.terrace.point.geometry.coordinates;
      const p = toScreen(lon, lat);
      const distPx = Math.hypot(p.x - clickX, p.y - clickY);
      if (distPx < closestDistPx) {
        closestDistPx = distPx;
        closest = item.entry;
      }
    }
    if (closest && onSelectTerrace) onSelectTerrace(closest.terrace.id);
  });

  return { setData, render, panTo, hasScene, setFocusedTerrace };
}
