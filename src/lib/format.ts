const TZ = "Europe/Madrid";
const timeFmt = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ });
const dayFmt = new Intl.DateTimeFormat("es-ES", { weekday: "short", day: "numeric", month: "short", timeZone: TZ });
const dayKey = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: TZ });

export const hhmm = (d: string | Date) => timeFmt.format(new Date(d));
export const madridDay = (d: string | Date = new Date()) => dayKey.format(new Date(d));

/** "14:05", "ayer 14:05" o "lun 6 oct 14:05". */
export function when(d: string | Date) {
  const date = new Date(d);
  const today = madridDay();
  const day = madridDay(date);
  if (day === today) return hhmm(date);
  const y = new Date(Date.now() - 86_400_000);
  if (day === madridDay(y)) return `ayer ${hhmm(date)}`;
  return `${dayFmt.format(date)} ${hhmm(date)}`;
}

/** "hace 5 s", "hace 3 min", "hace 2 h". */
export function ago(d: string | Date, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(d).getTime()) / 1000));
  if (s < 60) return `hace ${s} s`;
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `el ${when(d)}`;
}
