// OSM ritar havet som en strandlinje, inte som en yta. Här fogas bitarna
// ihop till en linje och sluts ut över Öresund, så att kartan kan fylla den.
//
// Vattnet ligger alltid till höger om linjens riktning. För Malmö betyder
// det att linjen kommer in från nordost och går ut i söder, och att den
// kan slutas runt hörnet i nordväst. Stämmer inte det kastas ett fel hellre
// än att halva stan blir hav.

const FAR_M = 6000;

/**
 * @param {Array<{coords: number[]}>} pieces
 * @returns {number[][]} ringar: havet först, sedan öar som hål
 */
export function seaRings(pieces) {
  const key = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`;
  const islands = [];
  const open = [];
  for (const { coords } of pieces) {
    const closed = key(coords[0], coords[1]) === key(coords.at(-2), coords.at(-1));
    (closed ? islands : open).push(coords);
  }
  const byStart = new Map(open.map((c) => [key(c[0], c[1]), c]));
  const ends = new Set(open.map((c) => key(c.at(-2), c.at(-1))));
  const starts = open.filter((c) => !ends.has(key(c[0], c[1])));
  if (starts.length !== 1) throw new Error(`strandlinjen har ${starts.length} början(ar), väntade 1`);
  const line = [];
  for (let c = starts[0], n = 0; c && n <= open.length; n++) {
    line.push(...(line.length ? c.slice(2) : c));
    c = byStart.get(key(c.at(-2), c.at(-1)));
  }
  const [sx, sy] = line;
  const [ex, ey] = line.slice(-2);
  if (!(sx > ex && sy > ey)) throw new Error("strandlinjen går inte från nordost till söder");
  let minX = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < line.length; i += 2) {
    minX = Math.min(minX, line[i]);
    maxY = Math.max(maxY, line[i + 1]);
  }
  line.push(minX - FAR_M, ey - FAR_M, minX - FAR_M, maxY + FAR_M, sx, maxY + FAR_M);
  return [line, ...islands.map((c) => c.slice(0, -2))];
}
