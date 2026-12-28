// Var sitter gästerna?
//
// Nio av tio ställen ligger i OSM som en punkt INNE i sitt hus. Räknar man
// solen därifrån måste man låtsas att huset inte finns, och då får en
// uteservering på norrsidan sol mitt på dagen. Här flyttas punkten i
// stället ut framför den fasad där uteserveringen troligast ligger, så att
// det egna huset kan skugga som vilket hus som helst.
//
// Ordning:
//   1. "yta"    – uteserveringen är inritad i OSM. Exakt.
//   2. "ute"    – punkten ligger redan utomhus. Används som den är.
//   3. "fasad"  – framför den närmaste fasaden som vetter mot en gata eller
//                 ett torg; helst gatan i ställets adress.
//   4. "osaker" – punkten ligger djupt inne i ett stort hus (köpcentrum),
//                 eller hittar ingen fasad alls.
//
// Ligger flera fasader mot gator ungefär lika nära går det inte att veta på
// vilken sida serveringen finns. Då följer de andra sidorna med i `sides`, så
// att appen kan svara per sida i stället för att gissa.
//
// Träffsäkerheten mäts av scripts/validate-seat-position.js.

import { nearestOnSegment, pointInRings, segmentsCross } from "../../src/geo.js";

export const SEAT_OFFSET_M = 3; // från fasaden till mitten av serveringen
const STREET_VISIBLE_M = 30; // så långt bort får gatan ligga från fasaden
const SAMPLE_STEP_M = 2;
const SEATING_MATCH_M = 15; // från ytans kant till stället
const SEATING_MATCH_SAME_NAME_M = 60;
const DEEP_INSIDE_M = 25; // längre in än så: osäkert
const NEAR_WALL_M = 1.5;

// Straff i "meter" när en fasad vetter åt fel håll. En fasad mot en
// innergård ska bara väljas om inget annat finns.
export const PENALTY_NO_STREET = 40;
export const PENALTY_WRONG_STREET = 12;

// Så mycket längre bort än den närmaste gatufasaden får en annan sida ligga.
// Med 12 m är adressgatan med i 98 % av fallen, mot 84 % med bara den närmaste
// (validate-seat-position.js). Mer ger nästan inga fler träffar.
const SIDE_SLACK_M = 12;
// Två fasader åt nästan samma håll är samma sida, om det inte är två gator.
const SIDE_TURN_DEG = 50;
const SIDE_TURN_OTHER_STREET_DEG = 30;
const MAX_SIDES = 4;

const normalizeStreet = (s) => (s || "").toLowerCase().replace(/\s+/g, " ").trim();

/** Ytans tyngdpunkt (största ringen). */
export function ringCentroid(r) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  // Räkna relativt första punkten: koordinaterna är stora och ytan liten.
  const ox = r[0];
  const oy = r[1];
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const x0 = r[j] - ox;
    const y0 = r[j + 1] - oy;
    const x1 = r[i] - ox;
    const y1 = r[i + 1] - oy;
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  if (Math.abs(a) < 1e-6) return [ox, oy];
  return [ox + cx / (3 * a), oy + cy / (3 * a)];
}

const inAny = (x, y, buildings) => buildings.some((b) => pointInRings(x, y, b.rings));

function sightBlocked(ax, ay, bx, by, buildings) {
  for (const b of buildings) {
    for (const r of b.rings) {
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        if (segmentsCross(ax, ay, bx, by, r[j], r[j + 1], r[i], r[i + 1])) return true;
      }
    }
  }
  return false;
}

/** Närmaste gata eller torg som syns från (x, y), framför fasaden. */
function visibleStreet(x, y, nx, ny, streets, buildings) {
  let best = null;
  for (const s of streets) {
    const c = s.coords;
    for (let i = 2; i < c.length; i += 2) {
      const p = nearestOnSegment(x, y, c[i - 2], c[i - 1], c[i], c[i + 1]);
      if (p.dist > STREET_VISIBLE_M || (best && p.dist >= best.dist)) continue;
      // Gatan ska ligga framför fasaden, inte bakom eller längs med den.
      if (p.dist > 1 && (p.x - x) * nx + (p.y - y) * ny < 0.3 * p.dist) continue;
      if (sightBlocked(x, y, p.x, p.y, buildings)) continue;
      best = { dist: p.dist, name: s.name };
    }
  }
  return best;
}

