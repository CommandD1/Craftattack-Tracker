import "server-only";
import { getDb } from "./db";
import { runsTracker } from "./mode";
import { ESTIMATE } from "./estimateMode";
import type { TrackerEvent, TrackerState } from "./types";
import { type EventRow, type HistoryRow, type MetaRow, type PlayerRow, insertRows, iso, rowToEvent, rowToPlayer, rowToPoint, toDate } from "./storeRows";
import { processShared } from "@/lib/core/processShared";

const MAX_EVENTS_IN_MEMORY = 20000;
/**
 * Seltene Ereignisarten bleiben unabhängig von MAX_EVENTS_IN_MEMORY für die ganze Staffel im Speicher (zusammen
 * gut 10.000). Sonst verdrängen die häufigen Zähler-Ereignisse (Strecke, Blöcke, Abos …) nach zwei Tagen alle Tode
 * aus der Ereignisliste, und ältere Tode und Streams bekommen keinen VOD-Link mehr.
 */
const KEEP_IN_MEMORY = new Set<TrackerEvent["type"]>([
  "death",
  "raid",
  "achievement",
  "milestone",
  "rank",
  "record",
  "first_join",
  "diamonds",
  "totemsUsed",
  "stream_start",
  "stream_end",
  "shared_chat_start",
  "shared_chat_end",
  "chat",
  "cheer",
  "clip",
  "youtube_video",
  "youtube_short",
  "youtube_stream_start",
  "youtube_stream_end",
  "voice_session",
  "voice_first",
  "prefix_change",
  "blocksPlaced",
  "damageTaken",
  "raidsWon",
  "itemsCrafted",
  "itemsEnchanted",
  "tradedWithVillagers",
  "animalsKilled",
  "animalsBred",
  "fishCaught",
  "bellsRung",
  "server_online",
  "server_offline",
  "tracker_start",
]);

/** Bleibt für die ganze Staffel im Speicher: seltene Arten und Join/Leave, die aus dem Ingame-Chat nachgetragen wurden (gut 80) */
const keepInMemory = (e: TrackerEvent) => KEEP_IN_MEMORY.has(e.type) || e.meta?.source === "chat";

/** Kürzt die (chronologisch sortierte) Liste auf die letzten MAX_EVENTS_IN_MEMORY, seltene Arten bleiben alle */
export function trimEvents(events: TrackerEvent[]): TrackerEvent[] {
  if (events.length <= MAX_EVENTS_IN_MEMORY) return events;
  const cut = events.length - MAX_EVENTS_IN_MEMORY;
  return events.filter((e, i) => i >= cut || keepInMemory(e));
}
const MAX_HISTORY_POINTS = 2880; // 24 h bei 30 s
const MIN_VISIBLE_SUBSCRIPTION_COUNT = 10;

type Globals = typeof globalThis & {
  __acTracker?: {
    state: TrackerState | null;
    events: TrackerEvent[];
    loaded: Promise<void> | null;
    /** Anzahl History-Punkte, die bereits in der DB liegen */
    historySaved: number;
  };
};

export function g() {
  const gl = globalThis as Globals;
  if (!gl.__acTracker) gl.__acTracker = { state: null, events: [], loaded: null, historySaved: 0 };
  return gl.__acTracker;
}

function freshState(): TrackerState {
  return {
    startedAt: new Date().toISOString(),
    lastPoll: null,
    lastOk: null,
    lastError: null,
    polls: 0,
    serverOnline: null,
    latest: null,
    latestFeed: null,
    players: {},
    history: [],
    eventCount: 0,
    records: { peakOnline: null, peakViewers: null, peakLive: null },
    pendingDeaths: 0,
    pendingSince: null,
    pendingCandidates: [],
  };
}
/** So viele Nachträge merkt sich der Tracker; fehlen der Website ältere, lädt sie vollständig neu */
export const MAX_BACKFILLS = 30;

/* ---------- Laden ---------- */

function applyMeta(state: TrackerState, meta: MetaRow) {
  state.startedAt = iso(meta.started_at)!;
  state.lastPoll = iso(meta.last_poll);
  state.lastOk = iso(meta.last_ok);
  state.lastError = meta.last_error;
  state.polls = meta.polls;
  state.serverOnline = meta.server_online;
  state.latest = meta.latest;
  state.latestFeed = Array.isArray(meta.latest_feed) ? meta.latest_feed : null;
  state.eventCount = meta.event_count;
  if (meta.records) state.records = { ...state.records, ...meta.records };
  state.pendingDeaths = meta.pending_deaths ?? 0;
  state.pendingSince = iso(meta.pending_since);
  state.pendingCandidates = Array.isArray(meta.pending_candidates) ? meta.pending_candidates : [];
}

