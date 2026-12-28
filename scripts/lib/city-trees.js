const DEFAULT_CROWN_M = 4;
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
 * medianen för träd som planterats ungefär samtidigt.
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
    .map((t) => [Number(t.lon.toFixed(6)), Number(t.lat.toFixed(6)), t.crown ?? typical.get(t.planted) ?? DEFAULT_CROWN_M]);
}
