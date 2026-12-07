/** Alle Datums- und Uhrzeitformate an einer Stelle (ohne `server-only`, läuft auch im Browser) */

/** 07.12., 14:30 */
export const dmTimeFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/** 14:30 */
export const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/** 14 */
export const hourFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Berlin" });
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