async function loadFromDb() {
  const store = g();
  const db = await getDb();

  const meta = (await db.query<MetaRow>(`SELECT * FROM tracker_meta WHERE id = 1`)).rows[0];
  const state = freshState();
  if (meta) applyMeta(state, meta);

  const players = (await db.query<PlayerRow>(`SELECT * FROM players`)).rows;
  for (const r of players) state.players[r.id] = rowToPlayer(r);

  const hist = (
    await db.query<HistoryRow>(`SELECT * FROM history ORDER BY at DESC LIMIT $1`, [MAX_HISTORY_POINTS])
  ).rows;
  state.history = hist.reverse().map(rowToPoint);
  store.historySaved = state.history.length;

  // Altes Sammel-Ereignis „afk_farm“ (bis 11.10.2026) in die heutigen Start-Ereignisse je Art überführen;
  // das passende Ende trägt der Nachtrag (lib/tracker/backfill.ts) aus dem Spielerverlauf nach.
  if (!ESTIMATE) {
    await db.query(
      `UPDATE events SET type = CASE WHEN meta->>'kind' = 'blocks' THEN 'afk_blocks_start' ELSE 'afk_mobs_start' END
        WHERE type = 'afk_farm'`,
    );
  }

  // Die letzten MAX_EVENTS_IN_MEMORY Ereignisse plus alle älteren der seltenen Arten und die aus dem Chat nachgetragenen
  // Join/Leave aus Tracker-Lücken (keepInMemory)
  const events = (
    await db.query<EventRow>(
      `SELECT * FROM (SELECT * FROM events ORDER BY at DESC, id DESC LIMIT $1) recent
       UNION
       SELECT * FROM events WHERE type = ANY($2) OR meta->>'source' = 'chat'
       ORDER BY at, id`,
      [MAX_EVENTS_IN_MEMORY, [...KEEP_IN_MEMORY]],
    )
  ).rows;
  store.events = events.map(rowToEvent);

  const total = (await db.query<{ n: number | string }>(`SELECT count(*)::int AS n FROM events`)).rows[0];
  state.eventCount = Math.max(state.eventCount, Number(total?.n ?? 0));

  store.state = state;
}

export async function ensureLoaded() {
  const store = g();
  if (!store.loaded) {
    // Schlägt das erste Laden fehl (DB nicht erreichbar), beim nächsten Aufruf neu versuchen statt den Fehler zu behalten
    store.loaded = loadFromDb().catch((err: unknown) => {
      store.loaded = null;
      throw err;
    });
    refreshedAt.full = refreshedAt.light = Date.now();
  }
  await store.loaded;
  // Nur Website (TRACKER_MODE=web): Ein anderer Prozess schreibt die Daten. Den Stand im Speicher regelmäßig
  // aus der DB nachziehen; die Anfrage wartet nicht darauf, sie bekommt den aktuellen Stand im Speicher.
  if (!runsTracker()) maybeRefreshFromDb();
}

/* ---------- Nur Website: Stand aus der DB nachziehen ---------- */

/** Leichter Abgleich höchstens so oft (nur bei Anfragen, eine ruhige Seite fragt die DB nicht ab) */
const WEB_REFRESH_MS = 30_000;
/** Vollständiges Neuladen (fängt auch gelöschte oder umgeschriebene ältere Ereignisse) */
const WEB_FULL_RELOAD_MS = 6 * 3600_000;
/** So weit zurück werden Ereignisse beim leichten Abgleich neu gelesen: der Tracker ergänzt Ereignisse nachträglich
 * (VOD-Links, Abo-Minuten, Todesursachen) */
const WEB_EVENT_WINDOW_MS = 2 * 3600_000;
const refreshedAt = processShared("core/store:refreshedAt", () => ({ light: 0, full: 0 }));
/** Zeitpunkt des neuesten Nachtrags, den die Website schon kennt (null = noch nicht abgeglichen) */
const M = processShared("core/store", () => ({
  backfillSeen: null as string | null,
  refreshing: null as Promise<void> | null,
  eventTotal: { at: 0, n: 0 },
}));

function maybeRefreshFromDb() {
  const now = Date.now();
  if (M.refreshing || now - refreshedAt.light < WEB_REFRESH_MS) return;
  const full = now - refreshedAt.full >= WEB_FULL_RELOAD_MS;
  M.refreshing = (full ? reloadAllFromDb() : refreshRecentFromDb())
    .catch((err: unknown) => console.warn("[web] Abgleich mit der DB fehlgeschlagen:", err instanceof Error ? err.message : err))
    .finally(() => {
      refreshedAt.light = Date.now();
      if (full) refreshedAt.full = Date.now();
      M.refreshing = null;
    });
}

