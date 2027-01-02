import { isoDayFmt, hourNumFmt } from "../ui/dateFormats";
import { processShared } from "./processShared";

/** Kalendertage (YYYY-MM-DD) und Stunden in Berlin, ohne `server-only`: läuft auch im Browser */
const H = 3600_000;

/* Berlin liegt immer volle Stunden neben UTC: Tag und Stunde hängen nur von der UTC-Stunde ab. Formatieren ist teuer
   (Seiten und Filter rechnen zehntausende Zeitpunkte um), deshalb je Stunde einmal. Begrenzt: ~6 Jahre Stunden. */
const byHour = processShared("core/berlin:byHour", () => new Map<number, Readonly<{ day: string; hour: number; dow: number }>>());
function berlinAt(ms: number) {
  const h = Math.floor(ms / H);
  let v = byHour.get(h);
  if (!v) {
    const day = isoDayFmt.format(h * H);
    v = { day, hour: Number(hourNumFmt.format(h * H)), dow: (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7 };
    if (byHour.size >= 50_000) byHour.clear();
    byHour.set(h, v);
  }
  return v;
}

/** Tag in Berlin als „YYYY-MM-DD“ */
export const berlinDay = (ms: number) => berlinAt(ms).day;
/** Stunde 0–23 in Berlin */
export const berlinHour = (ms: number) => berlinAt(ms).hour;

/** Mitternacht (Berlin) eines Tages als Millisekunden – robust gegen Sommer-/Winterzeit */
export function dayStart(day: string): number {
  // Um 0 Uhr UTC ist es in Berlin 1 oder 2 Uhr desselben Tages; umgestellt wird erst danach
  const utc = Date.parse(`${day}T00:00:00Z`);
  return utc - berlinHour(utc) * H;
}

export const shiftDay = (day: string, days: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + days * 24 * H).toISOString().slice(0, 10);

/** Nächste Mitternacht (Berlin) nach `ms` */
export const nextBerlinMidnight = (ms: number) => dayStart(shiftDay(berlinDay(ms), 1));

/** Zeitraum [from, to) in Stücke je Berliner Tag zerlegen */
export function splitByBerlinDay(from: number, to: number, each: (day: string, from: number, to: number) => void) {
  let a = from;
  while (a < to) {
    const next = Math.min(to, nextBerlinMidnight(a));
    each(berlinDay(a), a, next);
    a = next;
  }
}

/** Berliner Wochentag (0 = Montag), Stunde und Kalendertag eines Zeitpunkts */
export const berlinSlot = berlinAt;
