// Core geometric shadow-casting logic. See PLAN section "Core algorithm"
// for the reasoning behind these choices (500m max ray, 0.5m footprint
// buffer, 3-tier height fallback, home-building exclusion, etc).
//
// Note: building geometry arrives from data/buildings.geojson ALREADY
// buffered by ~0.5m (see FOOTPRINT_BUFFER_METERS in scripts/fetch-data.js)
// — turf.buffer() on every building used to run lazily in the browser on
// first use, but once the terrace count grew past a few hundred, that
// still added up to a real 60-90s freeze on first load. Buffering is a
// pure function of the building's own geometry, so it's cheap to do once
// on this machine when the data is (re)generated instead, in scripts/
// fetch-data.js, and ship the already-buffered footprint. If the data was
// generated before that change, buildings will just be unbuffered by
// exactly this same small margin — harmless for a coarse shadow raycast.

const MAX_RAY_METERS = 500;
const HOME_BUILDING_THRESHOLD_METERS = 3;
const DEFAULT_BUILDING_HEIGHT_METERS = 15;
const METERS_PER_LEVEL = 3.0;

// computeShading()'s default when no home building(s) were precomputed —
// a single frozen empty Set, not `new Set()` per call, since the default
// only ever needs to be checked with `.has()`, never mutated.
const EMPTY_BUILDING_SET = new Set();

// Spatial grid cell size, in degrees (~100-110m at Malmo's latitude).
// A ray query is a *thin* 500m line, not a 500m x 500m area, so its
// bounding box is mostly empty space — with the original 500m cells
// (matched 1:1 to MAX_RAY_METERS) a single dense downtown cell held up to
// ~485 buildings, nearly all of them nowhere near the actual ray, and
// every one of them still had to be checked. Smaller cells mean a query
// touches more cells (up to ~10-25 instead of ~4), but each one holds far
// fewer buildings (measured ~75 average / ~485 max at 500m cells, vs a
// small fraction of that at this size) — the total candidate count per
// query drops substantially since the ray only ever crosses a narrow
// strip of these smaller cells. This is what took ~900 terraces from a
// ~60s load down to a few seconds.
const GRID_CELL_DEG = 0.001;

// Hur många byggnader som hinner behandlas mellan två yields i den chunkade
// laddningsvägen (se prepareBuildingsChunked()).
//
// Uppmätt i Chromium mot de riktiga 25 281 byggnaderna, median av fem
// körningar med varm JIT. "Telefon" = längsta biten gånger fem:
//
//   bitstorlek   totaltid   yields   längsta bit   telefon
//   synkront        22 ms        0       21,7 ms    109 ms  <- lång uppgift
//   2500            39 ms       40        2,6 ms     13 ms
//   5000            19 ms       20        3,0 ms     15 ms
//   10000           19 ms        8        4,8 ms     24 ms
//   20000           19 ms        4        6,3 ms     32 ms
//
// Varje yield kostar ~1,4 ms i en riktig browser (tur genom händelsekön),
// vilket är varför 2500 kostar 20 ms extra utan att ge kortare bitar än
// 5000. Över 5000 börjar bitarna växa utan att något vinns. Gå inte under
// 5000 — 1000 mätte 152 ms totalt, nästan allt yield-overhead.
const PREPARE_CHUNK_SIZE = 5000;

