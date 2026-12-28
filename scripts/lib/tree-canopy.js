// Trädkrontäckningen är ytor: all grönska över två meter, sedd uppifrån, ofta
// många träd i en och samma fläck. Här görs ytorna om till runda kronor, i
// samma form som stadens trädinventering, så att tree-shade.js kan räkna på
// båda. Kronor som inventeringen redan har tas bort först.

const CELL_M = 0.5;
const KNOWN_MARGIN_M = 1.5; // laserns kant och inventeringens bredd stämmer inte exakt
const MIN_RADIUS_M = 1.5; // smalare än så är häckar och rester
const MAX_RADIUS_M = 5; // sammanvuxna träd delas upp i kronor på högst 10 m

// ---------- SWEREF 99 13 30 (EPSG:3008) → lon/lat ----------
// Lantmäteriets formler (Gauss–Krügers projektion) på ellipsoiden GRS 80.

const F = 1 / 298.257222101;
const E2 = F * (2 - F);
const N = F / (2 - F);
const RADIUS = (6378137 / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const MERIDIAN = 13.5;
const FALSE_EASTING = 150000;
const DELTA = [
  N / 2 - (2 * N ** 2) / 3 + (37 * N ** 3) / 96 - N ** 4 / 360,
  N ** 2 / 48 + N ** 3 / 15 - (437 * N ** 4) / 1440,
  (17 * N ** 3) / 480 - (37 * N ** 4) / 840,
  (4397 * N ** 4) / 161280,
];
const A = E2 + E2 ** 2 + E2 ** 3 + E2 ** 4;
const B = -(7 * E2 ** 2 + 17 * E2 ** 3 + 30 * E2 ** 4) / 6;
const C = (224 * E2 ** 3 + 889 * E2 ** 4) / 120;
const D = -(4279 * E2 ** 4) / 1260;

/** @returns {[number, number]} lon, lat */
export function fromSweref1330(easting, northing) {
  const xi = northing / RADIUS;
  const eta = (easting - FALSE_EASTING) / RADIUS;
  let x = xi;
  let y = eta;
  DELTA.forEach((d, i) => {
    const k = 2 * (i + 1);
    x -= d * Math.sin(k * xi) * Math.cosh(k * eta);
    y -= d * Math.cos(k * xi) * Math.sinh(k * eta);
  });
  const phi = Math.asin(Math.sin(x) / Math.cosh(y));
  const s2 = Math.sin(phi) ** 2;
  const lat = phi + Math.sin(phi) * Math.cos(phi) * (A + B * s2 + C * s2 ** 2 + D * s2 ** 3);
  const lon = Math.atan(Math.sinh(y) / Math.cos(x));
  return [MERIDIAN + (lon * 180) / Math.PI, (lat * 180) / Math.PI];
}

// ---------- Ytor → kronor ----------

/** Fyller ringarna (jämn/udda, så hål blir hål) i ett rutnät. */
function rasterize(rings, x0, y0, w, h) {
  const mask = new Uint8Array(w * h);
  for (let row = 0; row < h; row++) {
    const y = y0 + (row + 0.5) * CELL_M;
    const cuts = [];
    for (const r of rings) {
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        if (r[i + 1] > y !== r[j + 1] > y) cuts.push(r[i] + ((y - r[i + 1]) / (r[j + 1] - r[i + 1])) * (r[j] - r[i]));
      }
    }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const from = Math.max(0, Math.ceil((cuts[k] - x0) / CELL_M - 0.5));
      const to = Math.min(w - 1, Math.floor((cuts[k + 1] - x0) / CELL_M - 0.5));
      if (to >= from) mask.fill(1, row * w + from, row * w + to + 1);
    }
  }
  return mask;
}

/** Avståndet i kvadrat, i rutor, till närmaste tomma ruta (Felzenszwalb & Huttenlocher). */
function distanceSquared(mask, w, h) {
  const FAR = 1e9;
  const d = Float64Array.from(mask, (m) => (m ? FAR : 0));
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const pass = (offset, stride, len) => {
    for (let q = 0; q < len; q++) f[q] = d[offset + q * stride];
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s;
      while ((s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]))) <= z[k]) k--;
      v[++k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      d[offset + q * stride] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) pass(x, w, h);
  for (let y = 0; y < h; y++) pass(y * w, 1, w);
  return d;
}

/**
 * Runda kronor som tillsammans täcker ytan: den bredaste först, sedan den
 * bredaste som har sin mitt utanför de tidigare, och så vidare.
 *
 * @param {number[][]} rings - platta ringar [x0, y0, x1, y1, …] i meter
 * @param {Array<{x: number, y: number, crown: number}>} known - redan inventerade träd i närheten
 * @returns {Array<{x: number, y: number, crown: number}>}
 */
export function crownsFromArea(rings, known = []) {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < rings[0].length; i += 2) {
    minX = Math.min(minX, rings[0][i]);
    maxX = Math.max(maxX, rings[0][i]);
    minY = Math.min(minY, rings[0][i + 1]);
    maxY = Math.max(maxY, rings[0][i + 1]);
  }
  if (Math.min(maxX - minX, maxY - minY) < 2 * MIN_RADIUS_M) return [];
  // En tom ruta runt om, så att ytans kant alltid finns i rutnätet.
  const x0 = minX - CELL_M;
  const y0 = minY - CELL_M;
  const w = Math.ceil((maxX - minX) / CELL_M) + 2;
  const h = Math.ceil((maxY - minY) / CELL_M) + 2;
  const mask = rasterize(rings, x0, y0, w, h);
  const each = (cx, cy, r, fn) => {
    const [c0, c1] = [Math.max(0, Math.floor((cx - r - x0) / CELL_M)), Math.min(w - 1, Math.ceil((cx + r - x0) / CELL_M))];
    const [r0, r1] = [Math.max(0, Math.floor((cy - r - y0) / CELL_M)), Math.min(h - 1, Math.ceil((cy + r - y0) / CELL_M))];
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        if (Math.hypot(x0 + (col + 0.5) * CELL_M - cx, y0 + (row + 0.5) * CELL_M - cy) < r) fn(row * w + col);
      }
    }
  };
  for (const t of known) each(t.x, t.y, t.crown / 2 + KNOWN_MARGIN_M, (i) => (mask[i] = 0));

  const d2 = distanceSquared(mask, w, h);
  // Avståndet mäts mellan rutornas mitt; kanten ligger en halv ruta närmare.
  const radius = (i) => Math.min(MAX_RADIUS_M, (Math.sqrt(d2[i]) - 0.5) * CELL_M);
  const cells = [];
  for (let i = 0; i < d2.length; i++) if (mask[i] && radius(i) >= MIN_RADIUS_M) cells.push(i);
  cells.sort((a, b) => d2[b] - d2[a] || a - b);
  const out = [];
  for (const i of cells) {
    if (!mask[i]) continue;
    const [x, y, r] = [x0 + ((i % w) + 0.5) * CELL_M, y0 + (Math.floor(i / w) + 0.5) * CELL_M, radius(i)];
    out.push({ x, y, crown: 2 * r });
    each(x, y, r, (j) => (mask[j] = 0));
  }
  return out;
}
