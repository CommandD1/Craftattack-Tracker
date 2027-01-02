/** Alle Datums- und Uhrzeitformate an einer Stelle (ohne `server-only`, läuft auch im Browser) */

/** 07.12., 14:30 */
export const dmTimeFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/** 14:30 */
export const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/** Mo., 7. Dez., 14:30 */
export const dayTimeFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/** Mo., 07.12., 14:30 */
export const dayDmTimeFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/** 7. Dez., 14:30 */
export const dMonTimeFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/** Montag, 7. Dezember */
export const dayLongFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" });
/** Mo., 7. Dez. */
export const dayShortFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Berlin" });
/** Mo., 07.12. */
export const dayDmFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
/** 7. Dezember */
export const dMonthFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", timeZone: "Europe/Berlin" });
/** 07.12. */
export const dmFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
/** 7.12. */
export const dmShortFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "Europe/Berlin" });
/** 7.12. für Kalendertage (YYYY-MM-DD, mittags UTC) */
export const utcDmFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "UTC" });
/** Mo., 7.12. für Kalendertage */
export const utcDayFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" });
/** Mo., 07.12. für Kalendertage */
export const utcDayDmFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
/** Mo., 7. Dezember für Kalendertage */
export const utcDayLongFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });
/** 2026-12-07, Kalendertag in Berlin */
export const isoDayFmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
/** Wochentag und Stunde, mit formatToParts() */
export const weekdayHourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", hourCycle: "h23" });
/** Montag zuerst */
export const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
/** 14 (de-DE ergäbe „14 Uhr“ und ließe sich nicht umrechnen); zum Rechnen berlinHour() aus lib/core/berlin.ts */
export const hourNumFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Berlin" });
/** 14:30:05 */
export const clockSecFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "Europe/Berlin" });
/** 07.12., 14:30:05 */
export const dmTimeSecFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Berlin" });
/** 7.12., 14:30 */
export const dmShortTimeFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/** Mo., 7.12. */
export const dayDmShortFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: "Europe/Berlin" });
/** Mo., 7.12., 14:30 */
export const dayDmShortTimeFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/** 7. Dez. */
export const dMonFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "Europe/Berlin" });
/** Montag, 7. Dezember um 14:30:05 */
export const dayLongTimeSecFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Berlin" });
/** Montag, 7. Dezember 2026 */
export const dayLongYearFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" });
/** Mo., 7. Dezember 2026 */
export const dayMonthYearFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" });
/** 07.12.26, 14:30 */
export const stampFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
/** 2026-12-07 14:30, auch mit formatToParts() */
export const isoMinuteFmt = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Berlin" });
/** 7. Dez. für Kalendertage */
export const utcDMonFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "UTC" });
/** Dez. 26 für Kalendertage */
export const utcMonFmt = new Intl.DateTimeFormat("de-DE", { month: "short", year: "2-digit", timeZone: "UTC" });
/** Dezember 2026 für Kalendertage */
export const utcMonthFmt = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
