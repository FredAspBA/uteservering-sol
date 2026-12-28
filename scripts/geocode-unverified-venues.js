// Fas 5, del B: geocodes the Malmö stad register places that have an
// outdoor-seating permit, serve the general public, and don't exist in
// OSM at all — building on del A's data (see scripts/fetch-serving-
// permits.js and scripts/fetch-serving-permit-details.js). Writes
// data/unverified-venues.geojson, in the same Feature shape as
// terraces.geojson, so scripts/lib/city.js can merge it in unchanged. Never
// touches terraces.geojson itself — that file stays purely OSM-derived.
//
// Caveat found while building this (worth knowing before trusting the
// output): Sweden's OSM address-point coverage is sparse — Nominatim
// usually can't resolve a specific house number here, only the street it
// sits on (verified live against several addresses; no addr:interpolation
// ways either). So most geocoded points land "somewhere on the right
// street", not at the exact building. Good enough to get a venue on the
// map and sun-checkable, not good enough to claim precision — the app
// must present these as approximate, not equivalent to an OSM-sourced
// point.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { toMeters } from "../src/geo.js";
import { inArea } from "./lib/area.js";
import { loadBasemap, readJson } from "./lib/city.js";
import { namedPlaces } from "./lib/named-places.js";
import { matchNearby } from "./lib/register-match.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, "..", "data");
const cachePath = join(dataDir, "geocode-forward-cache.json");

const MAX_OFF_STREET_M = 150;

const USER_AGENT = "uteservering-sol/1.0 (personal hobby project)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadCache() {
  try {
    return JSON.parse(await readFile(cachePath, "utf8"));
  } catch {
    return {};
  }
}

