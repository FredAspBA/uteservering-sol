// Små handbyggda geometrier i meter: x österut, y norrut.
import { buildGrid, ringsBbox } from "../src/geo.js";

/** Rektangel som platt ring. */
export const rect = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1];

export function building(rings, height = 10, extra = {}) {
  return { rings, bbox: ringsBbox(rings), height, type: "yes", ...extra };
}

export const box = (x0, y0, x1, y1, height, extra) => building([rect(x0, y0, x1, y1)], height, extra);

export function street(name, ...coords) {
  return { name, class: 3, coords, bbox: ringsBbox([coords]) };
}

export const cityOf = (buildings, streets = [], seatings = []) => ({
  buildings: buildGrid(buildings),
  streets: buildGrid(streets),
  seatings,
});

/** Förutsägbar slumpgenerator, så att ett fel går att återskapa. */
export function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const near = (assert, actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? "värde"}: ${actual}, väntade ${expected} ± ${tolerance}`);
