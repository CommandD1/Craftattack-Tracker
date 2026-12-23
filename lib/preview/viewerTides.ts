import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";

/**
 * Zuschauer-Gezeiten (/vorschau/<key>/gezeiten): Zuschauer aller CraftAttack-Streams über die Staffel, je Streamer eine
 * Schicht. Gezählt wird nur, wer auf dem Server UND live war (player_history: online, viewers). Erst je 5 Minuten
 * gemittelt (der Tracker misst jeden Spieler etwa alle 5 Minuten), dann je Stunde: Summe / 12 = mittlere gleichzeitige
 * Zuschauer der Stunde. Alle Streamer, dünn besetzt (nur Stunden mit Zuschauern); welche Schichten einzeln gezeigt
 * werden, entscheidet die Seite je Ausschnitt. Dazu Raids zwischen Spielern.
 */
const HOUR = 3600_000;

export interface Tides {
  /** Beginn der ersten Stunde (ms) */
  start: number;
  hours: number;
  /** je Streamer: Spieler-ID, Zuschauerstunden, Stunden mit Zuschauern als Paare [Stunde, Wert] hintereinander */
  layers: { id: string; total: number; s: number[] }[];
  /** [Zeit ms, von, nach, Zuschauer] */
  raids: [number, string, string, number][];
}

const swr = createSwrCache("preview/viewerTides", { maxEntries: 1, idleMs: 2 * 3600_000 });

export function getViewerTides(): Promise<Tides | null> {
  return swr("tides", 30 * 60_000, async () => {
    const db = await getDb();
    const [rows, raids] = await Promise.all([
      db.query<{ player: string; h: number; v: number }>(
        `SELECT player, floor(b / 12)::int AS h, sum(v) / 12 AS v FROM (
           SELECT player, floor(extract(epoch FROM at) / 300)::bigint AS b, avg(viewers) AS v FROM player_history
            WHERE online AND viewers IS NOT NULL GROUP BY 1, 2
         ) s GROUP BY 1, 2`,
      ),
      db.query<{ at: Date; player: string; value: number | null; target: string }>(
        `SELECT at, player, value, meta->>'raidTargetPlayerId' AS target FROM events
          WHERE type = 'raid' AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL AND meta->>'raidTargetPlayerId' <> player ORDER BY at`,
      ),
    ]);
    if (!rows.rows.length) return null;
    const h0 = Math.min(...rows.rows.map((r) => r.h)), h1 = Math.max(...rows.rows.map((r) => r.h));
    const hours = h1 - h0 + 1;
    const per = new Map<string, Float64Array>();
    for (const r of rows.rows) (per.get(r.player) ?? per.set(r.player, new Float64Array(hours)).get(r.player)!)[r.h - h0] += Number(r.v);
    const layers = [...per]
      .map(([id, v]) => {
        const s: number[] = [];
        v.forEach((x, h) => {
          if (x >= 0.5) s.push(h, Math.round(x));
        });
        return { id, total: Math.round(v.reduce((a, b) => a + b, 0)), s };
      })
      .filter((l) => l.s.length)
      .sort((a, b) => b.total - a.total);
    const start = h0 * HOUR;
    return {
      start,
      hours,
      layers,
      raids: raids.rows.filter((r) => r.at.getTime() >= start).map((r) => [r.at.getTime(), r.player, r.target, r.value ?? 0] as [number, string, string, number]),
    };
  });
}
