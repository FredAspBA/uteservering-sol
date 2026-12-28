// Malmös klocka. Tid och datum i appen är alltid svensk tid, även för den
// som planerar resan från en annan tidszon.

const TZ = "Europe/Stockholm";
const parts = new Intl.DateTimeFormat("sv-SE", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Datum ("ÅÅÅÅ-MM-DD") och minuter från midnatt, i Malmö. */
export function malmoTime(date) {
  const p = Object.fromEntries(parts.formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** Motsatsen: ögonblicket då klockan i Malmö visar detta. */
export function malmoDate(day, minutes) {
  const [y, m, d] = day.split("-").map(Number);
  const asUtc = Date.UTC(y, m - 1, d, 0, minutes);
  const offsetAt = (t) => {
    const s = malmoTime(new Date(t));
    const [sy, sm, sd] = s.day.split("-").map(Number);
    return Date.UTC(sy, sm - 1, sd, 0, s.minutes) - t;
  };
  // Andra varvet rättar till timmarna runt sommartidsskiftet.
  const guess = asUtc - offsetAt(asUtc);
  return new Date(asUtc - offsetAt(guess));
}

export function addDays(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 0 = måndag … 6 = söndag. */
export function weekday(day) {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** 930 → "15:30". Minuter efter midnatt nästa dygn fungerar också. */
export function hhmm(minutes) {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** 130 → "2 h 10 min" */
export function duration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function formatDay(day, options = { weekday: "long", day: "numeric", month: "long" }) {
  return new Intl.DateTimeFormat("sv-SE", { ...options, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}