// Forward-geocodes one address via Nominatim's structured search,
// respecting its 1 req/sec usage policy (caller sleeps between calls).
// Returns {lat, lon}, or null if nothing matched. Throws on network and HTTP
// errors, so that a bad day at Nominatim isn't cached as "no such address".
async function geocode(address) {
  const url =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&street=${encodeURIComponent(address)}` +
    `&city=Malm%C3%B6&country=Sweden&limit=1`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const results = await res.json();
  return results.length ? { lat: Number(results[0].lat), lon: Number(results[0].lon) } : null;
}

async function loadCandidates() {
  const permits = JSON.parse(await readFile(join(dataDir, "serving-permits.json"), "utf8"));
  const details = JSON.parse(await readFile(join(dataDir, "serving-permit-details.json"), "utf8"));
  const permitsById = new Map(permits.map((p) => [p.registerId, p]));

  // scripts/fetch-serving-permit-details.js now fetches detail pages for
  // EVERY register row (matched to an OSM place or not — see its own
  // comment, that widening feeds a different feature, the "Malmö stad: har
  // uteservering" tagging-list hint). This script must still only geocode
  // the UNMATCHED ones — a matched place already has a real OSM position,
  // geocoding it too would draw a second, approximate marker right on top
  // of the real one. Hence the explicit matchedOsmId check below, which
  // used to be implicit (details.json only ever contained unmatched rows).
  //
  // The three independent gates, all required: not already an OSM place,
  // has an outdoor-seating permit, serves the general public (not just
  // closed events), AND actually holds an alcohol permit of some type
  // (true for all of them in practice — this register is specifically an
  // alcohol-serving register — but checked explicitly rather than assumed).
  return details
    .filter((d) => !permitsById.get(d.registerId)?.matchedOsmId)
    .filter((d) => d.uteservering && d.allmanheten)
    .map((d) => ({ ...d, hasAlcoholPermit: permitsById.get(d.registerId)?.hasAlcoholPermit }))
    .filter((d) => d.hasAlcoholPermit);
}

/**
 * Sätter `sameAs` på registerställen som visar sig ligga intill ett
 * OSM-ställe med nästan samma namn. De ligger kvar i filen, så att deras
 * tillstånd kan föras över till OSM-stället, men visas inte som egna ställen.
 */
const addressOf = (p) => [p["addr:street"], p["addr:housenumber"]].filter(Boolean).join(" ");

async function markDuplicates(features) {
  const permits = JSON.parse(await readFile(join(dataDir, "serving-permits.json"), "utf8"));
  const alreadyMatched = new Set(permits.map((p) => p.matchedOsmId).filter(Boolean));
  const osm = JSON.parse(await readFile(join(dataDir, "terraces.geojson"), "utf8")).features;
  const place = (f, address) => {
    const [x, y] = toMeters(...f.geometry.coordinates);
    return { id: f.id, name: f.properties.name, address, x, y };
  };
  const matches = matchNearby(
    features.map((f) => place(f, f.properties.registerAddress)),
    osm.filter((f) => f.properties.name && !alreadyMatched.has(f.id)).map((f) => place(f, addressOf(f.properties)))
  );
  for (const f of features) if (matches.has(f.id)) f.properties.sameAs = matches.get(f.id);
  return matches.size;
}

async function main() {
  const candidates = await loadCandidates();
  console.log(`${candidates.length} kandidater att geokoda ...`);

  const cache = await loadCache();
  const distanceToAddress = namedPlaces(loadBasemap(await readJson("basemap.geojson")));
  const outside = [];
  const misplaced = [];
  const features = [];
  let cached = 0;
  let geocoded = 0;
  let failed = 0;

  for (const [i, c] of candidates.entries()) {
    let coords = cache[c.registerId];
    if (coords === undefined) {
      try {
        coords = await geocode(c.address);
        cache[c.registerId] = coords; // cache misses too (null), so a
        // permanently-ungeocodable address isn't retried every run.
        geocoded++;
      } catch (err) {
        console.warn(`  ${c.name}: ${err.message}, försöker igen nästa gång`);
      }
      await sleep(1100); // stay under Nominatim's 1 req/sec
    } else {
      cached++;
    }

    if (!coords) {
      failed++;
      continue;
    }

    // Registret gäller hela kommunen, appen bara staden. Och Nominatim kan
    // svara med en gata som heter likadant i en annan ort. Utan husen runt
    // omkring ser ett sådant ställe ut att ha sol hela dagen.
    if (!inArea(coords.lon, coords.lat)) {
      outside.push(c.name);
      continue;
    }
    const offStreet = distanceToAddress(c.address, ...toMeters(coords.lon, coords.lat));
    if (offStreet !== null && offStreet > MAX_OFF_STREET_M) {
      misplaced.push(`${c.name} (${Math.round(offStreet)} m från ${c.address})`);
      continue;
    }

    features.push({
      type: "Feature",
      id: `malmo-register/${c.registerId}`,
      properties: {
        name: c.name,
        alcohol: "yes", // confirmed by the register's own permit, not a guess
        verified: false, // NOT from OSM — see popup treatment in app.js
        registerId: c.registerId,
        registerAddress: c.address,
      },
      geometry: { type: "Point", coordinates: [coords.lon, coords.lat] },
    });

    if ((i + 1) % 50 === 0) console.log(`  ${i + 1}/${candidates.length} ...`);
  }

  const duplicates = await markDuplicates(features);

  await writeFile(cachePath, JSON.stringify(cache, null, 2) + "\n");
  await writeFile(
    join(dataDir, "unverified-venues.geojson"),
    JSON.stringify({ type: "FeatureCollection", features }, null, 2) + "\n"
  );

  console.log(`\n${features.length} geokodade och skrivna (${cached} från cache, ${geocoded} nya, ${failed} misslyckades).`);
  console.log(`${outside.length} ligger utanför området: ${outside.join(", ")}`);
  console.log(`${misplaced.length} hamnade långt från sin gata: ${misplaced.join(", ")}`);
  console.log(`${duplicates} av dem finns redan i OSM under nästan samma namn (sameAs).`);
  console.log(`Skrev data/unverified-venues.geojson.`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
