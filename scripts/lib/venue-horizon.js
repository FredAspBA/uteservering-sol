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

/** Den färdiga horisonten för ett ställe: medianen av dess punkter. */
export function venueHorizon(seat, grid) {
  const { x, y } = seat;
  const points = seatPoints(seat, grid);
  const all = grid.query(x - MAX_DISTANCE_M, y - MAX_DISTANCE_M, x + MAX_DISTANCE_M, y + MAX_DISTANCE_M);
  return medianHorizon(points.map(([sx, sy]) => horizonFromPoint(sx, sy, all)));
}
