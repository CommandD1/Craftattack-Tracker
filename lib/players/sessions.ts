import "server-only";
import { getDb } from "../core/db";
import type { TrackerEvent } from "../core/types";
import { ensureLoaded, g } from "../core/store";
import { iso } from "../core/storeRows";
import { cached } from "../core/statsCache";

/* ---------- Sessions aller Spieler (aus Join/Leave-Ereignissen) ---------- */

export interface StoredSession {
  player: string;
  start: string;
  end: string | null;
}

/**
 * Baut aus allen Join/Leave-Ereignissen in der DB die Sessions aller Spieler.
 * Laufende Sessions (Spieler gerade online) haben `end = null`.
 */
/** Sessions aller Spieler direkt aus der DB (ohne Zwischenspeicher, auch außerhalb von Anfragen nutzbar). */
export async function loadAllSessions(): Promise<StoredSession[]> {
  await ensureLoaded();
  const db = await getDb();
  const rows = (
    await db.query<{ player: string; at: Date; type: string; meta: TrackerEvent["meta"] | null }>(
      `SELECT player, at, type, meta FROM events
        WHERE type IN ('join', 'first_join', 'leave') AND player IS NOT NULL
        ORDER BY at ASC, id ASC`,
    )
  ).rows;
  const open = new Map<string, string>();
  const out: StoredSession[] = [];
  for (const r of rows) {
    const at = iso(r.at)!;
    if (r.type === "leave") {
      const secs = Number(r.meta?.sessionSeconds ?? 0);
      const start = open.get(r.player) ?? new Date(Date.parse(at) - secs * 1000).toISOString();
      out.push({ player: r.player, start, end: at });
      open.delete(r.player);
    } else {
      open.set(r.player, at);
    }
  }
  const players = g().state?.players ?? {};
  for (const [player, start] of open) {
    const p = players[player];
    // Nur wirklich noch laufende Sessions bleiben offen; sonst Ende unbekannt → beim letzten Gesehen-Zeitpunkt
    out.push({ player, start, end: p?.online ? null : (p?.lastSeen ?? start) });
  }
  // Spieler, die beim Tracker-Start schon online waren (kein Join-Ereignis), über sessionStart ergänzen
  for (const p of Object.values(players)) {
    if (p.online && p.sessionStart && !out.some((s) => s.player === p.id && s.end === null)) {
      out.push({ player: p.id, start: p.sessionStart, end: null });
    }
  }
  return out;
}

/** Sessions aller Spieler für Seiten: 60 s zwischengespeichert, gleichzeitige Aufrufe teilen sich die Abfrage. */
export async function getAllSessions(): Promise<StoredSession[]> {
  return cached("allSessions", 60_000, loadAllSessions);
}

/**
 * Zeiten ohne Minecraft-Daten (Tracker aus, Tunnel getrennt, craftattack.one sperrt): Lücken über 15 Min. zwischen
 * zwei Ständen in `history` (sonst alle 30 s). Für den CraftAttack-Filter (lib/players/craftScope.ts), der dort auf den
 * Stream-Titel ausweicht. Wenige Dutzend Einträge.
 */
export async function getTrackerGaps(): Promise<{ from: number; to: number }[]> {
  return cached("trackerGaps", 5 * 60_000, async () => {
    const db = await getDb();
    const rows = await db.query<{ prev: Date; at: Date }>(
      `SELECT prev, at FROM (SELECT at, lag(at) OVER (ORDER BY at) AS prev FROM history) x
        WHERE prev IS NOT NULL AND at - prev > interval '15 minutes' ORDER BY at`,
    );
    // Lücke bis jetzt: kein Stand seit 15 Min.
    const last = (await db.query<{ at: Date | null }>(`SELECT max(at) AS at FROM history`)).rows[0]?.at;
    const gaps = rows.rows.map((r) => ({ from: r.prev.getTime(), to: r.at.getTime() }));
    if (last && Date.now() - last.getTime() > 15 * 60_000) gaps.push({ from: last.getTime(), to: Date.now() });
    return gaps;
  });
}
