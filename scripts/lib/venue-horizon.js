import { MAX_DISTANCE_M, horizonFromPoint, medianHorizon, samplePoints } from "../../src/horizon.js";
import { pointInRings, ringsBbox } from "../../src/geo.js";

const MAX_AREA_POINTS = 25;

/** Ett jämnt rutnät av punkter på en inritad yta, utom de som hamnar i hus. */
export function areaPoints(rings, buildings) {
  const [x0, y0, x1, y1] = ringsBbox(rings);
  for (let step = Math.max(1, Math.sqrt(((x1 - x0) * (y1 - y0)) / MAX_AREA_POINTS)); step > 0.3; step /= 1.5) {
    const points = [];
    for (let x = x0 + step / 2; x < x1; x += step) {
      for (let y = y0 + step / 2; y < y1; y += step) {
        if (pointInRings(x, y, rings) && !buildings.some((b) => pointInRings(x, y, b.rings))) points.push([x, y]);
      }
    }
    if (points.length >= 5) return points;
  }
  return [];
}

/**
 * Var gästerna kan sitta: punkter på den inritade ytan, eller längs fasaden.
 * @param {{x: number, y: number, facingDeg: number|null, rings?: number[][]}} seat
 * @param {ReturnType<import("../../src/geo.js").buildGrid>} grid - byggnaderna
 * @returns {number[][]}
 */
export function seatPoints({ x, y, facingDeg, rings }, grid) {
  const box = rings ? ringsBbox(rings) : [x - 10, y - 10, x + 10, y + 10];
  const near = grid.query(...box);
  const points = rings ? areaPoints(rings, near) : [];
  return points.length ? points : samplePoints([x, y], facingDeg, near);
}

/**
 * Alla platser gästerna rimligen kan sitta på, när läget är gissat: längs
 * fasaden och olika långt ut från den, eller runt punkten. En inritad yta är
 * inte gissad, så där gäller ytans egna punkter.
 */
export function likelySeats(seat, grid) {
  const { x, y, facingDeg, rings } = seat;
  if (rings) return seatPoints(seat, grid);
  const a = ((facingDeg ?? 0) * Math.PI) / 180;
  const points = [];
  for (const along of [-6, 0, 6]) {
    for (const out of facingDeg == null ? [-6, 0, 6] : [-1, 1.5, 4]) {
      const px = x + Math.cos(a) * along + Math.sin(a) * out;
      const py = y - Math.sin(a) * along + Math.cos(a) * out;
      if (!grid.query(px, py, px, py).some((b) => pointInRings(px, py, b.rings))) points.push([px, py]);
    }
  }
  return points;
}

/** Den färdiga horisonten för ett ställe: medianen av dess punkter. */
export function venueHorizon(seat, grid) {
  const { x, y } = seat;
  const points = seatPoints(seat, grid);
  const all = grid.query(x - MAX_DISTANCE_M, y - MAX_DISTANCE_M, x + MAX_DISTANCE_M, y + MAX_DISTANCE_M);
  return medianHorizon(points.map(([sx, sy]) => horizonFromPoint(sx, sy, all)));
}