/**
 * Alla tänkbara platser framför husen som punkten ligger i, billigast först.
 * @param {object} o
 * @param {number} [o.slack] - ta även med fasader som ligger så här många
 *   meter längre bort än den bästa. 0 räcker för att hitta den bästa.
 * @returns {Array<{x, y, facingDeg, street: string|null, facade: number, score: number}>}
 */
export function facadeCandidates(px, py, home, { buildings, streets, addrStreet, slack = 0 }) {
  const wanted = normalizeStreet(addrStreet);
  // Hela huset kan vara stort; bara fasader i närheten är intressanta.
  const nearest = Math.min(
    ...home.flatMap((b) =>
      b.rings.flatMap((r) => {
        const d = [];
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
          d.push(nearestOnSegment(px, py, r[j], r[j + 1], r[i], r[i + 1]).dist);
        return d;
      })
    )
  );
  const reach = nearest + PENALTY_NO_STREET + 5;
  const nearBuildings = buildings.query(px - reach - 35, py - reach - 35, px + reach + 35, py + reach + 35);
  const nearStreets = streets.query(px - reach - 35, py - reach - 35, px + reach + 35, py + reach + 35);

  const raw = [];
  for (const b of home) {
    for (const r of b.rings) {
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const ex = r[i] - r[j];
        const ey = r[i + 1] - r[j + 1];
        const len = Math.hypot(ex, ey);
        if (len < 1) continue;
        const steps = Math.max(1, Math.round(len / SAMPLE_STEP_M));
        for (let s = 0; s < steps; s++) {
          const t = (s + 0.5) / steps;
          const fx = r[j] + ex * t;
          const fy = r[j + 1] + ey * t;
          const facade = Math.hypot(fx - px, fy - py);
          if (facade > reach) continue;
          // Prova båda normalerna; den som hamnar utomhus är den rätta.
          for (const sign of [1, -1]) {
            const nx = (sign * ey) / len;
            const ny = (-sign * ex) / len;
            if (pointInRings(fx + nx * 0.3, fy + ny * 0.3, b.rings)) continue;
            const x = fx + nx * SEAT_OFFSET_M;
            const y = fy + ny * SEAT_OFFSET_M;
            raw.push({ x, y, nx, ny, facade });
          }
        }
      }
    }
  }
  raw.sort((a, b) => a.facade - b.facade);

  const out = [];
  let best = Infinity;
  for (const c of raw) {
    if (c.facade >= best + slack) break; // kan inte bli billigare än så här
    if (inAny(c.x, c.y, nearBuildings)) continue;
    const street = visibleStreet(c.x, c.y, c.nx, c.ny, nearStreets, nearBuildings);
    let score = c.facade;
    if (!street) score += PENALTY_NO_STREET;
    else if (wanted && normalizeStreet(street.name) !== wanted) score += PENALTY_WRONG_STREET;
    if (score < best) best = score;
    out.push({
      x: c.x,
      y: c.y,
      facingDeg: (Math.atan2(c.nx, c.ny) * 180) / Math.PI,
      street: street?.name ?? null,
      seesStreet: Boolean(street),
      facade: c.facade,
      score,
    });
  }
  return out.sort((a, b) => a.score - b.score);
}

const turnBetween = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** Går det att skilja sidorna åt på plats? */
function sameSide(a, b) {
  const otherStreet = a.street && b.street && normalizeStreet(a.street) !== normalizeStreet(b.street);
  return turnBetween(a.facingDeg, b.facingDeg) < (otherStreet ? SIDE_TURN_OTHER_STREET_DEG : SIDE_TURN_DEG);
}

/**
 * De andra sidorna mot en gata som serveringen lika gärna kan ligga på,
 * närmast först. Den bästa gissningen är inte med.
 */
export function otherSides(candidates, best) {
  const facing = candidates.filter((c) => c.seesStreet && c.facade <= DEEP_INSIDE_M).sort((a, b) => a.facade - b.facade);
  const sides = [best];
  for (const c of facing) {
    if (sides.length >= MAX_SIDES || c.facade > facing[0].facade + SIDE_SLACK_M) break;
    if (!sides.some((s) => sameSide(s, c))) sides.push(c);
  }
  return sides.slice(1);
}