async function reloadAllFromDb() {
  await loadFromDb();
  // Vollständig geladen: alle bisherigen Nachträge sind dabei
  M.backfillSeen = null;
}

/**
 * Rückwirkend nachgetragene Ereignisse (älter als das Fenster des leichten Abgleichs) gezielt nachladen: nur die
 * gemeldeten Typen ab dem frühesten Zeitpunkt. Gibt false zurück, wenn Meldungen fehlen (Liste übergelaufen) –
 * dann muss vollständig neu geladen werden.
 */
async function loadBackfills(meta: MetaRow | undefined, before: Date): Promise<boolean> {
  const list = meta?.backfills ?? [];
  const newest = list.at(-1)?.at ?? null;
  // Erster Abgleich nach dem vollständigen Laden: alles davor steckt schon in der Ladung (1 Minute Sicherheit)
  if (M.backfillSeen === null) M.backfillSeen = new Date((refreshedAt.full || Date.now()) - 60_000).toISOString();
  const fresh = list.filter((b) => b.at > M.backfillSeen!);
  if (!fresh.length) return true;
  // Älteste gemerkte Meldung ist schon neuer als unser Stand und die Liste voll: dazwischen fehlt etwas
  if (list.length >= MAX_BACKFILLS && list[0].at > M.backfillSeen) return false;
  const types = [...new Set(fresh.flatMap((b) => b.types))];
  const from = new Date(Math.min(...fresh.map((b) => Date.parse(b.from))));
  const store = g();
  if (from < before) {
    const db = await getDb();
    const rows = (await db.query<EventRow>(`SELECT * FROM events WHERE type = ANY($1) AND at >= $2 AND at < $3 ORDER BY at, id`, [types, from, before])).rows;
    const have = new Set(store.events.map((e) => e.id));
    const added = rows.filter((r) => !have.has(r.id)).map(rowToEvent);
    if (added.length) {
      store.events = trimEvents(
        [...store.events, ...added].sort((x, y) => Date.parse(x.at) - Date.parse(y.at) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)),
      );
      console.log(`[web] ${added.length} nachgetragene Ereignisse geladen (${types.join(", ")})`);
    }
  }
  M.backfillSeen = newest ?? M.backfillSeen;
  return true;
}


async function refreshRecentFromDb() {
  const store = g();
  const state = store.state;
  if (!state) return;
  const db = await getDb();
  const lastHistoryAt = state.history.length ? state.history[state.history.length - 1].at : null;
  const lastEventAt = store.events.length ? Date.parse(store.events[store.events.length - 1].at) : 0;
  const since = new Date(Math.max(0, lastEventAt - WEB_EVENT_WINDOW_MS));
  const [meta, players, hist, events, total] = await Promise.all([
    db.query<MetaRow>(`SELECT * FROM tracker_meta WHERE id = 1`).then((r) => r.rows[0]),
    db.query<PlayerRow>(`SELECT * FROM players`).then((r) => r.rows),
    db.query<HistoryRow>(`SELECT * FROM history WHERE at > $1 ORDER BY at`, [lastHistoryAt ? new Date(lastHistoryAt) : new Date(0)]).then((r) => r.rows),
    db.query<EventRow>(`SELECT * FROM events WHERE at >= $1 ORDER BY at, id`, [since]).then((r) => r.rows),
    // Alle Ereignisse zählen liest die ganze Tabelle (~140 ms): nur alle 10 Minuten, dazwischen zählt der Tracker
    // (tracker_meta.event_count) und der letzte gezählte Stand gilt als Untergrenze
    Date.now() - M.eventTotal.at > 10 * 60_000
      ? db.query<{ n: number | string }>(`SELECT count(*)::int AS n FROM events`).then((r) => {
          M.eventTotal = { at: Date.now(), n: Number(r.rows[0]?.n ?? 0) };
          return M.eventTotal;
        })
      : M.eventTotal,
  ]);
  if (meta) applyMeta(state, meta);
  const nextPlayers: TrackerState["players"] = {};
  for (const r of players) nextPlayers[r.id] = rowToPlayer(r);
  state.players = nextPlayers;
  if (hist.length) {
    state.history = [...state.history, ...hist.map(rowToPoint)].slice(-MAX_HISTORY_POINTS);
    store.historySaved = state.history.length;
  }
  // Ereignisse im Zeitfenster ersetzen (neue und nachträglich geänderte), ältere bleiben
  const cutoff = since.getTime();
  const keep = store.events.filter((e) => Date.parse(e.at) < cutoff);
  store.events = trimEvents([...keep, ...events.map(rowToEvent)]);
  state.eventCount = Math.max(state.eventCount, Number(total?.n ?? 0));
  // Ältere Nachträge des Trackers (YouTube, Clips, Follower-Schübe …); fehlen Meldungen, beim nächsten Mal alles neu laden
  if (!(await loadBackfills(meta, since))) refreshedAt.full = 0;
}