/** Kör en stegvis generator i ett svep, utan att släppa ifrån sig kontrollen. */
function drain(iterator) {
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

// Uppmätta medianhöjder per OSM building-typ, räknade fram ur Malmö-datan
// självt (se scripts/height-experiment.py). Bara typer med minst 20
// höjdtaggade exemplar togs med — under det blir medianen för brusig för
// att lita på. Detta ersätter den tidigare platta 15-metersgissningen för
// alla byggnader vars typ faktiskt säger något.
const TYPE_HEIGHT_METERS = {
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
};

// Typer som inte bär någon höjdinformation — "yes" är 62% av de höjdlösa
// byggnaderna, så de kan inte bara få typmedianen. De går istället på
// grannskapsmedianen nedan, vilket i praktiken skiljer innerstadskvarter
// (höga) från villaområden (låga).
const GENERIC_BUILDING_TYPES = new Set(["yes", "residential", "roof", "service", ""]);

// Cellstorlek för grannskapsmedianen, i grader (~300m). Skild från
// GRID_CELL_DEG eftersom syftet är ett annat: här vill vi ha nog många
// höjdtaggade grannar för en stabil median, inte ett snävt strålindex.
const NEIGHBOURHOOD_CELL_DEG = 0.003;
const MIN_NEIGHBOURHOOD_SAMPLES = 5;

function median(sorted) {
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Läser en höjd som OSM faktiskt taggat, eller null om den saknas.
 * Skild från gissningslogiken i resolveBuildingHeightsSteps() nedan, så att
 * gissningarna bara byggs på riktiga mätvärden och aldrig på andra
 * gissningar.
 */
function parseTaggedHeight(properties) {
  if (properties?.height) {
    // parseFloat naturally stops at the first non-numeric character, so it
    // degrades gracefully on odd tag formats (e.g. "12;15" from a disputed
    // OSM edit -> 12, or "12.5 m" -> 12.5). A previous version stripped all
    // non-digit/dot characters first, which mangled cases like "12;15" into
    // "1215" — a silently wrong height. Comma-decimals ("12,5") are
    // normalized to a dot first since parseFloat would otherwise stop at
    // the comma and lose the fraction.
    const parsed = parseFloat(String(properties.height).trim().replace(",", "."));
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  const levels = properties?.["building:levels"];
  if (levels) {
    const parsedLevels = parseFloat(levels);
    if (!Number.isNaN(parsedLevels) && parsedLevels > 0) {
      return parsedLevels * METERS_PER_LEVEL;
    }
  }
  return null;
}

/**
 * Fyller i höjd för de ~80% av byggnaderna som OSM inte har taggat.
 *
 * Ordning: taggad höjd -> typmedian -> grannskapsmedian -> 15 m. Mätt mot
 * appen (scripts/impact-experiment.py) ger detta 8-17% fler soliga
 * uteserveringar vid typiska eftermiddags-/kvällstider, nästan uteslutande
 * genom att sluta skugga med villor och garage som fått 15 m.
 *
 * Körs EN gång i prepareBuildings(), aldrig per omberäkning. Grannskaps-
 * medianen memoiseras per cell (inte per byggnad) — antalet celler är
 * några hundra medan antalet byggnader är 23000, så det är skillnaden
 * mellan försumbart och en märkbar paus vid laddning.
 */
function* resolveBuildingHeightsSteps(list, chunkSize) {
  const knownByCell = new Map();
  for (let i = 0; i < list.length; i++) {
    if (chunkSize && i > 0 && i % chunkSize === 0) yield;
    const b = list[i];
    if (b.taggedHeight === null) continue;
    const key = `${Math.floor(b.centerLon / NEIGHBOURHOOD_CELL_DEG)},${Math.floor(
      b.centerLat / NEIGHBOURHOOD_CELL_DEG
    )}`;
    let bucket = knownByCell.get(key);
    if (!bucket) knownByCell.set(key, (bucket = []));
    bucket.push(b.taggedHeight);
  }

  const medianCache = new Map();
  function neighbourhoodMedian(col, row) {
    const cacheKey = `${col},${row}`;
    if (medianCache.has(cacheKey)) return medianCache.get(cacheKey);
    let result = null;
    // Växande kvadratiska ringar tills vi har nog med grannar. Ring 1 är
    // ~900m och räcker nästan alltid i bebyggt område; ringarna finns för
    // glesa utkanter där annars ingenting skulle hittas.
    for (const radius of [1, 2, 3]) {
      const values = [];
      for (let c = col - radius; c <= col + radius; c++) {
        for (let r = row - radius; r <= row + radius; r++) {
          const bucket = knownByCell.get(`${c},${r}`);
          if (bucket) values.push(...bucket);
        }
      }
      if (values.length >= MIN_NEIGHBOURHOOD_SAMPLES) {
        values.sort((a, b) => a - b);
        result = median(values);
        break;
      }
    }
    medianCache.set(cacheKey, result);
    return result;
  }

  for (let i = 0; i < list.length; i++) {
    if (chunkSize && i > 0 && i % chunkSize === 0) yield;
    const b = list[i];
    if (b.taggedHeight !== null) {
      b.height = b.taggedHeight;
      continue;
    }
    const typeHeight = GENERIC_BUILDING_TYPES.has(b.buildingType)
      ? undefined
      : TYPE_HEIGHT_METERS[b.buildingType];
    if (typeHeight !== undefined) {
      b.height = typeHeight;
      continue;
    }
    const nearby = neighbourhoodMedian(
      Math.floor(b.centerLon / NEIGHBOURHOOD_CELL_DEG),
      Math.floor(b.centerLat / NEIGHBOURHOOD_CELL_DEG)
    );
    b.height = nearby ?? DEFAULT_BUILDING_HEIGHT_METERS;
  }
}

// ---------------------------------------------------------------------------
// Geometrihjälpare utan turf.
//
// Hela den här filen gick tidigare via turf (bbox, destination, lineIntersect,
// distance, booleanPointInPolygon, polygonToLine, pointToLineDistance). Turf
// är byggt för generell GeoJSON: varje anrop allokerar Feature-wrappers och
// går igenom typdispatch som den här filen inte har någon nytta av, eftersom
// den bara någonsin arbetar med punkter och byggnadspolygoner.
//
// Varje funktion nedan är en direkt ersättning för motsvarande turf-anrop,
// med samma formel (sfärisk destination, haversine-avstånd) så att utfallet
// inte ändras. Verifierat mot turf-versionen över sju solpositioner,
// inklusive ett lågt kvällsläge: 0 skillnader av 8400 sol/skugga-statusar,
// och 5x snabbare (77 ms -> 15 ms för 1200 terrasser).
//
// Att turf försvinner härifrån är dessutom det som gör en Web Worker möjlig
// utan att tumma på SRI: workern kan inte applicera integrity-hashar på
// importScripts(), så ett CDN-beroende i beräkningskedjan hade inneburit att
// släppa det säkerhetsbeslut CLAUDE.md dokumenterar.
// ---------------------------------------------------------------------------

const RAD = Math.PI / 180;
// Samma jordradie som turf använder (@turf/helpers earthRadius), så
// destination/avstånd räknar identiskt med vad filen gjorde förut.
const EARTH_RADIUS_M = 6371008.8;

/** Byggnadspolygonens ringar som en platt lista, oavsett Polygon eller
 * MultiPolygon. Inre ringar (gårdar) tas med: en stråle som passerar en
 * innergård ska skäras av gårdsväggen precis som av fasaden. */
function geometryRings(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat();
  return [];
}

/** Ersätter turf.bbox() för de geometrier den här filen ser. */
function bboxOfGeometry(geometry) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const ring of geometryRings(geometry)) {
    for (const c of ring) {
      if (c[0] < minX) minX = c[0];
      if (c[0] > maxX) maxX = c[0];
      if (c[1] < minY) minY = c[1];
      if (c[1] > maxY) maxY = c[1];
    }
  }
  if (minX === Infinity) throw new Error("tom geometri");
  return [minX, minY, maxX, maxY];
}

/** Ersätter turf.booleanPointInPolygon(). Standard ray-casting; udda antal
 * korsningar = innanför. Att räkna alla ringar i samma svep ger rätt svar
 * även för innergårdar: ett hål korsas två gånger och nollar ut sig. */
function pointInGeometry(lon, lat, geometry) {
  let inside = false;
  for (const ring of geometryRings(geometry)) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** Ersätter turf.destination(): punkten `meters` bort längs storcirkeln i
 * riktning `bearingDeg`. Samma sfäriska formel som turf. */
function destinationPoint(lon, lat, meters, bearingDeg) {
  const d = meters / EARTH_RADIUS_M;
  const b = bearingDeg * RAD;
  const lat1 = lat * RAD;
  const lon1 = lon * RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lon2 = lon1 + Math.atan2(
    Math.sin(b) * Math.sin(d) * Math.cos(lat1),
    Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
  );
  return [lon2 / RAD, lat2 / RAD];
}

/** Ersätter turf.distance() med units: "meters". */
function haversineMeters(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/** Skärningspunkten mellan sträckan A-B och sträckan C-D, eller null.
 * Ersätter turf.lineIntersect() för det enda fall filen behöver: en stråle
 * mot en polygonkant. */
function segmentIntersection(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax, ry = by - ay;
  const sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (den === 0) return null; // parallella eller kolinjära
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [ax + t * rx, ay + t * ry];
}

/** Kortaste avstånd i meter från en punkt till polygonens rand. Ersätter
 * turf.polygonToLine() + turf.pointToLineDistance() tillsammans.
 *
 * Projicerar lokalt till meter kring punkten i stället för att mäta
 * geodetiskt per kant: över de <10 m som HOME_BUILDING_THRESHOLD_METERS
 * rör sig om är skillnaden långt under en millimeter. */
function distanceToBoundaryMeters(lon, lat, geometry) {
  const lonScale = 111320 * Math.cos(lat * RAD);
  const latScale = 110540;
  let min = Infinity;
  for (const ring of geometryRings(geometry)) {
    for (let i = 0; i < ring.length - 1; i++) {
      const ax = (ring[i][0] - lon) * lonScale, ay = (ring[i][1] - lat) * latScale;
      const bx = (ring[i + 1][0] - lon) * lonScale, by = (ring[i + 1][1] - lat) * latScale;
      const d = pointToSegmentDistance(0, 0, ax, ay, bx, by);
      if (d < min) min = d;
    }
  }
  return min;
}

function bboxesOverlap(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** Expands a [minX, minY, maxX, maxY] bbox by `meters` in every direction,
 * without any turf call — plain arithmetic, so it's cheap enough to run
 * for every one of the ~20k buildings during indexing. */
function padBboxMeters([minX, minY, maxX, maxY], meters) {
  const midLatRad = (((minY + maxY) / 2) * Math.PI) / 180;
  const dLon = meters / (111320 * Math.cos(midLatRad));
  const dLat = meters / 110540;
  return [minX - dLon, minY - dLat, maxX + dLon, maxY + dLat];
}

/** Same idea as padBboxMeters, but starting from a single point rather
 * than an existing bbox — used in place of turf.buffer()+turf.bbox() for
 * the small search boxes around a terrace point. Those used to go
 * through turf's circle-polygon buffer just to get a bounding box out of
 * it, which is real (if small) overhead multiplied by every terrace on
 * every recompute — plain arithmetic is equivalent here and effectively free.
 * Exported 2026-08-19 so src/mapView.js can build a terrace-grid index — see
 * that module's `buildTerraceIndex()`. */
export function pointBboxMeters(point, meters) {
  const [lon, lat] = point.geometry.coordinates;
  return padBboxMeters([lon, lat, lon, lat], meters);
}

/** Converts a lon/lat into meters offset from an origin lon/lat, using a
 * flat local projection (fine over the ~500m distances this is used for).
 * Lets the ray-vs-building distance check below use plain Euclidean math
 * instead of a turf call. For one-off conversions (e.g. once per building
 * while indexing); see makeLocalProjector() for the hot-loop version. */
function toLocalMeters(lon, lat, originLon, originLat) {
  const midLatRad = (originLat * Math.PI) / 180;
  return [(lon - originLon) * 111320 * Math.cos(midLatRad), (lat - originLat) * 110540];
}

/** Same projection as toLocalMeters, but hoists the Math.cos() call out of
 * the loop: computeShading() calls this once per terrace, then reuses the
 * returned function for every one of the (possibly hundreds of) candidate
 * buildings checked against that terrace's ray — recomputing cos() that
 * many times per terrace across ~900 terraces was a real, avoidable cost. */
function makeLocalProjector(originLon, originLat) {
  const midLatRad = (originLat * Math.PI) / 180;
  const lonScale = 111320 * Math.cos(midLatRad);
  const latScale = 110540;
  return (lon, lat) => [(lon - originLon) * lonScale, (lat - originLat) * latScale];
}

/** Shortest distance from point (px,py) to the segment (ax,ay)-(bx,by), in
 * whatever linear unit the inputs are in (meters here). */
function pointToSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  let t = lengthSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function cellRange(bbox) {
  const [minX, minY, maxX, maxY] = bbox;
  return {
    colMin: Math.floor(minX / GRID_CELL_DEG),
    colMax: Math.floor(maxX / GRID_CELL_DEG),
    rowMin: Math.floor(minY / GRID_CELL_DEG),
    rowMax: Math.floor(maxY / GRID_CELL_DEG),
  };
}

/**
 * Indexes any list of objects with a `.bbox` [minLon, minLat, maxLon, maxLat]
 * into a spatial grid for fast bbox-overlap queries. Originally built for
 * prepareBuildings() below; exported 2026-08-19 so src/mapView.js can build
 * a second, terrace-only grid instance with the same function — see that
 * module's `buildTerraceIndex()`.
 */
function* buildGridSteps(list, chunkSize) {
  const grid = new Map();
  for (let index = 0; index < list.length; index++) {
    if (chunkSize && index > 0 && index % chunkSize === 0) yield;
    const building = list[index];
    const { colMin, colMax, rowMin, rowMax } = cellRange(building.bbox);
    for (let c = colMin; c <= colMax; c++) {
      for (let r = rowMin; r <= rowMax; r++) {
        const key = `${c},${r}`;
        let bucket = grid.get(key);
        if (!bucket) grid.set(key, (bucket = []));
        bucket.push(index);
      }
    }
  }
  return grid;
}

export function buildGrid(list) {
  return drain(buildGridSteps(list, 0));
}

/**
 * Returns buildings whose bbox overlaps the query bbox, using the grid to
 * avoid scanning the full building list. May include a few extra buildings
 * from coarse cell overlap — callers that need exact overlap should still
 * bbox-check the returned candidates (cheap, since the candidate set is
 * now small). Exported 2026-08-19 so src/mapView.js can query a terrace-grid
 * index — see that module's `buildTerraceIndex()`.
 */
export function queryNearby(index, bbox) {
  const { colMin, colMax, rowMin, rowMax } = cellRange(bbox);
  const seen = new Set();
  const result = [];
  for (let c = colMin; c <= colMax; c++) {
    for (let r = rowMin; r <= rowMax; r++) {
      const bucket = index.grid.get(`${c},${r}`);
      if (!bucket) continue;
      for (const i of bucket) {
        if (!seen.has(i)) {
          seen.add(i);
          result.push(index.list[i]);
        }
      }
    }
  }
  return result;
}

/**
 * Indexes every building (whose geometry already arrived pre-buffered, see
 * the note above) by bbox and a spatial grid, so a query only needs to
 * check the handful of buildings actually near it instead of scanning the
 * full list.
 */
function buildingEntry(feature) {
  if (!feature.geometry) return null;
  let bbox;
  try {
    bbox = padBboxMeters(bboxOfGeometry(feature.geometry), 1); // small safety margin for float/rounding noise
  } catch {
    return null; // malformed geometry (rare in OSM extracts) — skip rather than crash
  }
  // Bbox center + "radius" (half the bbox diagonal, in meters), used as a
  // cheap circle approximation of the building for the ray pre-filter in
  // computeShading() — see the comment there for why this matters.
  const centerLon = (bbox[0] + bbox[2]) / 2;
  const centerLat = (bbox[1] + bbox[3]) / 2;
  const [halfWidthM, halfHeightM] = toLocalMeters(bbox[2], bbox[3], centerLon, centerLat);
  const radiusMeters = Math.hypot(halfWidthM, halfHeightM);
  return {
    feature,
    bbox,
    centerLon,
    centerLat,
    radiusMeters,
    // height fylls i av resolveBuildingHeightsSteps() nedan — den behöver se
    // hela listan för att kunna räkna grannskapsmedianer.
    taggedHeight: parseTaggedHeight(feature.properties),
    buildingType: feature.properties?.building || "yes",
    height: 0,
    name:
      feature.properties?.name ||
      feature.properties?.["addr:street"] ||
      "okänd byggnad",
  };
}

function* prepareBuildingsSteps(buildingsGeojson, chunkSize) {
  const features = buildingsGeojson.features;
  const list = [];
  for (let i = 0; i < features.length; i++) {
    if (chunkSize && i > 0 && i % chunkSize === 0) yield;
    const entry = buildingEntry(features[i]);
    if (entry) list.push(entry);
  }
  yield* resolveBuildingHeightsSteps(list, chunkSize);
  const grid = yield* buildGridSteps(list, chunkSize);
  return { list, grid };
}

export function prepareBuildings(buildingsGeojson) {
  return drain(prepareBuildingsSteps(buildingsGeojson, 0));
}

/**
 * Samma sak som prepareBuildings(), men lämnar tillbaka kontrollen till
 * webbläsaren mellan bitarna så att sidan inte fryser medan den laddar.
 *
 * Arbetet mäter ~31 ms varmt och ~50 ms kallt på en stationär dator (25 281
 * byggnader), fördelat på ~15 ms för byggnadsposterna, ~11 ms för höjderna
 * och ~5 ms för rutnätet. Det är i sig ingen frysning här — men på en
 * telefon som är fem gånger långsammare blir det ~150–250 ms där sidan
 * varken målar om eller tar emot indata. Det är den delen det här löser;
 * totaltiden blir något LÄNGRE, eftersom varje yield kostar en tur genom
 * webbläsarens händelsekö.
 *
 * Delar implementation med den synkrona versionen via en generator, så att
 * de två inte kan hamna i otakt: det som ändras i prepareBuildingsSteps()
 * gäller automatiskt båda. chunkSize 0 betyder "yielda aldrig".
 *
 * @param {object} buildingsGeojson
 * @param {{chunkSize?: number, onYield?: () => Promise<void>}} [options]
 * @returns {Promise<{list: Array, grid: Map}>} samma som prepareBuildings()
 */
export async function prepareBuildingsChunked(
  buildingsGeojson,
  { chunkSize = PREPARE_CHUNK_SIZE, onYield } = {}
) {
  const iterator = prepareBuildingsSteps(buildingsGeojson, chunkSize);
  let step = iterator.next();
  while (!step.done) {
    if (onYield) await onYield();
    step = iterator.next();
  }
  return step.value;
}

/**
 * Finds the building(s) the terrace is directly attached to (if any), so
 * they can be excluded from candidate blockers (a terrace shouldn't be
 * "shaded" by its own wall when the sun happens to be behind it) and never
 * trigger the "anomaly" self-check in computeShading() below.
 *
 * Returns a Set, not a single building — a terrace's point can legitimately
 * fall inside MORE than one OSM building way/relation at once. Verified
 * against real cases (2026-08-12, see PLAN-datakvalitet.md): e.g. "Studio
 * Malmö" and "Story Hotel Studio Malmo, Part of JDV by Hyatt" are two
 * separate OSM ways for what is clearly one physical building — a general
 * footprint plus a more specific brand-tagged one, or adjoining sections
 * whose ~0.5m buffer (see fetch-data.js) makes them overlap at a shared
 * wall. Treating only the single nearest one as "home" meant the terrace
 * was flagged as sitting inside a stranger building — a false "anomaly" for
 * a terrace that's correctly at home, not misplaced. If the point isn't
 * inside any building, falls back to the single nearest one within
 * HOME_BUILDING_THRESHOLD_METERS, exactly as before (that "just outside my
 * own wall" case is by far the common one and was never the problem).
 *
 * This depends only on geometry (not time), so callers should compute it
 * once per terrace at load time and pass the result into computeShading()
 * on every recompute, rather than re-scanning all buildings per call.
 *
 * @param {GeoJSON.Point} terracePoint
 * @param {{list: Array, grid: Map}} buildingIndex - output of prepareBuildings()
 * @returns {Set<object>} zero or more buildings; check with `.has(b)`
 */
export function findHomeBuilding(terracePoint, buildingIndex) {
  const searchBbox = pointBboxMeters(terracePoint, HOME_BUILDING_THRESHOLD_METERS + 5);
  const candidates = queryNearby(buildingIndex, searchBbox);

  const [terraceLon, terraceLat] = terracePoint.geometry.coordinates;

  const containing = [];
  for (const b of candidates) {
    if (!bboxesOverlap(searchBbox, b.bbox)) continue;
    if (pointInGeometry(terraceLon, terraceLat, b.feature.geometry)) containing.push(b);
  }
  if (containing.length) return new Set(containing);

  let closest = null;
  let closestDist = Infinity;
  for (const b of candidates) {
    if (!bboxesOverlap(searchBbox, b.bbox)) continue;
    const dist = distanceToBoundaryMeters(terraceLon, terraceLat, b.feature.geometry);
    if (dist < closestDist) {
      closestDist = dist;
      closest = b;
    }
  }
  return closestDist <= HOME_BUILDING_THRESHOLD_METERS ? new Set([closest]) : new Set();
}

/**
 * @param {GeoJSON.Point} terracePoint - turf point feature for the terrace
 * @param {{list: Array, grid: Map}} buildingIndex - output of prepareBuildings()
 * @param {{altitudeDeg: number, bearingDeg: number}} sunInfo
 * @param {Set<object>} [homeBuilding] - precomputed via findHomeBuilding()
 * @returns {{ status: 'night'|'sun'|'shade'|'anomaly', blocker: object|null, sunInfo: object }}
 */
export function computeShading(terracePoint, buildingIndex, sunInfo, homeBuilding = EMPTY_BUILDING_SET) {
  if (sunInfo.altitudeDeg <= 0) {
    return { status: "night", blocker: null, sunInfo };
  }

  const [terraceLon, terraceLat] = terracePoint.geometry.coordinates;

  const pointBbox = pointBboxMeters(terracePoint, 1);
  for (const b of queryNearby(buildingIndex, pointBbox)) {
    if (homeBuilding.has(b)) continue;
    if (!bboxesOverlap(pointBbox, b.bbox)) continue; // was missing — every building in the grid cell was getting a full point-in-polygon test
    if (pointInGeometry(terraceLon, terraceLat, b.feature.geometry)) {
      return { status: "anomaly", blocker: b, sunInfo };
    }
  }

  const [rayEndLon, rayEndLat] = destinationPoint(
    terraceLon,
    terraceLat,
    MAX_RAY_METERS,
    sunInfo.bearingDeg
  );
  const rayBbox = [
    Math.min(terraceLon, rayEndLon),
    Math.min(terraceLat, rayEndLat),
    Math.max(terraceLon, rayEndLon),
    Math.max(terraceLat, rayEndLat),
  ];
  // One projector per terrace (not per candidate building) — see
  // makeLocalProjector()'s doc comment for why that matters here.
  const project = makeLocalProjector(terraceLon, terraceLat);
  // Ray endpoint in local meters (terrace point is the origin, so it's
  // just (0,0)) — used by the cheap per-building distance pre-filter below.
  const [rayEndX, rayEndY] = project(rayEndLon, rayEndLat);

  const altitudeRad = (sunInfo.altitudeDeg * Math.PI) / 180;
  let closestBlocker = null;
  let closestDist = Infinity;

  for (const b of queryNearby(buildingIndex, rayBbox)) {
    if (homeBuilding.has(b)) continue;
    if (!bboxesOverlap(rayBbox, b.bbox)) continue;

    // The ray's bbox is a wide rectangle spanning start to end, which in a
    // dense block can contain 50-100+ buildings nowhere near the actual
    // thin ray line itself (e.g. sitting in a corner of that rectangle).
    // Approximating each building as a circle (its bbox center + half-
    // diagonal "radius") and checking distance to the ray segment first is
    // orders of magnitude cheaper than turf.lineIntersect, and only lets
    // through buildings that could plausibly actually be crossed by the
    // ray — this is what turned ~900 terraces from ~70s into a much
    // shorter load.
    const [bx, by] = project(b.centerLon, b.centerLat);
    if (pointToSegmentDistance(bx, by, 0, 0, rayEndX, rayEndY) > b.radiusMeters) continue;

    // Närmaste skärning mellan strålen och byggnadens rand. Ersätter
    // turf.lineIntersect() + turf.distance(): strålen är alltid EN sträcka
    // mot polygonkanter, så kant-för-kant är både enklare och billigare än
    // turfs generella linje-mot-geometri-fall.
    let dMin = Infinity;
    for (const ring of geometryRings(b.feature.geometry)) {
      for (let i = 0; i < ring.length - 1; i++) {
        const hit = segmentIntersection(
          terraceLon, terraceLat, rayEndLon, rayEndLat,
          ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]
        );
        if (!hit) continue;
        const d = haversineMeters(terraceLon, terraceLat, hit[0], hit[1]);
        if (d < dMin) dMin = d;
      }
    }
    if (dMin === Infinity) continue;
    if (dMin === 0) continue; // avoid div-by-zero / self-touching edge noise

    const requiredHeight = dMin * Math.tan(altitudeRad);
    if (b.height >= requiredHeight && dMin < closestDist) {
      closestDist = dMin;
      closestBlocker = {
        name: b.name,
        distanceMeters: dMin,
        requiredHeightMeters: requiredHeight,
        actualHeightMeters: b.height,
      };
    }
  }

  if (closestBlocker) {
    return { status: "shade", blocker: closestBlocker, sunInfo };
  }
  return { status: "sun", blocker: null, sunInfo };
}
