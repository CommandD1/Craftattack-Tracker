import { BOARD_ORDER } from "../stats/boards";
import { bigNum, boardValue, dec, num } from "../ui/format";

/** Rechnen und Anzeigen der Gruppenauswertung (Browser und Server) */

export type Basis = "kopf" | "stunde" | "summe";
export const PLAYTIME = BOARD_ORDER.indexOf("playtimeSeconds");

/** Wert einer Gruppe: `sum` = Summe der Mitglieder, `played` = ihre Spielzeit in Sekunden */
export function teamValue(sum: number, size: number, played: number, basis: Basis): number {
  if (basis === "summe") return sum;
  if (basis === "kopf") return sum / size;
  return played > 0 ? sum / (played / 3600) : 0;
}

/** Spielzeit je Spielstunde wäre immer 1: dort gilt je Kopf */
export const basisFor = (key: string, basis: Basis): Basis => (key === "playtimeSeconds" && basis === "stunde" ? "kopf" : basis);

export function showValue(key: string, v: number): string {
  if (key === "damageDealt") return `${num(v / 20)} Herzen`;
  if (key === "distance") return v >= 100_000 ? `${num(v / 1000)} km` : boardValue(key, v);
  if (key === "playtimeSeconds") return boardValue(key, v);
  return v < 10 ? dec(v, 2) : v < 100 ? dec(v, 1) : bigNum(v);
}

/** Achse: Größe einer Einheit und ihr Name */
const UNIT: Record<string, [number, string]> = { playtimeSeconds: [3600, "Std"], damageDealt: [20, "Herzen"] };

/** Runde Teilstriche von 0 bis über `max` */
export function axisTicks(key: string, max: number): { v: number; label: string }[] {
  const [size, unit] = key === "distance" ? (max >= 2000 ? [1000, "km"] : [1, "m"]) : (UNIT[key] ?? [1, ""]);
  const top = Math.max(max / size, 1e-9);
  const rough = top / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= rough)!;
  return Array.from({ length: Math.ceil(top / step - 1e-9) + 1 }, (_, i) => {
    const n = i * step;
    return { v: n * size, label: `${n < 10 ? dec(n, 3) : bigNum(n)}${unit && i ? ` ${unit}` : ""}` };
  });
}
