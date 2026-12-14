import { shiftDay } from "../core/days";
import { utcDayFmt, utcDmFmt } from "../ui/dateFormats";
import type { Quant } from "./forecastModel";

/** Texte zur Prognose (Seite /prognose und Spielerprofil) */

/** Tag `d` der Prognose (0 = heute) als Datum */
export function forecastDate(day0: string, d: number, withWeekday = false): string {
  const day = shiftDay(day0, d);
  return (withWeekday ? utcDayFmt : utcDmFmt).format(new Date(`${day}T12:00:00Z`));
}

/** Wahrscheinlichkeit lesbar: „sicher“, „70 %“, „unter 5 %“ */
export function chance(p: number): string {
  if (p >= 0.97) return "fast sicher";
  if (p < 0.05) return "unter 5 %";
  return `${Math.round(p * 100)} %`;
}

/** Wann etwas passiert: „ca. 18.12. (16.–24.12., 70 %)“; null = in der Prognose-Zeit unwahrscheinlich */
export function when(qt: Quant | null, day0: string): { text: string; range: string; p: number } | null {
  if (!qt || qt.p < 0.05 || qt.mid < 0) return null;
  const mid = qt.mid === 0 ? "heute" : forecastDate(day0, qt.mid, true);
  const range = qt.lo === qt.hi ? "" : `${forecastDate(day0, qt.lo)}–${forecastDate(day0, qt.hi)}`;
  return { text: qt.mid === 0 ? mid : `ca. ${mid}`, range, p: qt.p };
}