export async function getState(): Promise<TrackerState> {
  await ensureLoaded();
  const state = g().state!;
  // Felder, die nach einem Update neu dazugekommen sind, bei altem In-Memory-Zustand nachziehen
  state.records ??= { peakOnline: null, peakViewers: null, peakLive: null };
  for (const p of Object.values(state.players)) {
    p.longestSession ??= 0;
    p.ranks ??= {};
    p.detail ??= null;
    p.twitchLogin ??= p.live?.login ?? null;
    p.followers ??= null;
    p.followersAt ??= null;
    p.followersOnlineAtSample ??= false;
    p.followersOnServer ??= 0;
    p.followersOnLiveStream ??= 0;
    p.followersLiveAtSample ??= null;
    p.followersAtLiveStart ??= null;
    p.livePeakViewers ??= 0;
  }
  return state;
}

/* Gefilterte Liste je Stand wiederverwenden: Der Filter lief bei jedem Seitenaufbau über alle Ereignisse, und alles
   Weitere (VOD-Links, Chat-Links) konnte so nichts zwischenspeichern. Neu bei neuer Liste, anderer Länge oder nach 30 s
   (Metadaten wie serverOnline ändern sich an Ort und Stelle). Aufrufer ändern die Liste nicht. */
const eventsMemo = processShared("core/store:eventsMemo", () => ({ src: null as TrackerEvent[] | null, len: -1, at: 0, out: [] as TrackerEvent[] }));

export async function getEvents(): Promise<TrackerEvent[]> {
  await ensureLoaded();
  const src = g().events;
  const m = eventsMemo;
  if (m.src === src && m.len === src.length && Date.now() - m.at < 30_000) return m.out;
  m.out = filterVisible(src);
  m.src = src;
  m.len = src.length;
  m.at = Date.now();
  return m.out;
}

function filterVisible(events: TrackerEvent[]): TrackerEvent[] {
  return events.filter(
    (event) =>
      event.type === "subscription_gift"
        ? event.meta?.serverOnline === true
        : event.type !== "subscription" ||
          (event.meta?.serverOnline === true && (event.value ?? 0) >= MIN_VISIBLE_SUBSCRIPTION_COUNT),
  );
}

/* ---------- Speichern ---------- */

