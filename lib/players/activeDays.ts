import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import { splitByBerlinDay } from "../core/berlin";
import { loadAllSessions } from "./sessions";

/**
 * Tage mit Daten für die Tagesauswahl (components/DayPicker.tsx): je Spieler und insgesamt. Seiten bieten nur Tage an,
 * an denen es für die aktuelle Auswahl etwas gibt (ohne Spieler: irgendwer; mit Spielern: einer der Gewählten).
 */

export type DaySets = { all: string[]; by: Record<string, string[]> };

const swr = createSwrCache("players/activeDays", { maxEntries: 8 });
const TTL = 10 * 60_000;

function toSets(pairs: Iterable<[string, string]>): DaySets {
  const by = new Map<string, Set<string>>();
  const all = new Set<string>();
  for (const [p, d] of pairs) {
    (by.get(p) ?? by.set(p, new Set()).get(p)!).add(d);
    all.add(d);
  }
  return { all: [...all].sort(), by: Object.fromEntries([...by].map(([p, s]) => [p, [...s].sort()])) };
}

/** Tage, an denen ein Spieler auf dem Server war (aus den Sitzungen, über Mitternacht aufgeteilt) */
export function getOnlineDays(): Promise<DaySets> {
  return swr("online", TTL, async () => {
    const now = Date.now();
    const pairs: [string, string][] = [];
    for (const s of await loadAllSessions()) {
      const a = Date.parse(s.start), b = s.end ? Date.parse(s.end) : now;
      if (Number.isFinite(a) && Number.isFinite(b) && b > a) splitByBerlinDay(a, b, (day) => void pairs.push([s.player, day]));
    }
    return toSets(pairs);
  });
}

/** Tage mit Ereignissen dieser Arten je beteiligtem Spieler (`player`) */
export function getEventDays(types: string[]): Promise<DaySets> {
  const k = [...types].sort().join(",");
  return swr(`ev:${k}`, TTL, async () => {
    const { rows } = await (await getDb()).query<{ player: string; d: string }>(
      `SELECT DISTINCT player, to_char(at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS d FROM events WHERE type = ANY($1) AND player IS NOT NULL`,
      [types],
    );
    return toSets(rows.map((r) => [r.player, r.d] as [string, string]));
  });
}

/** Tage für die Auswahl: ohne Spieler alle, sonst die eines der Gewählten; `keep` (aktueller Tag) bleibt immer drin */
export function daysFor(sets: DaySets, players: string[], keep?: string | null): string[] {
  const out = new Set(players.length ? players.flatMap((p) => sets.by[p] ?? []) : sets.all);
  if (keep) out.add(keep);
  return [...out].sort();
}

/** Tage aus Zeitabschnitten je Paar/Spieler (z. B. Stream Together): `spans` mit den beteiligten Spielern */
export function spanDays(spans: { from: number; to: number; who: string[] }[]): DaySets {
  const pairs: [string, string][] = [];
  for (const s of spans) splitByBerlinDay(s.from, s.to, (day) => void s.who.forEach((p) => pairs.push([p, day])));
  return toSets(pairs);
}
