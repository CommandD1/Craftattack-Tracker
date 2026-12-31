import { CircleDashed } from "lucide-react";

/**
 * Kleines, gedämpftes Symbol für fehlende oder unvollständige Daten (Tracker-Lücke, kein Stream …). Erklärung beim
 * Überfahren oder Fokussieren (data-tip), für Screenreader als Text. Bewusst unauffällig.
 */
export function GapMark({ text }: { text: string }) {
  return (
    <span className="gapmark" tabIndex={0} data-tip={text} aria-label={text} role="img">
      <CircleDashed width={12} height={12} strokeWidth={2.5} aria-hidden="true" />
    </span>
  );
}

/** Minuten ohne Daten je Berliner Tag (JJJJ-MM-TT) aus Lücken [von, bis] in ms */
export function gapMinutesByDay(gaps: { from: number; to: number }[]): Record<string, number> {
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
  const out: Record<string, number> = {};
  // in Minutenschritten (alle Lücken zusammen nur einige tausend Minuten)
  for (const g of gaps)
    for (let t = g.from; t < g.to; t += 60_000) {
      const day = fmt.format(t);
      out[day] = (out[day] ?? 0) + Math.min(1, (g.to - t) / 60_000);
    }
  return out;
}

/** „2 Std 13 Min ohne Tracker-Daten – Werte zu niedrig“; `what` ersetzt den Teil nach dem Strich */
export const gapText = (minutes: number, what = "Werte zu niedrig") =>
  `${minutes >= 60 ? `${Math.floor(minutes / 60)} Std ${Math.round(minutes % 60)} Min` : `${Math.round(minutes)} Min`} ohne Tracker-Daten – ${what}`;
