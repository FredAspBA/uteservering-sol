// Det som kartan (mapView.js) och husvyn (isoHero.js) har gemensamt:
// skuggornas form, färgerna och en canvas som följer sin storlek på skärmen.

import { SEATED_HEIGHT_M } from "./horizon.js";

const RAD = Math.PI / 180;

// Bara höga hus kastar skuggor längre än så här innan solen är så låg att
// nästan allt ändå ligger i skugga.
export const MAX_SHADOW_M = 1500;

/**
 * Riktning och längd: hur många meter en skugga förskjuts per meter hus.
 * @returns {[number, number] | null} null när solen är nere
 */
export function shadowSlope(sun) {
  if (!sun || sun.altitudeDeg <= 0) return null;
  const perMeter = 1 / Math.tan(sun.altitudeDeg * RAD);
  const toward = sun.bearingDeg * RAD;
  return [-Math.sin(toward) * perMeter, -Math.cos(toward) * perMeter];
}

/**
 * Husets skugga som förskjutning i meter. Mäts i bordshöjd, precis som
 * horisontprofilerna i horizon.js: en prick som är gul ska inte ligga i en
 * ritad skugga bara för att marken under bordet gör det.
 */
export function shadowOffset(height, slope) {
  const h = Math.max(0, height - SEATED_HEIGHT_M);
  const length = h * Math.hypot(slope[0], slope[1]);
  const k = length > MAX_SHADOW_M ? (h * MAX_SHADOW_M) / length : h;
  return [slope[0] * k, slope[1] * k];
}

function signedArea(r) {
  let sum = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) sum += r[j] * r[i + 1] - r[i] * r[j + 1];
  return sum;
}

function ringContains(r, x, y) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
}

function reversed(r) {
  const out = new Float32Array(r.length);
  for (let i = 0; i < r.length; i += 2) {
    out[i] = r[r.length - 2 - i];
    out[i + 1] = r[r.length - 1 - i];
  }
  return out;
}

const oriented = new WeakMap();

/**
 * Husets ringar med känd riktning: ytterväggar moturs, innergårdar medurs.
 * Då ligger huset alltid till vänster om varje vägg, och en enda
 * nonzero-fyllning ger rätt union även när skuggor överlappar.
 */
export function solidRings(building) {
  let rings = oriented.get(building);
  if (!rings) {
    rings = building.rings.map((r, i) => {
      const isHole = building.rings.filter((o, k) => k !== i && ringContains(o, r[0], r[1])).length % 2 === 1;
      return signedArea(r) > 0 === isHole ? reversed(r) : r;
    });
    oriented.set(building, rings);
  }
  return rings;
}

/** Lägger ringarna som de är till den pågående linjen i `ctx`. */
export function traceRings(ctx, rings) {
  for (const r of rings) {
    ctx.moveTo(r[0], r[1]);
    for (let i = 2; i < r.length; i += 2) ctx.lineTo(r[i], r[i + 1]);
    ctx.closePath();
  }
}

/**
 * Lägger husets skugga till den pågående linjen i `ctx` (i meter; canvasens
 * transform avgör hur marken ligger). Fyll sedan ALLA hus på en gång med
 * nonzero: varje bildpunkt målas då högst en gång, hur många skuggor som än
 * ligger på varandra.
 *
 * Formen är huset draget längs (dx, dy): väggar som vetter bort från solen
 * flyttas ut till skuggans ände, övriga står kvar, och där de möts binds de
 * ihop. Det ger exakt samma yta som en fyrhörning per vägg plus det flyttade
 * taket, med en bråkdel av punkterna. Solen når alltså ner på en innergård
 * när den gör det på riktigt.
 */
export function traceShadow(ctx, rings, dx, dy) {
  for (const r of rings) {
    const n = r.length;
    let px = r[n - 2];
    let py = r[n - 1];
    let first = true;
    const away = (ax, ay, bx, by) => (by - ay) * dx - (bx - ax) * dy > 0;
    let prevAway = away(r[n - 4], r[n - 3], px, py);
    for (let i = 0; i < n; i += 2) {
      const x = r[i];
      const y = r[i + 1];
      const nowAway = away(px, py, x, y);
      const sx = nowAway ? px + dx : px;
      const sy = nowAway ? py + dy : py;
      if (nowAway !== prevAway) {
        const ex = prevAway ? px + dx : px;
        const ey = prevAway ? py + dy : py;
        if (first) ctx.moveTo(ex, ey);
        else ctx.lineTo(ex, ey);
        first = false;
      }
      if (first) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
      first = false;
      px = x;
      py = y;
      prevAway = nowAway;
    }
    ctx.closePath();
  }
}

const COLORS = {
  bg: ["--color-bg", "#141412"],
  surface: ["--color-surface", "#1d1d1a"],
  border: ["--color-surface-border", "#3c3c35"],
  ink: ["--color-ink", "#f4f3ec"],
  muted: ["--color-ink-muted", "#a8a79c"],
  sun: ["--color-sun", "#d4af37"],
  sunStrong: ["--color-sun-strong", "#e8c766"],
  shade: ["--color-shade", "#85acc9"],
  night: ["--color-night", "#8f8f88"],
  position: ["--color-position", "#9a86c9"],
  // Kartans egna gråtoner. Kan skrivas över i style.css.
  land: ["--map-land", "#302f2a"],
  sea: ["--map-sea", "#171b1e"],
  park: ["--map-park", "#2b3027"],
  beach: ["--map-beach", "#35322a"],
  square: ["--map-square", "#393831"],
  street: ["--map-street", "#3e3d36"],
  streetMajor: ["--map-street-major", "#4b4a42"],
  building: ["--map-building", "#48473f"],
  buildingLine: ["--map-building-line", "#747367"],
  shadow: ["--map-shadow", "#0f1113"],
  sans: ["--font-body", '"IBM Plex Sans", system-ui, sans-serif'],
  mono: ["--font-mono", '"IBM Plex Mono", ui-monospace, monospace'],
};

let theme = null;
/** Färger och typsnitt ur style.css, lästa en gång. */
export function readTheme() {
  if (!theme) {
    const css = getComputedStyle(document.documentElement);
    theme = Object.fromEntries(Object.entries(COLORS).map(([k, [name, fallback]]) => [k, css.getPropertyValue(name).trim() || fallback]));
  }
  return theme;
}

// Fler bildpunkter än så syns inte på en telefon, men kostar.
const MAX_DPR = 2;

/**
 * En canvas som ritas om högst en gång per bildruta, följer sin storlek och
 * vilar när den är dold.
 * @param {(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, now: number) => void} draw
 */
export function createSurface(canvas, draw) {
  const ctx = canvas.getContext("2d");
  let queued = false;
  const surface = { w: 0, h: 0, request };

  function request() {
    if (queued) return;
    queued = true;
    requestAnimationFrame((now) => {
      queued = false;
      const { w, h } = surface;
      if (!w || !h) return;
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (canvas.width !== pw) canvas.width = pw;
      if (canvas.height !== ph) canvas.height = ph;
      draw(ctx, w, h, dpr, now);
    });
  }

  new ResizeObserver(([entry]) => {
    surface.w = entry.contentRect.width;
    surface.h = entry.contentRect.height;
    request();
  }).observe(canvas);
  return surface;
}

export const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
