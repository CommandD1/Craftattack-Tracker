import "server-only";
import { getDb } from "../core/db";
import { processShared } from "../core/processShared";

/**
 * Stream-Tags, Sprache und „ab 18“ der Spieler-Streams (aus derselben Helix-Antwort wie der Live-Status, kein
 * zusätzlicher Aufruf). Nur Änderungen je Spieler (`twitch_stream_tags`); der letzte Stand bleibt im Speicher und wird
 * nach einem Neustart aus der Tabelle gelesen.
 */
export interface StreamMeta {
  player: string;
  tags: string[];
  language: string | null;
  mature: boolean | null;
}

const key = (m: Omit<StreamMeta, "player">) => JSON.stringify([[...m.tags].sort(), m.language, m.mature]);
const M = processShared("twitch/streamMeta", () => ({ last: null as Map<string, string> | null, busy: false }));

export async function recordStreamMeta(list: StreamMeta[], at: number) {
  const m = M;
  if (m.busy || !list.length) return;
  m.busy = true;
  try {
    const db = await getDb();
    if (!m.last) {
      const r = await db.query<{ player: string; tags: string[]; language: string | null; mature: boolean | null }>(
        `SELECT DISTINCT ON (player) player, tags, language, mature FROM twitch_stream_tags ORDER BY player, at DESC`,
      );
      m.last = new Map(r.rows.map((x) => [x.player, key(x)]));
    }
    const changed = list.filter((x) => m.last!.get(x.player) !== key(x));
    if (!changed.length) return;
    await db.query(
      `INSERT INTO twitch_stream_tags (player, at, tags, language, mature)
         SELECT p, $1, coalesce((SELECT array_agg(t) FROM jsonb_array_elements_text(tg) t), '{}'), l, mt
           FROM unnest($2::text[], $3::jsonb[], $4::text[], $5::boolean[]) AS x(p, tg, l, mt)
       ON CONFLICT DO NOTHING`,
      [new Date(at), changed.map((x) => x.player), changed.map((x) => JSON.stringify(x.tags)), changed.map((x) => x.language), changed.map((x) => x.mature)],
    );
    for (const x of changed) m.last.set(x.player, key(x));
  } finally {
    m.busy = false;
  }
}
