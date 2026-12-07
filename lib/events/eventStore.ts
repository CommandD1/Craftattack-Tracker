import "server-only";
import { getDb, type Db } from "../core/db";
import { ESTIMATE } from "../core/estimateMode";
import type { DeathFeedItem, EventType, FeedItem, TrackerEvent } from "../core/types";
import { MAX_BACKFILLS, ensureLoaded, g, trimEvents } from "../core/store";
import { type Backfill, insertRows, toDate } from "../core/storeRows";

/** Ereignisse schreiben, ändern und löschen (Datenbank und Stand im Speicher) */

/** Speichert Ereignisse; bereits vorhandene IDs werden übersprungen. Liefert die IDs, die neu dazukamen. */
export async function appendEvents(events: TrackerEvent[]): Promise<Set<string>> {
  if (events.length === 0) return new Set();
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  const inserted = await insertRows(
    db,
    "events",
    ["id", "at", "type", "player", "player_name", "uuid", `"where"`, "delta", "value", "meta"],
    events.map((e) => [
      e.id, toDate(e.at), e.type, e.player ?? null, e.playerName ?? null, e.uuid ?? null,
      e.where, e.delta ?? null, e.value ?? null, e.meta ? JSON.stringify(e.meta) : null,
    ]),
    "ON CONFLICT (id) DO NOTHING",
    "id",
  );
  const insertedIds = new Set(inserted.map((row) => row.id));
  // Nur wirklich neue Ereignisse in den Speicher, sonst stünden erneut gelieferte Feed-Einträge doppelt darin
  store.events.push(...events.filter((e) => insertedIds.has(e.id)));
  store.events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
  store.events = trimEvents(store.events);
  return insertedIds;
}

export async function appendFeedItems(items: { id: string; item: FeedItem }[]) {
  if (items.length === 0) return;
  await ensureLoaded();
  const db = await getDb();
  await insertRows(
    db,
    "feed_items",
    ["id", "at", "type", "player", "data"],
    items.map(({ id, item }) => [
      id,
      toDate(item.at),
      item.type,
      item.type === "death" ? item.victim.id : item.player.id,
      JSON.stringify(item),
    ]),
    "ON CONFLICT (id) DO NOTHING",
  );
}

/** Todesnachricht und Mörder aus einem Feed-Eintrag (/api/feed oder `events` von /api/player) */
export function deathFeedMeta(item: DeathFeedItem): Record<string, string | null> {
  return {
    deathMessage: item.message,
    feedAt: item.at,
    victimMinecraft: item.victim.minecraft,
    victimTwitch: item.victim.twitch,
    killerId: item.killer?.id ?? null,
    killerName: item.killer?.name ?? null,
    killerUuid: item.killer?.uuid ?? null,
    killerMinecraft: item.killer?.minecraft ?? null,
    killerTwitch: item.killer?.twitch ?? null,
  };
}

/**
 * Ergänzt vom Tracker gezählte Tode (Zähler-Anstieg, ohne Ursache) um Nachricht und Mörder aus dem Feed:
 * nächstgelegener Tod desselben Spielers, höchstens 2 Min vor bis 15 Min nach dem Feed-Zeitpunkt.
 * Schon ergänzte Tode werden übersprungen, damit derselbe Eintrag bei jedem Poll keinen Schreibzugriff auslöst.
 */
export async function enrichDeathEvents(items: DeathFeedItem[]) {
  if (items.length === 0) return;
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  const victims = new Set(items.map((item) => item.victim.id));
  const deathsOf = new Map<string, TrackerEvent[]>();
  for (const e of store.events) {
    if (e.type !== "death" || !e.player || !victims.has(e.player)) continue;
    (deathsOf.get(e.player) ?? deathsOf.set(e.player, []).get(e.player)!).push(e);
  }
  const usedEventIds = new Set<string>();

  for (const item of items) {
    const candidates = deathsOf.get(item.victim.id) ?? [];
    if (candidates.some((candidate) => candidate.meta?.feedAt === item.at)) continue;
    const feedAt = Date.parse(item.at);
    // Der Zähler steigt erst, wenn die Einzelstatistik neu abgefragt wird (bis zu 15 Min Cache): der vom
    // Tracker gezählte Tod liegt daher meist nach dem echten Zeitpunkt, kaum davor
    const event = candidates
      .filter((candidate) => !usedEventIds.has(candidate.id) && !candidate.meta?.feedAt)
      .map((candidate) => ({ candidate, offset: Date.parse(candidate.at) - feedAt }))
      .filter(({ offset }) => offset >= -2 * 60_000 && offset <= 15 * 60_000)
      .sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset))[0]?.candidate;
    if (!event) continue;

    usedEventIds.add(event.id);
    const meta = { ...event.meta, ...deathFeedMeta(item) };
    await db.query(`UPDATE events SET meta = COALESCE(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1`, [
      event.id,
      JSON.stringify(meta),
    ]);
    event.meta = meta;
  }
}