export async function saveState(state: TrackerState, { savePlayers = true }: { savePlayers?: boolean } = {}) {
  await ensureLoaded();
  const store = g();
  const db = await getDb();

  if (state.history.length > MAX_HISTORY_POINTS) {
    const drop = state.history.length - MAX_HISTORY_POINTS;
    state.history = state.history.slice(drop);
    store.historySaved = Math.max(0, store.historySaved - drop);
  }
  store.state = state;

  await db.query(
    `INSERT INTO tracker_meta (id, started_at, last_poll, last_ok, last_error, polls, server_online, latest, latest_feed, event_count, records, pending_deaths, pending_since, pending_candidates)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (id) DO UPDATE SET
       started_at = EXCLUDED.started_at, last_poll = EXCLUDED.last_poll, last_ok = EXCLUDED.last_ok,
       last_error = EXCLUDED.last_error, polls = EXCLUDED.polls, server_online = EXCLUDED.server_online,
       latest = EXCLUDED.latest, latest_feed = EXCLUDED.latest_feed, event_count = EXCLUDED.event_count, records = EXCLUDED.records,
       pending_deaths = EXCLUDED.pending_deaths, pending_since = EXCLUDED.pending_since, pending_candidates = EXCLUDED.pending_candidates`,
    [
      toDate(state.startedAt),
      toDate(state.lastPoll),
      toDate(state.lastOk),
      state.lastError,
      state.polls,
      state.serverOnline,
      state.latest ? JSON.stringify(state.latest) : null,
      state.latestFeed === null ? null : JSON.stringify(state.latestFeed),
      state.eventCount,
      JSON.stringify(state.records),
      state.pendingDeaths ?? 0,
      toDate(state.pendingSince ?? null),
      JSON.stringify(state.pendingCandidates ?? []),
    ],
  );

  if (savePlayers) {
    const players = Object.values(state.players);
    await insertRows(
      db,
      "players",
      [
        "id", "name", "uuid", "online", "live", "stats", "first_seen", "last_seen", "session_start",
        "tracked_seconds", "sessions", "live_since", "peak_viewers", "longest_session", "ranks", "twitch_login",
        "peak_viewers_on_server", "stream_on_server_seconds", "stream_off_server_seconds", "last_move_at", "afk_since",
        "afk_seconds", "afk_farm", "afk_mobs_at", "afk_blocks_at", "playtime_tracked", "afk_check", "followers",
        "followers_at", "followers_online_at_sample", "followers_on_server", "followers_on_live_stream",
        "followers_live_at_sample", "followers_at_live_start", "live_peak_viewers", "detail",
      ],
      players.map((p) => [
        p.id,
        p.name,
        p.uuid,
        p.online,
        p.live ? JSON.stringify(p.live) : null,
        JSON.stringify(p.stats),
        toDate(p.firstSeen),
        toDate(p.lastSeen),
        toDate(p.sessionStart),
        p.trackedSeconds,
        p.sessions,
        toDate(p.liveSince),
        p.peakViewers,
        p.longestSession,
        JSON.stringify(p.ranks ?? {}),
        p.twitchLogin ?? null,
        p.peakViewersOnServer,
        Math.round(p.streamOnServerSeconds),
        Math.round(p.streamOffServerSeconds),
        toDate(p.lastMoveAt ?? null),
        toDate(p.afkSince ?? null),
        Math.round(p.afkSeconds ?? 0),
        p.afkFarm ?? null,
        p.afkMobsAt ?? null,
        p.afkBlocksAt ?? null,
        p.playtimeTracked === null || p.playtimeTracked === undefined ? null : Math.round(p.playtimeTracked),
        p.afkCheck ? JSON.stringify(p.afkCheck) : null,
        p.followers,
        toDate(p.followersAt),
        p.followersOnlineAtSample,
        p.followersOnServer,
        p.followersOnLiveStream,
        p.followersLiveAtSample,
        p.followersAtLiveStart ?? null,
        p.livePeakViewers,
        p.detail ? JSON.stringify(p.detail) : null,
      ]),
      `ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, uuid = EXCLUDED.uuid, online = EXCLUDED.online, live = EXCLUDED.live,
       stats = EXCLUDED.stats, first_seen = EXCLUDED.first_seen, last_seen = EXCLUDED.last_seen,
       session_start = EXCLUDED.session_start, tracked_seconds = EXCLUDED.tracked_seconds,
       sessions = EXCLUDED.sessions, live_since = EXCLUDED.live_since, peak_viewers = EXCLUDED.peak_viewers,
       longest_session = EXCLUDED.longest_session, ranks = EXCLUDED.ranks,
       twitch_login = EXCLUDED.twitch_login, peak_viewers_on_server = EXCLUDED.peak_viewers_on_server,
       stream_on_server_seconds = EXCLUDED.stream_on_server_seconds, stream_off_server_seconds = EXCLUDED.stream_off_server_seconds,
       last_move_at = EXCLUDED.last_move_at, afk_since = EXCLUDED.afk_since, afk_seconds = EXCLUDED.afk_seconds,
       afk_farm = EXCLUDED.afk_farm, afk_mobs_at = EXCLUDED.afk_mobs_at, afk_blocks_at = EXCLUDED.afk_blocks_at,
       playtime_tracked = EXCLUDED.playtime_tracked, afk_check = EXCLUDED.afk_check,
       followers = EXCLUDED.followers, followers_at = EXCLUDED.followers_at,
       followers_online_at_sample = EXCLUDED.followers_online_at_sample, followers_on_server = EXCLUDED.followers_on_server,
       followers_on_live_stream = EXCLUDED.followers_on_live_stream, followers_live_at_sample = EXCLUDED.followers_live_at_sample,
       followers_at_live_start = EXCLUDED.followers_at_live_start, live_peak_viewers = EXCLUDED.live_peak_viewers, detail = EXCLUDED.detail`,
    );
  }

  // Verlauf: nur neue Punkte anhängen
  const fresh = state.history.slice(store.historySaved);
  await insertRows(
    db,
    "history",
    ["at", "online_count", "player_count", "live_count", "viewers", "playtime_seconds", "deaths"],
    fresh.map((h) => [toDate(h.at), h.onlineCount, h.playerCount ?? null, h.liveCount, h.viewers, h.playtimeSeconds, h.deaths]),
    "ON CONFLICT (at) DO NOTHING",
  );
  store.historySaved = state.history.length;
}
