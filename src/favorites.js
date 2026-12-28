// Favoritställen, sparade i webbläsaren.

const STORAGE_KEY = "uteservering-sol:favorites";

let favorites = null;

function read() {
  if (favorites) return favorites;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    favorites = new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    favorites = new Set();
  }
  return favorites;
}

export const isFavorite = (id) => read().has(id);

/** @returns {boolean} om stället är favorit efteråt */
export function toggleFavorite(id) {
  const set = read();
  const now = !set.delete(id);
  if (now) set.add(id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    // Privat läge eller fullt: favoriten gäller då bara tills sidan stängs.
  }
  return now;
}
