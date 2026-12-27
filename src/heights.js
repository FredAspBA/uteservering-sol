// Byggnadshöjder: taggad höjd → typmedian → grannskapsmedian → 15 m.
//
// Cirka 80 % av byggnaderna saknar höjd i OSM. Ordningen och medianerna är
// framtagna och mätta i PLAN-datakvalitet.md, fas 1 (hold-out-validering
// mot de byggnader som har känd höjd). Körs bara vid databygget.

const DEFAULT_HEIGHT_M = 15;
const METERS_PER_LEVEL = 3;

// Uppmätta medianer ur Malmö-datan, bara typer med minst 20 höjdtaggade hus.
const TYPE_HEIGHT_M = {
  house: 3,
  detached: 3,
  apartments: 12,
  shed: 3,
  semidetached_house: 4.5,
  garage: 3,
  office: 16.5,
  terrace: 6,
  school: 7.5,
  kindergarten: 3,
  retail: 3,
  // Öppna skärmtak. Bara fem är höjdtaggade (3, 3, 3, 3 och 6 m), men
  // grannskapsmedianen gjorde dem till 12 m höga hus mitt på torgen.
  roof: 3,
};

// Typer som inte säger något om höjden ("yes" är störst).
const GENERIC_TYPES = new Set(["yes", "residential", "service", ""]);

const CELL_M = 300;
const MIN_SAMPLES = 5;

function median(sorted) {
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Höjden OSM faktiskt anger, i meter, eller null. */
export function taggedHeight(p = {}) {
  if (p.height) {
    // parseFloat stannar vid första tecken som inte är en siffra, så både
    // "12;15" och "12.5 m" ger rimliga tal. Svenska decimalkomman byts först.
    const v = parseFloat(String(p.height).trim().replace(",", "."));
    if (v > 0) return v;
  }
  const levels = parseFloat(p["building:levels"]);
  return levels > 0 ? levels * METERS_PER_LEVEL : null;
}

/**
 * Fyller i `height` på varje byggnad.
 * @param {Array<{bbox: number[], tagged: number|null, type: string}>} list
 */
export function resolveHeights(list) {
  const cellOf = (b) => [
    Math.floor((b.bbox[0] + b.bbox[2]) / 2 / CELL_M),
    Math.floor((b.bbox[1] + b.bbox[3]) / 2 / CELL_M),
  ];
  const known = new Map();
  for (const b of list) {
    if (b.tagged === null) continue;
    const k = cellOf(b).join();
    if (!known.has(k)) known.set(k, []);
    known.get(k).push(b.tagged);
  }
  const cache = new Map();
  const neighbourhood = (c, r) => {
    const k = `${c},${r}`;
    if (cache.has(k)) return cache.get(k);
    let result = null;
    for (const radius of [1, 2, 3]) {
      const values = [];
      for (let i = c - radius; i <= c + radius; i++) {
        for (let j = r - radius; j <= r + radius; j++) values.push(...(known.get(`${i},${j}`) ?? []));
      }
      if (values.length >= MIN_SAMPLES) {
        result = median(values.sort((a, b) => a - b));
        break;
      }
    }
    cache.set(k, result);
    return result;
  };
  for (const b of list) {
    b.height =
      b.tagged ??
      (GENERIC_TYPES.has(b.type) ? undefined : TYPE_HEIGHT_M[b.type]) ??
      neighbourhood(...cellOf(b)) ??
      DEFAULT_HEIGHT_M;
  }
}
