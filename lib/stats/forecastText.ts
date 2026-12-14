import { shiftDay } from "../core/days";
import { utcDayFmt, utcDmFmt } from "../ui/dateFormats";

/** Tag `d` der Prognose (0 = heute) als Datum (Seite /prognose und Spielerprofil) */
export function forecastDate(day0: string, d: number, withWeekday = false): string {
  const day = shiftDay(day0, d);
  return (withWeekday ? utcDayFmt : utcDmFmt).format(new Date(`${day}T12:00:00Z`));
}
