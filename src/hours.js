// Öppettider: sju listor (måndag först) med [öppnar, stänger] i minuter.

/**
 * @param {number[][][]|null|undefined} hours
 * @param {number} day - 0 = måndag
 * @returns {{open: boolean, until?: number, opens?: number} | null} null = okänt
 */
export function openAt(hours, day, minutes) {
  if (!hours) return null;
  // Gårdagens pass kan sträcka sig över midnatt.
  for (const [a, b] of hours[(day + 6) % 7]) if (b > 1440 && minutes < b - 1440) return { open: true, until: b - 1440 };
  for (const [a, b] of hours[day]) if (minutes >= a && minutes < b) return { open: true, until: b };
  const later = hours[day].map(([a]) => a).filter((a) => a > minutes);
  return later.length ? { open: false, opens: Math.min(...later) } : { open: false };
}
