import "server-only";

/** Tage in Berliner Zeit als YYYY-MM-DD (gerechnet wird in berlin.ts, das auch im Browser läuft) */
export { berlinDay as dayKey, berlinHour as berlinHourOf, berlinSlot, dayStart, shiftDay } from "./berlin";

export const isValidDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));
