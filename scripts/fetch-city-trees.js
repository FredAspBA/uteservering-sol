// Malmö stads trädinventering: varje träd på allmän mark, med kronans bredd.
// Öppna data, CC0: https://opendata.malmo.se/ (datamängden "Träd").
//
// Skriver data/city-trees.json: en rad per träd, [lon, lat, kronbredd i meter],
// med en etta sist där bredden är gissad.
// Bara träden inom området i scripts/lib/area.js.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inArea } from "./lib/area.js";
import { dataDir } from "./lib/city.js";
import { parseTrees } from "./lib/city-trees.js";

const DATASET = "https://opendata-api.malmo.se/api/3/action/package_show?id=trad";
const file = join(dataDir, "city-trees.json");

async function get(url) {
  const res = await fetch(url, { headers: { "User-Agent": "node" }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} från ${new URL(url).host}`);
  return res;
}

// Länken till filen kan bytas ut; datamängdens namn ligger fast.
const { result } = await (await get(DATASET)).json();
const csv = result.resources.find((r) => r.format?.toUpperCase() === "CSV");
if (!csv) throw new Error("Datamängden Träd har ingen CSV-fil längre.");

const trees = parseTrees(await (await get(csv.url)).text()).filter((t) => inArea(t[0], t[1]));
const previous = JSON.parse(await readFile(file, "utf8").catch(() => "[]"));
if (!trees.length || trees.length < previous.length * 0.8) {
  throw new Error(`Bara ${trees.length} träd mot ${previous.length} förra gången. Skriver inget.`);
}
await writeFile(file, `[\n${trees.map((t) => JSON.stringify(t)).join(",\n")}\n]\n`);
console.log(`${trees.length} träd (${previous.length} förra gången). Skrev data/city-trees.json.`);