/**
 * @param {object} venue - {id, name, x, y, addrStreet, approximate}
 * @param {object} city - {buildings: grid, streets: grid, seatings: [{id, name, rings, x, y}]}
 * @returns {{x, y, facingDeg: number|null, street: string|null, source: "yta"|"ute"|"fasad"|"osaker",
 *   sides?: Array<{x, y, facingDeg, street}>}} sides: bara vid "fasad", se otherSides()
 */
export function seatPosition(venue, city) {
  const { x: px, y: py } = venue;

  const own = city.seatings.find((s) => s.id === venue.id || s.venueId === venue.id);
  if (own) return { x: own.x, y: own.y, rings: own.rings, facingDeg: null, street: null, source: "yta" };

  // Ett öppet skärmtak är inget hus man sitter "inne i".
  const home = city.buildings
    .query(px, py, px, py)
    .filter((b) => b.type !== "roof" && pointInRings(px, py, b.rings));
  if (!home.length) {
    return { ...pushFromWall(px, py, city.buildings), street: null, source: venue.approximate ? "osaker" : "ute" };
  }

  const candidates = facadeCandidates(px, py, home, { ...city, addrStreet: venue.addrStreet, slack: SIDE_SLACK_M });
  const best = candidates[0];
  if (!best) return { x: px, y: py, facingDeg: null, street: null, source: "osaker" };
  const sure = best.facade <= DEEP_INSIDE_M && best.seesStreet && !venue.approximate;
  const seat = ({ x, y, facingDeg, street }) => ({ x, y, facingDeg, street });
  if (!sure) return { ...seat(best), source: "osaker" };
  return { ...seat(best), source: "fasad", sides: otherSides(candidates, best).map(seat) };
}

/** En punkt ute men tätt intill en vägg skjuts ut till sittavstånd. */
function pushFromWall(px, py, buildings) {
  let near = null;
  for (const b of buildings.query(px - NEAR_WALL_M, py - NEAR_WALL_M, px + NEAR_WALL_M, py + NEAR_WALL_M)) {
    for (const r of b.rings) {
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const p = nearestOnSegment(px, py, r[j], r[j + 1], r[i], r[i + 1]);
        if (p.dist < NEAR_WALL_M && p.dist > 0.01 && (!near || p.dist < near.dist)) near = p;
      }
    }
  }
  if (!near) return { x: px, y: py, facingDeg: null };
  const nx = (px - near.x) / near.dist;
  const ny = (py - near.y) / near.dist;
  const x = near.x + nx * SEAT_OFFSET_M;
  const y = near.y + ny * SEAT_OFFSET_M;
  const facingDeg = (Math.atan2(nx, ny) * 180) / Math.PI;
  // I en smal gränd kan tre meter ut betyda in i huset mittemot.
  return inAny(x, y, buildings.query(x, y, x, y)) ? { x: px, y: py, facingDeg } : { x, y, facingDeg };
}

/** Avstånd från en punkt till en yta (0 inuti). */
export function distanceToRings(px, py, rings) {
  if (pointInRings(px, py, rings)) return 0;
  let min = Infinity;
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      min = Math.min(min, nearestOnSegment(px, py, r[j], r[j + 1], r[i], r[i + 1]).dist);
    }
  }
  return min;
}

/**
 * Kopplar varje inritad yta till stället den hör till: samma namn inom
 * 60 m, annars det närmaste stället inom 15 m från ytans kant.
 */
export function assignSeatings(seatings, venues) {
  const taken = new Set();
  const pairs = [];
  for (const s of seatings) {
    for (const v of venues) {
      if (v.approximate || v.isSeating || Math.hypot(v.x - s.x, v.y - s.y) > 200) continue;
      const same = Boolean(s.name) && s.name === v.name;
      const d = distanceToRings(v.x, v.y, s.rings);
      if (d <= (same ? SEATING_MATCH_SAME_NAME_M : SEATING_MATCH_M) && (same || !s.name)) pairs.push({ s, v, d, same });
    }
  }
  pairs.sort((a, b) => b.same - a.same || a.d - b.d);
  for (const { s, v } of pairs) {
    if (s.venueId || taken.has(v.id)) continue;
    s.venueId = v.id;
    taken.add(v.id);
  }
}
