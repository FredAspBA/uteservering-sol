// "Stämmer det?" – svaren loggas i webbläsaren och skickas till den delade
// loggen. Varje rad bär med sig vad appen påstod, så att man i efterhand kan
// se var beräkningen har fel.

import { pushVote } from "./cloud.js";

const STORAGE_KEY = "uteservering-sol:votes-log";
const SAME_VISIT_MS = 30 * 60 * 1000;

let log = null;

function readLog() {
  if (log) return log;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    log = Array.isArray(parsed) ? parsed : [];
  } catch {
    log = [];
  }
  return log;
}

function writeLog(entries) {
  log = entries;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Privat läge eller fullt: svaret gäller då bara tills sidan stängs.
  }
}

/** Svaret för samma ställe under samma besök (inom en halvtimme), om det finns. */
function findRecent(terraceId, viewedAt) {
  const t = Date.parse(viewedAt);
  return readLog().findLast((e) => e.terraceId === terraceId && Math.abs(Date.parse(e.viewedAt) - t) < SAME_VISIT_MS);
}

/** @returns {"up"|"down"|null} */
export function getVote(terraceId, viewedAt) {
  return findRecent(terraceId, viewedAt)?.verdict ?? null;
}

/**
 * Loggar ett svar. Samma svar en gång till tar bort det lokalt; den delade
 * loggen är avsiktligt bara tilläggbar.
 * @param {{status, altitudeDeg, bearingDeg, blockerName, distanceMeters}} prediction
 * @returns {"up"|"down"|null}
 */
export function recordVote(terraceId, terraceName, viewedAt, prediction, verdict) {
  const existing = findRecent(terraceId, viewedAt);
  const rest = readLog().filter((e) => e !== existing);
  if (existing?.verdict === verdict) {
    writeLog(rest);
    return null;
  }
  const entry = { terraceId, terraceName, viewedAt, votedAt: new Date().toISOString(), prediction, verdict };
  writeLog([...rest, entry]);
  pushVote(entry);
  return verdict;
}

export const voteCount = () => readLog().length;
export const clearVotes = () => writeLog([]);
export const exportVotes = () => JSON.stringify(readLog(), null, 2);
