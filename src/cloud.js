// Delad data i Firebase Realtime Database, via dess REST-gränssnitt.
// Sol-appen gör två saker: läser taggningslistan en gång och skickar röster.
// Det räcker med fetch(), så Firebase-SDK:t (~150 kB) laddas inte här.
// taggning.html synkar live och använder fortfarande SDK:t.
//
// Inget här får stoppa appen: vid fel fungerar allt utom den delade datan.

import { firebaseConfig } from "./firebase-config.js";

const url = (node) => (firebaseConfig ? `${firebaseConfig.databaseURL}/${node}.json` : null);

/**
 * @returns {Promise<Record<string, {alcohol?: string, outdoor?: string, exclude?: boolean}>>}
 *   nyckel = ställets id med "_" i stället för "/"
 */
export async function fetchTagging() {
  if (!url("tagging")) return {};
  try {
    const res = await fetch(url("tagging"), { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) ?? {};
  } catch (err) {
    console.warn("Kunde inte hämta taggningslistan:", err);
    return {};
  }
}

/** Skickar en röst. Den lokala loggen i votes.js har redan sparat den. */
export async function pushVote(entry) {
  if (!url("votes")) return;
  try {
    const res = await fetch(url("votes"), { method: "POST", body: JSON.stringify(entry), keepalive: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    console.warn("Kunde inte skicka svaret till den delade loggen:", err);
  }
}
