import "server-only";
import { getDb } from "../core/db";
import { processShared } from "../core/processShared";
import { fetchChannelInfo, fetchSchedule, userIds } from "./twitch";

/**
 * Stream-Tags, Sprache, „ab 18“ (aus derselben Helix-Antwort wie der Live-Status) und Kanal-Infos der Live-Kanäle
 * (bezahlte Werbung, Inhaltswarnungen; ein Aufruf je Poll für alle). Nur Änderungen je Spieler (`twitch_stream_tags`);
 * der letzte Stand bleibt im Speicher und wird nach einem Neustart aus der Tabelle gelesen.
 * Dazu der Streamplan aller Spieler-Kanäle alle 6 Stunden (`twitch_schedule`).
 */
export interface StreamMeta {
  player: string;
  /** Twitch-ID des Kanals (für die Kanal-Infos) */
  userId?: string;
  tags: string[];
  language: string | null;
  mature: boolean | null;
}
type Row = Omit<StreamMeta, "player" | "userId"> & { branded: boolean | null; labels: string[] | null };

const SCHEDULE_EVERY_MS = 6 * 3600_000;
const key = (m: Row) => JSON.stringify([[...m.tags].sort(), m.language, m.mature, m.branded, m.labels ? [...m.labels].sort() : null]);
const M = processShared("twitch/streamMeta", () => ({ last: null as Map<string, string> | null, busy: false, schedAt: null as number | null, schedBusy: false }));

export async function recordStreamMeta(list: StreamMeta[], at: number) {
  const m = M;
  if (m.busy || !list.length) return;
  m.busy = true;
  try {
    const db = await getDb();
    if (!m.last) {
      const r = await db.query<Row & { player: string }>(
        `SELECT DISTINCT ON (player) player, tags, language, mature, branded, labels FROM twitch_stream_tags ORDER BY player, at DESC`,
      );
      m.last = new Map(r.rows.map((x) => [x.player, key(x)]));
    }
    const info = await fetchChannelInfo(list.flatMap((x) => (x.userId ? [x.userId] : []))).catch((err: unknown) => {
      console.warn("[stream-meta] Kanal-Infos nicht geladen:", err instanceof Error ? err.message : err);
      return null;
    });
    // Ohne Kanal-Infos nicht speichern (sonst je Ausfall eine Zeile mit NULL); der nächste Poll holt es nach
    if (!info) return;
    const rows = list.map((x) => {
      const c = x.userId ? info?.get(x.userId) : undefined;
      return { player: x.player, tags: x.tags, language: x.language, mature: x.mature, branded: c ? c.branded : null, labels: c ? c.labels : null };
    });
    const changed = rows.filter((x) => m.last!.get(x.player) !== key(x));
    if (!changed.length) return;
    await db.query(
      `INSERT INTO twitch_stream_tags (player, at, tags, language, mature, branded, labels)
         SELECT p, $1, coalesce((SELECT array_agg(t) FROM jsonb_array_elements_text(tg) t), '{}'), l, mt, br,
           CASE WHEN lb IS NULL OR lb = 'null'::jsonb THEN NULL ELSE coalesce((SELECT array_agg(t) FROM jsonb_array_elements_text(lb) t), '{}') END
           FROM unnest($2::text[], $3::jsonb[], $4::text[], $5::boolean[], $6::boolean[], $7::jsonb[]) AS x(p, tg, l, mt, br, lb)
       ON CONFLICT DO NOTHING`,
      [
        new Date(at),
        changed.map((x) => x.player),
        changed.map((x) => JSON.stringify(x.tags)),
        changed.map((x) => x.language),
        changed.map((x) => x.mature),
        changed.map((x) => x.branded),
        changed.map((x) => JSON.stringify(x.labels)),
      ],
    );
    for (const x of changed) m.last.set(x.player, key(x));
  } finally {
    m.busy = false;
  }
}

/** Streamplan aller Spieler-Kanäle (Spieler-ID → Login), höchstens alle 6 Stunden; ein Aufruf je Kanal */
export async function recordSchedules(logins: Map<string, string>, at: number) {
  const m = M;
  if (m.schedBusy || !logins.size) return;
  m.schedBusy = true;
  try {
    const db = await getDb();
    if (m.schedAt === null) {
      const r = await db.query<{ t: Date | null }>(`SELECT max(last_seen) AS t FROM twitch_schedule`);
      m.schedAt = r.rows[0]?.t?.getTime() ?? 0;
    }
    if (at - m.schedAt < SCHEDULE_EVERY_MS) return;
    m.schedAt = at;
    const ids = await userIds([...logins.values()]);
    let n = 0;
    for (const [player, login] of logins) {
      const id = ids.get(login.toLowerCase());
      if (!id) continue;
      const s = await fetchSchedule(id).catch(() => null);
      if (!s) continue;
      const segs = [...s.segments];
      if (s.vacation) segs.push({ id: "urlaub", start: s.vacation.start, end: s.vacation.end, title: "Urlaub", category: null, recurring: false, canceled: false });
      for (const x of segs) {
        await db.query(
          `INSERT INTO twitch_schedule (player, segment_id, start_at, end_at, title, category, recurring, canceled, first_seen, last_seen)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
           ON CONFLICT (player, segment_id, start_at) DO UPDATE SET end_at = EXCLUDED.end_at, title = EXCLUDED.title, category = EXCLUDED.category,
             recurring = EXCLUDED.recurring, canceled = EXCLUDED.canceled, last_seen = EXCLUDED.last_seen`,
          [player, x.id, new Date(x.start), x.end ? new Date(x.end) : null, x.title, x.category, x.recurring, x.canceled, new Date(at)],
        );
        n++;
      }
    }
    console.log(`[stream-meta] Streamplan: ${n} Termine aus ${ids.size} Kanälen`);
  } finally {
    m.schedBusy = false;
  }
}
