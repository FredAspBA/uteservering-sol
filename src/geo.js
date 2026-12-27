// Plan geometri i meter. Ingen Turf, inga globaler: samma fil används av
// webbläsaren och av Node-skripten i scripts/, så att det som räknas fram
// vid databygget och det som ritas i appen aldrig kan skilja sig åt.
//
// Hela Malmö projiceras runt EN fast origo. Området är ~15 km brett, och
// felet mot en projektion runt varje punkt är under 0,1 % (några decimeter
// på de avstånd där skuggor spelar roll).

export const ORIGIN_LON = 12.98;
export const ORIGIN_LAT = 55.59;

const M_PER_DEG_LAT = 111320;
const M_PER_DEG_LON = 111320 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

/** lon/lat → [x, y] i meter (x österut, y norrut). */
export function toMeters(lon, lat) {
  return [(lon - ORIGIN_LON) * M_PER_DEG_LON, (lat - ORIGIN_LAT) * M_PER_DEG_LAT];
}

/** [x, y] i meter → [lon, lat]. */
export function toLonLat(x, y) {
  return [ORIGIN_LON + x / M_PER_DEG_LON, ORIGIN_LAT + y / M_PER_DEG_LAT];
}

export const distance = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

/** Närmaste punkt på sträckan a–b. */
export function nearestOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const x = ax + t * dx;
  const y = ay + t * dy;
  return { x, y, t, dist: Math.hypot(px - x, py - y) };
}

/** Korsar sträckan a–b sträckan c–d? */
export function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  if (d1 > 0 === d2 > 0) return false;
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return d3 > 0 !== d4 > 0;
}

/**
 * Jämn/udda-test över ALLA ringar på en gång. Hål (innergårdar) räknas då
 * automatiskt som "utanför", och separata delar av en MultiPolygon fungerar
 * också, eftersom de inte överlappar varandra.
 * @param {number[][]} rings - platta ringar [x0, y0, x1, y1, …]
 */
export function pointInRings(px, py, rings) {
  let inside = false;
  for (const r of rings) {
    const n = r.length;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      const yi = r[i + 1];
      const yj = r[j + 1];
      if (yi > py !== yj > py && px < ((r[j] - r[i]) * (py - yi)) / (yj - yi) + r[i]) inside = !inside;
    }
  }
  return inside;
}

export function ringsBbox(rings) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rings) {
    for (let i = 0; i < r.length; i += 2) {
      if (r[i] < minX) minX = r[i];
      if (r[i] > maxX) maxX = r[i];
      if (r[i + 1] < minY) minY = r[i + 1];
      if (r[i + 1] > maxY) maxY = r[i + 1];
    }
  }
  return [minX, minY, maxX, maxY];
}

/** Spatialt rutnät över objekt med `.bbox` i meter. */
export function buildGrid(list, cell = 100) {
  const cells = new Map();
  const key = (c, r) => c * 100003 + r;
  list.forEach((item, index) => {
    const [x0, y0, x1, y1] = item.bbox;
    for (let c = Math.floor(x0 / cell); c <= Math.floor(x1 / cell); c++) {
      for (let r = Math.floor(y0 / cell); r <= Math.floor(y1 / cell); r++) {
        const k = key(c, r);
        const bucket = cells.get(k);
        if (bucket) bucket.push(index);
        else cells.set(k, [index]);
      }
    }
  });
  // Stämpel per objekt i stället för en Set per fråga: samma objekt ligger
  // ofta i flera rutor, och frågan ställs tusentals gånger.
  const stamp = new Uint32Array(list.length);
  let tick = 0;
  return {
    list,
    /** Alla objekt vars bbox överlappar rektangeln. */
    query(x0, y0, x1, y1) {
      tick++;
      const out = [];
      for (let c = Math.floor(x0 / cell); c <= Math.floor(x1 / cell); c++) {
        for (let r = Math.floor(y0 / cell); r <= Math.floor(y1 / cell); r++) {
          const bucket = cells.get(key(c, r));
          if (!bucket) continue;
          for (const i of bucket) {
            if (stamp[i] === tick) continue;
            stamp[i] = tick;
            const b = list[i].bbox;
            if (b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0) out.push(list[i]);
          }
        }
      }
      return out;
    },
  };
}
