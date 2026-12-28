// Området som appen täcker. Ställen hämtas härinnanför, och byggnader en bit
// till (se BUILDING_PADDING_METERS i hämtningsskripten).
//
// Norr: hela Västra hamnen och Nyhamnen. Öster: Kirseberg. Söder: Hyllie.
// Väster: Sibbarp. Appens data växer med ytan, så utvidga inte i onödan.

export const AREA = { south: 55.558, west: 12.895, north: 55.625, east: 13.045 };

/** Overpass ordning: syd, väst, nord, öst. */
export const AREA_BBOX = [AREA.south, AREA.west, AREA.north, AREA.east].join(",");

export const inArea = (lon, lat) => lat >= AREA.south && lat <= AREA.north && lon >= AREA.west && lon <= AREA.east;
