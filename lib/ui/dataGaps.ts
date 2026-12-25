/**
 * Datenlücken in Verläufen: Zeiten, in denen der Tracker nichts aufzeichnete (lib/players/sessions.ts getTrackerGaps).
 * Nur sie sind Lücken – ein Streamer, der offline ist, hat 0 Zuschauer. Reine Funktionen, für Server und Browser.
 */
export interface DataGap {
  from: number;
  to: number;
}

/** Neben einer Lücke zählt erst ab so viel Zeit ein eigener Abschnitt */
const MIN_SPAN = 5 * 60_000;

export const gapAt = (gaps: DataGap[], t: number): DataGap | null => gaps.find((g) => t > g.from && t < g.to) ?? null;

/** Liegt der Abstand zwischen zwei Messpunkten überwiegend in einer Datenlücke? */
export function mostlyGap(gaps: DataGap[], a: number, b: number): boolean {
  let sum = 0;
  for (const g of gaps) sum += Math.max(0, Math.min(b, g.to) - Math.max(a, g.from));
  return b > a && sum >= (b - a) / 2;
}

/**
 * Zeitpunkte, an denen ein Verlauf zwischen den Messungen a und b auf 0 steht (offline), ohne die Datenlücken darin:
 * dort ist unbekannt, ob jemand live war.
 */
export function offlineZeros(a: number, b: number, gaps: DataGap[], edge = 60_000): number[] {
  const out: number[] = [];
  const span = (x: number, y: number) => {
    if (y - x >= MIN_SPAN) out.push(x === a ? x + edge : x, y === b ? y - edge : y);
  };
  let at = a;
  for (const g of gaps) {
    if (g.to <= at || g.from >= b) continue;
    span(at, Math.max(at, g.from));
    at = Math.min(b, g.to);
  }
  span(at, b);
  return out;
}
