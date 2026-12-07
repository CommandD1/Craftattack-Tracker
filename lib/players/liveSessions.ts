import "server-only";
import { getDb } from "../core/db";
import { ensureLoaded, getState } from "../core/store";
import type { StoredSession } from "./sessions";
import type { TrackerEvent } from "../core/types";
import { cached } from "../stats/analyticsCache";

/* ============================================================ Streams als Sessions */

/** Live-Phasen aller Spieler aus Stream-an/aus-Ereignissen (laufende Streams: end = null). */
export async function getLiveSessions(): Promise<StoredSession[]> {
  await ensureLoaded();
  const db = await getDb();
  const rows = (
    await db.query<{ player: string; at: Date; type: string; meta: TrackerEvent["meta"] | null }>(
      `SELECT player, at, type, meta FROM events WHERE type IN ('stream_start', 'stream_end') AND player IS NOT NULL ORDER BY at ASC, id ASC`,
    )
  ).rows;
  const open = new Map<string, string>();
  const out: StoredSession[] = [];
  for (const r of rows) {
    const at = new Date(r.at).toISOString();
    if (r.type === "stream_end") {
      const secs = Number(r.meta?.streamSeconds ?? 0);
      const start = open.get(r.player) ?? new Date(Date.parse(at) - secs * 1000).toISOString();
      out.push({ player: r.player, start, end: at });
      open.delete(r.player);
    } else open.set(r.player, at);
  }
  const state = await getState();
  for (const [player, start] of open) {
    const p = state.players[player];
    out.push({ player, start, end: p?.live ? null : (p?.lastSeen ?? start) });
  }
  for (const p of Object.values(state.players)) {
    if (p.live && p.liveSince && !out.some((s) => s.player === p.id && s.end === null)) out.push({ player: p.id, start: p.liveSince, end: null });
  }
  return out;
}

/** Erster Zeitpunkt, ab dem es Daten gibt */
export async function firstDataAt(): Promise<number | null> {
  return cached("firstAt", 300_000, async () => {
    await ensureLoaded();
    const db = await getDb();
    const r = (await db.query<{ at: Date | null }>(`SELECT min(at) AS at FROM history`)).rows[0];
    return r?.at ? new Date(r.at).getTime() : null;
  });
}
