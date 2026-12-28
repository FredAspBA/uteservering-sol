import { buildGrid } from "../../src/geo.js";

const DEFAULT_CROWN_M = 4;
const UNSEEN_CROWN_M = 3; // smalare kronor än så sparas inte ur laserdatan
const SAME_TREE_M = 1;
const MAX_CROWN_M = 30; // bredare än så är felskrivet

/** En rad CSV. Citerade fält får innehålla kommatecken. */
function cells(line) {
  const out = [""];
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) out.push("");
    else out[out.length - 1] += ch;
  }
  return out;
}

const median = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
const period = (year) => Math.floor(year / 5);

/**
 * Trädinventeringens CSV → [lon, lat, kronbredd]. Saknas bredden används
 * medianen för träd som planterats ungefär samtidigt, och raden får en etta
 * sist: [lon, lat, gissad kronbredd, 1].
 * @returns {number[][]} sorterade efter trädets nummer, så att filen ändras lite
 */
export function parseTrees(csv) {
  const [head, ...lines] = csv.replace(/^\ufeff/, "").split(/\r?\n/).filter(Boolean).map(cells);
  const col = Object.fromEntries(["objnr", "krondiameter", "planteringsår", "geom_wkt"].map((name) => [name, head.indexOf(name)]));
  for (const [name, i] of Object.entries(col)) if (i < 0) throw new Error(`Kolumnen ${name} saknas i trädfilen.`);

  const byPeriod = new Map();
  const trees = [];
  for (const row of lines) {
    const point = /POINT\s*Z?\s*\(([\d.]+) ([\d.]+)/.exec(row[col.geom_wkt]);
    if (!point) continue;
    const crown = Number(row[col.krondiameter].replace(",", "."));
    const planted = period(Number(row[col.planteringsår]));
    const known = crown > 0 && crown <= MAX_CROWN_M;
    if (known) (byPeriod.get(planted) ?? byPeriod.set(planted, []).get(planted)).push(crown);
    trees.push({ id: Number(row[col.objnr]), lon: Number(point[1]), lat: Number(point[2]), crown: known ? crown : null, planted });
  }
  const typical = new Map([...byPeriod].map(([p, list]) => [p, median(list)]));
  return trees
    .sort((a, b) => a.id - b.id)
    .map((t) => {
      const at = [Number(t.lon.toFixed(6)), Number(t.lat.toFixed(6))];
      return t.crown ? [...at, t.crown] : [...at, typical.get(t.planted) ?? DEFAULT_CROWN_M, 1];
    });
}

/**
 * Inventeringens träd och laserns kronor i en lista. Är bredden bara gissad i
 * inventeringen gäller lasern: antingen kronan den ser där, eller att den inte
 * ser någon, och då är trädet litet, nyplanterat eller borta.
 *
 * @template {{x: number, y: number, crown: number, bbox: number[]}} Tree
 * @param {Array<Tree & {guessed?: boolean}>} inventory
 * @param {Tree[]} laser - tom om filen saknas; då gäller gissningarna
 * @returns {Tree[]}
 */
export function mergeTrees(inventory, laser) {
  if (!laser.length) return inventory;
  const grid = buildGrid(laser);
  const reach = Math.max(...laser.map((c) => c.crown)) / 2 + SAME_TREE_M;
  const out = [...laser];
  for (const t of inventory) {
    if (!t.guessed) out.push(t);
    else if (!grid.query(t.x - reach, t.y - reach, t.x + reach, t.y + reach).some((c) => Math.hypot(c.x - t.x, c.y - t.y) <= c.crown / 2 + SAME_TREE_M)) {
      out.push({ ...t, crown: Math.min(t.crown, UNSEEN_CROWN_M) });
    }
  }
  return out;
}