/** Speichert ein von einer Live-Quelle geliefertes Ereignis und aktualisiert den Ereigniszähler. */
export async function appendLiveEvent(event: TrackerEvent): Promise<boolean> {
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  if (!(await insertEventRow(db, event))) return false;
  store.events.push(event);
  store.events = trimEvents(store.events);
  if (store.state) store.state.eventCount += 1;
  return true;
}

/** Erhöht das minutenweise Twitch-Abo-Ereignis atomar und aktualisiert den aktuellen Feed-Eintrag. */
export async function incrementLiveSubscriptionEvent(event: TrackerEvent): Promise<void> {
  if (event.type !== "subscription" || !event.value || event.value < 1 || event.meta?.serverOnline !== true) {
    throw new Error("Ungültiges Twitch-Abo-Ereignis.");
  }
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  const result = await db.query<{ value: number; delta: number; inserted: boolean }>(
    `INSERT INTO events (id, at, type, player, player_name, uuid, "where", delta, value, meta)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9)
     ON CONFLICT (id) DO UPDATE SET
       delta = COALESCE(events.delta, 0) + EXCLUDED.delta,
       value = COALESCE(events.value, 0) + EXCLUDED.value
     RETURNING value, delta, (xmax = 0) AS inserted`,
    [
      event.id,
      toDate(event.at),
      event.type,
      event.player ?? null,
      event.playerName ?? null,
      event.uuid ?? null,
      event.where,
      event.value,
      event.meta ? JSON.stringify(event.meta) : null,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error("Twitch-Abo-Ereignis konnte nicht gespeichert werden.");

  const existing = store.events.find((item) => item.id === event.id);
  if (existing) {
    existing.value = Number(row.value);
    existing.delta = Number(row.delta);
  } else {
    event.value = Number(row.value);
    event.delta = Number(row.delta);
    store.events.push(event);
    store.events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
    store.events = trimEvents(store.events);
  }
  if (row.inserted && store.state) store.state.eventCount += 1;
}

/** Fügt ein Ereignis in die DB ein; false, wenn es die ID schon gab. */
async function insertEventRow(db: Db, e: TrackerEvent): Promise<boolean> {
  const r = await db.query(
    `INSERT INTO events (id, at, type, player, player_name, uuid, "where", delta, value, meta)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [
      e.id,
      toDate(e.at),
      e.type,
      e.player ?? null,
      e.playerName ?? null,
      e.uuid ?? null,
      e.where,
      e.delta ?? null,
      e.value ?? null,
      e.meta ? JSON.stringify(e.meta) : null,
    ],
  );
  return r.rows.length > 0;
}

/**
 * Trägt rückwirkend erzeugte Ereignisse (Zeitpunkt in der Vergangenheit) ein. Über ihre feste ID sind sie
 * idempotent; neu eingefügte werden im Speicher zeitlich einsortiert. Liefert die Zahl der neuen Ereignisse.
 */
export async function insertPastEvents(events: TrackerEvent[]): Promise<number> {
  if (events.length === 0) return 0;
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  const inserted = await insertRows(
    db,
    "events",
    ["id", "at", "type", "player", "player_name", "uuid", `"where"`, "delta", "value", "meta"],
    events.map((e) => [
      e.id, toDate(e.at), e.type, e.player ?? null, e.playerName ?? null, e.uuid ?? null,
      e.where, e.delta ?? null, e.value ?? null, e.meta ? JSON.stringify(e.meta) : null,
    ]),
    "ON CONFLICT (id) DO NOTHING",
    "id",
  );
  const addedById = new Map(events.map((event) => [event.id, event]));
  const addedEvents = inserted.flatMap(({ id }) => {
    const event = addedById.get(id);
    return event ? [event] : [];
  });
  const added = addedEvents.length;
  store.events.push(...addedEvents);
  if (added > 0) {
    store.events.sort((x, y) => Date.parse(x.at) - Date.parse(y.at) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    store.events = trimEvents(store.events);
    if (store.state) store.state.eventCount += added;
    // Die Website liest laufend nur die letzten Stunden nach; ältere Nachträge (YouTube, Clips, Follower-Schübe)
    // meldet der Tracker hier, damit sie sie gezielt nachlädt statt erst beim vollständigen Neuladen
    const entry: Backfill = {
      at: new Date().toISOString(),
      from: new Date(Math.min(...addedEvents.map((e) => Date.parse(e.at)))).toISOString(),
      types: [...new Set(addedEvents.map((e) => e.type))],
    };
    await db
      .query(
        `UPDATE tracker_meta SET backfills = (
           SELECT jsonb_agg(x ORDER BY x->>'at') FROM (
             SELECT x FROM jsonb_array_elements(COALESCE(backfills, '[]'::jsonb) || jsonb_build_array($1::jsonb)) x
             ORDER BY x->>'at' DESC LIMIT $2) s)
         WHERE id = 1`,
        [JSON.stringify(entry), MAX_BACKFILLS],
      )
      .catch((err: unknown) => console.warn("[store] Nachtrag nicht vermerkt:", err instanceof Error ? err.message : err));
  }
  return added;
}

/** Entfernt alle rückwirkend nachgetragenen Ereignisse (meta.backfilled) aus DB und Speicher, z. B. vor einem Neuaufbau. */
export async function deleteBackfilledEvents(): Promise<number> {
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  const gone = (await db.query<{ id: string }>(`DELETE FROM events WHERE meta->>'backfilled' = 'true' RETURNING id`)).rows.length;
  if (gone > 0) {
    store.events = store.events.filter((e) => e.meta?.backfilled !== true);
    if (store.state) store.state.eventCount = Math.max(0, store.state.eventCount - gone);
  }
  return gone;
}

/** Löscht alle Ereignisse der genannten Typen außer den IDs in `keep` – in DB und Speicher. */
export async function deleteEvents(types: string[], keep: string[] = []): Promise<number> {
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  const ids = (
    await db.query<{ id: string }>(`DELETE FROM events WHERE type = ANY($1::text[]) AND NOT (id = ANY($2::text[])) RETURNING id`, [types, keep])
  ).rows.map((r) => r.id);
  if (ids.length > 0) {
    const gone = new Set(ids);
    store.events = store.events.filter((e) => !gone.has(e.id));
    if (store.state) store.state.eventCount = Math.max(0, store.state.eventCount - ids.length);
  }
  return ids.length;
}

/** Ändert die Art einzelner Ereignisse in DB und Speicher (z. B. „Neu“ ↔ Join, siehe lib/tracker/backfill.ts). */
export async function setEventTypes(changes: { id: string; type: EventType }[]): Promise<number> {
  if (changes.length === 0) return 0;
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  const done = await db.query<{ id: string }>(
    `UPDATE events e SET type = c.type FROM unnest($1::text[], $2::text[]) AS c(id, type) WHERE e.id = c.id RETURNING e.id`,
    [changes.map((c) => c.id), changes.map((c) => c.type)],
  );
  const typeOf = new Map(changes.map((c) => [c.id, c.type]));
  for (const e of store.events) {
    const t = typeOf.get(e.id);
    if (t) e.type = t;
  }
  return done.rows.length;
}

/** Entfernt einzelne Ereignisse (z. B. Doppelte, siehe lib/tracker/eventDedupe.ts) aus DB und Speicher. */
export async function deleteEventsById(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  let gone: string[] = [];
  for (let i = 0; i < ids.length; i += 1000) {
    gone = gone.concat((await db.query<{ id: string }>(`DELETE FROM events WHERE id = ANY($1::text[]) RETURNING id`, [ids.slice(i, i + 1000)])).rows.map((r) => r.id));
  }
  if (gone.length > 0) {
    const set = new Set(gone);
    store.events = store.events.filter((e) => !set.has(e.id));
    if (store.state) store.state.eventCount = Math.max(0, store.state.eventCount - gone.length);
  }
  return gone.length;
}

/** Ordnet ein bisher spielerloses Ereignis (z. B. unbekannter Tod) nachträglich einem Spieler zu – in DB und Speicher. */
export async function assignEventPlayer(id: string, p: { id: string; name: string; uuid: string }, patch: NonNullable<TrackerEvent["meta"]>) {
  await ensureLoaded();
  const db = await getDb();
  await db.query(
    `UPDATE events SET player = $2, player_name = $3, uuid = $4, value = NULL,
            meta = (COALESCE(meta, '{}'::jsonb) - 'unknown') || $5::jsonb WHERE id = $1`,
    [id, p.id, p.name, p.uuid, JSON.stringify(patch)],
  );
  const e = g().events.find((x) => x.id === id);
  if (e) {
    e.player = p.id;
    e.playerName = p.name;
    e.uuid = p.uuid;
    delete e.value;
    const meta = { ...(e.meta ?? {}), ...patch };
    delete meta.unknown;
    e.meta = meta;
  }
}

/** Ergänzt `meta` eines Ereignisses (im Speicher und in der DB), z. B. um einen VOD-Link. */
export async function updateEventMeta(e: TrackerEvent, patch: NonNullable<TrackerEvent["meta"]>) {
  e.meta = { ...(e.meta ?? {}), ...patch };
  // Schätzung liest nur Sichten; der Link bleibt dort nur im Speicher
  if (ESTIMATE) return;
  const db = await getDb();
  await db.query(`UPDATE events SET meta = COALESCE(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1`, [e.id, JSON.stringify(patch)]);
}
