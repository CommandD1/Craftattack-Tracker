import "server-only";
import { isoDayFmt } from "../ui/dateFormats";
import { processShared } from "./processShared";

/** Tage in Berliner Zeit als YYYY-MM-DD */

/* ============================================================ Tage (Europe/Berlin) */

const partsFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", weekday: "short", hourCycle: "h23" });

/* Berlin liegt immer volle Stunden neben UTC: Tag und Stunde hängen nur von der UTC-Stunde ab. Intl ist langsam
   (Seitenaufbau rechnet zehntausende Zeitpunkte um), deshalb je Stunde einmal rechnen. Begrenzt: ~6 Jahre Stunden. */
const byHour = processShared("core/days:byHour", () => new Map<number, { day: string; hour: number }>());
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hourCycle: "h23" });
function berlinAt(ms: number) {
  const h = Math.floor(ms / 3600_000);
  let v = byHour.get(h);
  if (!v) {
    const d = new Date(h * 3600_000);
    v = { day: isoDayFmt.format(d), hour: Number(hourFmt.format(d)) % 24 };
    if (byHour.size >= 50_000) byHour.clear();
    byHour.set(h, v);
  }
  return v;
}

/** Kalendertag (YYYY-MM-DD) in Berliner Zeit */
export const dayKey = (ms: number) => berlinAt(ms).day;
/** Stunde 0–23 in Berliner Zeit */
export const berlinHourOf = (ms: number) => berlinAt(ms).hour;

/** Mitternacht (Berlin) eines Tages als Millisekunden – robust gegen Sommer-/Winterzeit */
export function dayStart(day: string): number {
  let t = Date.parse(`${day}T00:00:00Z`) - 2 * 3600_000; // Startschätzung (MESZ)
  for (let i = 0; i < 3; i++) {
    const hour = Number(partsFmt.formatToParts(new Date(t)).find((p) => p.type === "hour")?.value ?? 0);
    const key = dayKey(t);
    if (key === day && hour === 0) return t;
    // Korrigieren: Stunden-Differenz zurückrechnen
    const dayDiff = key < day ? 1 : key > day ? -1 : 0;
    t += dayDiff * 86400_000 - hour * 3600_000;
  }
  return t;
}

export function shiftDay(day: string, days: number): string {
  return dayKey(dayStart(day) + 12 * 3600_000 + days * 86400_000);
}

export const isValidDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));

/** Berliner Wochentag (0 = Montag) und Stunde eines Zeitpunkts */
export function berlinSlot(ms: number): { dow: number; hour: number } {
  const parts = partsFmt.formatToParts(new Date(ms));
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(wd);
  return { dow: dow < 0 ? 0 : dow, hour: hour % 24 };
}
