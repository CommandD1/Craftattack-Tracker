import "server-only";
import { getDb } from "../core/db";
import { dayStart } from "../core/days";
import { getEvents, getState } from "../core/store";
import type { TrackerEvent } from "../core/types";
import { deleteEvents, deleteEventsById, insertPastEvents, updateEventMeta } from "../events/eventStore";
import { getPrefixHistory } from "../players/prefixHistory";

/**
 * Präfix-Wechsel im Ingame-Chat (lib/players/prefixHistory.ts) als Ereignisse `prefix_change`, ID
 * `prefix-<Spieler>-<Tag>`. Zeitpunkt: erste Lesung des neuen Präfixes in einem Twitch-VOD (Start des VODs + Sekunde);
 * ohne VOD 12 Uhr am Tag mit `meta.dayOnly`. Läuft im Tracker alle 30 Min, sobald Daten oder Standards neu sind; was
 * wegfällt (Standards geändert), wird zurückgenommen.
 */

const SYNC_MS = 30 * 60_000;
const TYPE = "prefix_change";

async function buildEvents(): Promise<TrackerEvent[] | null> {
  const h = await getPrefixHistory();
  if (!h) return null;
  const { players } = await getState();
  const want = Object.entries(h.players).flatMap(([player, list]) => (players[player] ? list.slice(1).map((s, i) => ({ player, s, prev: list[i] })) : []));
  const vodIds = [...new Set(want.flatMap((w) => (w.s.vod ? [w.s.vod[0]] : [])))];
  const db = await getDb();
  const starts = new Map(
    vodIds.length ? (await db.query<{ id: string; created_at: Date }>(`SELECT id, created_at FROM twitch_vods WHERE id = ANY($1)`, [vodIds])).rows.map((r) => [r.id, r.created_at.getTime()]) : [],
  );
  const text = (id: string | null) => (id ? (h.styles[id]?.text ?? null) : null);
  return want.map(({ player, s, prev }) => {
    const p = players[player];
    const vod = s.vod;
    const start = vod ? starts.get(vod[0]) : undefined;
    const at = start !== undefined && vod ? start + vod[1] * 1000 : dayStart(s.from) + 12 * 3600_000;
    const vodUrl = vod ? `https://www.twitch.tv/videos/${vod[0]}?t=${Math.floor(vod[1] / 3600)}h${Math.floor((vod[1] % 3600) / 60)}m${vod[1] % 60}s` : null;
    return {
      id: `prefix-${player}-${s.from}`,
      at: new Date(at).toISOString(),
      type: TYPE,
      player,
      playerName: p.name,
      uuid: p.uuid,
      where: "server",
      meta: {
        prefix: s.prefix,
        prefixText: text(s.prefix),
        prefixColor: s.prefix ? (h.styles[s.prefix]?.color ?? null) : null,
        fromPrefix: prev.prefix,
        fromText: text(prev.prefix),
        fromColor: prev.prefix ? (h.styles[prev.prefix]?.color ?? null) : null,
        ...(vodUrl ? { vodUrl } : {}),
        ...(start === undefined ? { dayOnly: true } : {}),
        source: "chat-scan",
      },
    } satisfies TrackerEvent;
  });
}

async function syncPrefixes() {
  const events = await buildEvents();
  if (!events) return null;
  const have = new Map((await getEvents()).filter((e) => e.type === TYPE).map((e) => [e.id, e]));
  // Zeitpunkt geändert (VOD-Start inzwischen bekannt): neu anlegen, updateEventMeta ändert nur meta
  const moved = events.filter((e) => have.has(e.id) && have.get(e.id)!.at !== e.at).map((e) => e.id);
  if (moved.length) {
    await deleteEventsById(moved);
    for (const id of moved) have.delete(id);
  }
  let changed = 0;
  for (const e of events) {
    const old = have.get(e.id);
    if (!old) continue;
    const meta = e.meta ?? {};
    const gone = Object.fromEntries(Object.keys(old.meta ?? {}).filter((k) => !(k in meta)).map((k) => [k, null]));
    if (JSON.stringify({ ...old.meta, ...gone, ...meta }) === JSON.stringify(old.meta)) continue;
    await updateEventMeta(old, { ...gone, ...meta });
    changed++;
  }
  const added = await insertPastEvents(events.filter((e) => !have.has(e.id)));
  const removed = await deleteEvents([TYPE], events.map((e) => e.id));
  return { added, changed, removed, total: events.length };
}

/** Tracker: Präfix-Wechsel übernehmen (beim Start nach 7 Min, dann alle 30 Min; getPrefixHistory merkt sich den Stand der Dateien) */
export function startPrefixSync() {
  const gl = globalThis as typeof globalThis & { __acPrefix?: boolean };
  if (gl.__acPrefix) return;
  gl.__acPrefix = true;
  let last: unknown = null;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const h = await getPrefixHistory();
      if (!h || h === last) return;
      const r = await syncPrefixes();
      last = h;
      if (r) console.log(`[praefixe] ${r.total} Präfix-Wechsel · ${r.added} neu · ${r.changed} geändert · ${r.removed} entfernt`);
    } catch (err) {
      console.warn("[praefixe] Abgleich fehlgeschlagen:", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 7 * 60_000).unref();
  setInterval(run, SYNC_MS).unref();
}
