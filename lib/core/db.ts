import "server-only";
import { runsTracker } from "./mode";
import { ESTIMATE } from "./estimateMode";

/**
 * Datenbank-Anbindung.
 * `DATABASE_URL` enthält die PostgreSQL-Verbindung.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  kind: "postgres";
}

type Globals = typeof globalThis & { __acDb?: Promise<Db> };

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required to connect to PostgreSQL.");
  }

  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString: url,
    ssl: { rejectUnauthorized: false },
    max: 5,
    // Hängende Abfragen abbrechen, statt Poller oder Chat-Verarbeitung für immer zu blockieren. Die Website bekommt
    // weniger Zeit, damit teure Seitenabfragen die gemeinsame Datenbank nicht für den Tracker auslasten.
    statement_timeout: runsTracker() ? 120_000 : 45_000,
    query_timeout: runsTracker() ? 130_000 : 50_000,
    // Nicht ewig auf eine nicht erreichbare DB warten; Verbindungen über das Internet wach halten
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    keepAlive: true,
    // Schätzung: zuerst die Sichten mit gefüllten Lücken (scripts/estimate.mjs), alles andere aus den echten Tabellen
    ...(ESTIMATE ? { options: "-c search_path=approx,public" } : {}),
  });
  // Bricht eine ungenutzte Verbindung ab (z. B. Neustart der DB), meldet pg das als "error" am Pool.
  // Ohne Handler beendet Node.js deshalb den ganzen Prozess. Der Pool baut bei der nächsten Abfrage neu auf.
  pool.on("error", (err) => console.warn("[tracker] DB-Verbindung abgebrochen:", err.message));
  const db: Db = {
    kind: "postgres",
    query: async (sql, params) => {
      const r = await pool.query(sql, params as never[]);
      return { rows: r.rows as never[] };
    },
  };
  // Die Schätzung liest nur; das Schema pflegt die normale Website bzw. der Tracker
  if (!ESTIMATE) await migrate(db);
  console.log(`[tracker] Datenbank: ${db.kind}${ESTIMATE ? " (Schätzung)" : ""}`);
  return db;
}

export function getDb(): Promise<Db> {
  const gl = globalThis as Globals;
  if (!gl.__acDb) {
    // Fehlgeschlagenen Verbindungsaufbau nicht merken: sonst bliebe jede weitere Anfrage kaputt, bis der
    // Prozess neu startet, auch wenn die DB längst wieder läuft. Der nächste Aufruf versucht es erneut.
    gl.__acDb = connect().catch((err: unknown) => {
      gl.__acDb = undefined;
      throw err;
    });
  }
  return gl.__acDb;
}

async function migrate(db: Db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS tracker_meta (
      id            smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      started_at    timestamptz NOT NULL,
      last_poll     timestamptz,
      last_ok       timestamptz,
      last_error    text,
      polls         integer NOT NULL DEFAULT 0,
      server_online boolean,
      latest        jsonb,
      event_count   integer NOT NULL DEFAULT 0
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS players (
      id              text PRIMARY KEY,
      name            text NOT NULL,
      uuid            text NOT NULL DEFAULT '',
      online          boolean NOT NULL DEFAULT false,
      live            jsonb,
      stats           jsonb NOT NULL DEFAULT '{}'::jsonb,
      first_seen      timestamptz NOT NULL,
      last_seen       timestamptz NOT NULL,
      session_start   timestamptz,
      tracked_seconds integer NOT NULL DEFAULT 0,
      sessions        integer NOT NULL DEFAULT 0,
      live_since      timestamptz,
      peak_viewers    integer NOT NULL DEFAULT 0
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS events (
      id          text PRIMARY KEY,
      at          timestamptz NOT NULL,
      type        text NOT NULL,
      player      text,
      player_name text,
      uuid        text,
      "where"     text NOT NULL,
      delta       double precision,
      value       double precision,
      meta        jsonb
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS feed_items (
      id     text PRIMARY KEY,
      at     timestamptz NOT NULL,
      type   text NOT NULL,
      player text NOT NULL,
      data   jsonb NOT NULL
    )`);
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS records jsonb`);
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS latest_feed jsonb`);
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS pending_deaths integer NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS pending_since timestamptz`);
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS pending_candidates jsonb`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS longest_session integer NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS ranks jsonb`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS twitch_login text`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS peak_viewers_on_server integer NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS stream_on_server_seconds integer NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS stream_off_server_seconds integer NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS last_move_at timestamptz`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS afk_since timestamptz`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS afk_seconds integer NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS afk_farm text`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS afk_mobs_at integer`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS afk_blocks_at integer`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS afk_check jsonb`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS playtime_tracked integer`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS followers integer`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS followers_at timestamptz`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS followers_online_at_sample boolean NOT NULL DEFAULT false`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS followers_on_server integer NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS followers_on_live_stream integer NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS followers_live_at_sample text`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS followers_at_live_start integer`);
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS live_peak_viewers integer NOT NULL DEFAULT 0`);
  // Zusatzwerte aus /api/player/<id> (platzierte Blöcke, Sprünge, Top-Blöcke, …)
  await db.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS detail jsonb`);
  // Stand der einmaligen Verlaufs-Korrekturen (siehe lib/tracker/backfill.ts)
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS history_fix integer NOT NULL DEFAULT 0`);
  // Stand der AFK-Neubewertung (siehe AFK_HISTORY_VERSION in lib/tracker/backfill.ts)
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS afk_history_version integer NOT NULL DEFAULT 0`);
  // Bis wohin Ereignisse aus den Zusatzwerten angelegt sind (lib/tracker/extraEvents.ts)
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS extra_events_until timestamptz`);
  // Bis wohin Follower-Schübe aus dem Verlauf geprüft sind (lib/twitch/followerBursts.ts)
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS follower_bursts_until timestamptz`);
  // Letzte rückwirkende Nachträge (insertPastEvents): [{ at, from, types }] – die Website lädt sie gezielt nach
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS backfills jsonb`);
  // Früher ein gemeinsamer Typ „stat“ für alle Zusatzwerte, jetzt je Wert ein eigener
  await db.query(`UPDATE events SET type = meta->>'key' WHERE type = 'stat' AND meta->>'key' IS NOT NULL`);
  await db.query(`CREATE INDEX IF NOT EXISTS events_at_idx ON events (at)`);
  await db.query(`CREATE INDEX IF NOT EXISTS events_player_at_idx ON events (player, at)`);
  await db.query(`CREATE INDEX IF NOT EXISTS events_type_at_idx ON events (type, at)`);
  // Ereignisse einer Art je Spieler, größte einer Art, Zeitfenster über alle Spieler (je 11 bis 15 MB; vorher 0,2 bis 3 s je Abfrage)
  await db.query(`CREATE INDEX IF NOT EXISTS events_type_player_at_idx ON events (type, player, at)`);
  await db.query(`CREATE INDEX IF NOT EXISTS events_type_delta_idx ON events (type, delta DESC NULLS LAST) WHERE player IS NOT NULL`);
  await db.query(`CREATE INDEX IF NOT EXISTS feed_items_type_at_idx ON feed_items (type, at)`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_chat_messages (
      id           text PRIMARY KEY,
      at           timestamptz NOT NULL,
      sender_id    text NOT NULL,
      sender_name  text NOT NULL,
      channel_id   text NOT NULL,
      channel_name text NOT NULL,
      message      text NOT NULL
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_chat_messages_at_idx ON twitch_chat_messages (at DESC, id DESC)`);
  // Genaue Abo-Monate der Chatter aus badge-info (lib/twitch/chatSubMonths.ts); nicht öffentlich, nur Summen
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_chat_sub_months (
      channel_id text NOT NULL,
      user_id    text NOT NULL,
      login      text NOT NULL,
      months     integer NOT NULL,
      plan       text,
      founder    boolean NOT NULL DEFAULT false,
      first_at   timestamptz NOT NULL,
      last_at    timestamptz NOT NULL,
      PRIMARY KEY (channel_id, user_id)
    )`);
  // Weitere Live-Chat-Signale (lib/twitch/chatSignals.ts); nicht öffentlich, nur Summen
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_chat_hourly (
      channel_id  text NOT NULL,
      hour        timestamptz NOT NULL,
      on_server   boolean NOT NULL,
      live        boolean NOT NULL,
      msgs        integer NOT NULL DEFAULT 0,
      sub_msgs    integer NOT NULL DEFAULT 0,
      mod_msgs    integer NOT NULL DEFAULT 0,
      vip_msgs    integer NOT NULL DEFAULT 0,
      first_msg   integer NOT NULL DEFAULT 0,
      first_sub   integer NOT NULL DEFAULT 0,
      returners   integer NOT NULL DEFAULT 0,
      highlights  integer NOT NULL DEFAULT 0,
      powerups    integer NOT NULL DEFAULT 0,
      fo_msgs     integer NOT NULL DEFAULT 0,
      fo_sub_msgs integer NOT NULL DEFAULT 0,
      so_msgs     integer NOT NULL DEFAULT 0,
      PRIMARY KEY (channel_id, hour, on_server, live)
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_chat_paid (
      id         text PRIMARY KEY,
      at         timestamptz NOT NULL,
      channel_id text NOT NULL,
      user_id    text,
      amount     numeric NOT NULL,
      currency   text,
      level      text,
      on_server  boolean NOT NULL,
      live       boolean NOT NULL
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_watch_streaks (
      id         text PRIMARY KEY,
      at         timestamptz NOT NULL,
      channel_id text NOT NULL,
      user_id    text,
      streak     integer NOT NULL,
      on_server  boolean NOT NULL,
      live       boolean NOT NULL
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_chat_modes (
      channel_id text NOT NULL,
      at         timestamptz NOT NULL,
      mode       text NOT NULL,
      value      integer NOT NULL,
      PRIMARY KEY (channel_id, at, mode)
    )`);
  // Stream-Tags, Sprache, „ab 18“ der Spieler-Streams, nur Änderungen (lib/twitch/streamMeta.ts)
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_stream_tags (
      player   text NOT NULL,
      at       timestamptz NOT NULL,
      tags     text[] NOT NULL,
      language text,
      mature   boolean,
      PRIMARY KEY (player, at)
    )`);
  // Kanal-Infos dazu: bezahlte Werbung gekennzeichnet, Inhaltswarnungen (NULL = nicht abgefragt)
  await db.query(`ALTER TABLE twitch_stream_tags ADD COLUMN IF NOT EXISTS branded boolean`);
  await db.query(`ALTER TABLE twitch_stream_tags ADD COLUMN IF NOT EXISTS labels text[]`);
  // Streamplan der Spieler-Kanäle (lib/twitch/streamMeta.ts), alle 6 h; Termin-ID „urlaub“ = eingetragener Urlaub
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_schedule (
      player     text NOT NULL,
      segment_id text NOT NULL,
      start_at   timestamptz NOT NULL,
      end_at     timestamptz,
      title      text,
      category   text,
      recurring  boolean NOT NULL DEFAULT false,
      canceled   boolean NOT NULL DEFAULT false,
      first_seen timestamptz NOT NULL,
      last_seen  timestamptz NOT NULL,
      PRIMARY KEY (player, segment_id, start_at)
    )`);
  // Gelöschte Nachrichten im Zuschauerchat der Spieler-Kanäle (lib/twitch/chatDeletions.ts); nicht öffentlich
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_chat_deleted (
      id         text PRIMARY KEY,
      channel_id text NOT NULL,
      at         timestamptz,
      deleted_at timestamptz NOT NULL,
      kind       text NOT NULL,
      user_id    text,
      login      text,
      message    text,
      duration_s integer
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_chat_deleted_channel_idx ON twitch_chat_deleted (channel_id, deleted_at DESC)`);
  // Geteilter Chat (Stream Together): weitere Spieler, in deren Chat dieselbe Nachricht ebenfalls erschien
  await db.query(`ALTER TABLE twitch_chat_messages ADD COLUMN IF NOT EXISTS shared_with text[]`);
  // Aufräumen aus der Zeit vor der Erkennung: Im geteilten Chat wurde dieselbe Nachricht (gleicher Absender, Text
  // und Zeitstempel auf die Millisekunde) je Kanal einmal gespeichert. Daraus wird eine Zeile mit `shared_with`.
  // War der Absender selbst einer der Kanäle, schrieb er im eigenen Chat: dann zählt die Nachricht gar nicht.
  // Ohne solche Gruppen ändert sich nichts.
  await db.query(`
    WITH g AS (
      SELECT sender_id, message, at, min(id) AS keep_id, array_agg(channel_id) AS chans
        FROM twitch_chat_messages GROUP BY sender_id, message, at HAVING count(*) > 1
    ), own AS (
      DELETE FROM twitch_chat_messages t USING g
       WHERE t.sender_id = g.sender_id AND t.message = g.message AND t.at = g.at AND g.sender_id = ANY(g.chans)
    ), keep AS (
      UPDATE twitch_chat_messages t
         SET shared_with = ARRAY(SELECT DISTINCT c FROM unnest(g.chans || COALESCE(t.shared_with, '{}')) AS c WHERE c <> t.channel_id)
        FROM g
       WHERE t.id = g.keep_id AND NOT (g.sender_id = ANY(g.chans))
    )
    DELETE FROM twitch_chat_messages t USING g
     WHERE t.sender_id = g.sender_id AND t.message = g.message AND t.at = g.at
       AND t.id <> g.keep_id AND NOT (g.sender_id = ANY(g.chans))`);
  // Geteilte Chats (Stream Together) zwischen Kanälen: aus der Twitch-API (session_id) oder, ohne API-Zugang,
  // aus geteilten Chat-Nachrichten erschlossen. participants = erfasste Spieler, other_count = weitere Kanäle.
  await db.query(`
    CREATE TABLE IF NOT EXISTS shared_chat_sessions (
      key          text PRIMARY KEY,
      session_id   text,
      source       text NOT NULL,
      participants text[] NOT NULL,
      other_count  integer NOT NULL DEFAULT 0,
      started_at   timestamptz NOT NULL,
      last_seen_at timestamptz NOT NULL,
      ended_at     timestamptz
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS shared_chat_sessions_started_idx ON shared_chat_sessions (started_at DESC)`);
  // Offizielle Termine von craftattack.one/events/: holt der Tracker stündlich, die Website liest nur von hier
  // (eine Zeile; bei einem Fehler bleibt der letzte gute Stand, nur `error` wird gesetzt).
  await db.query(`
    CREATE TABLE IF NOT EXISTS official_events (
      id         smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      events     jsonb NOT NULL DEFAULT '[]'::jsonb,
      fetched_at timestamptz,
      error      text,
      error_at   timestamptz
    )`);
  // Chat je Spieler im Profil (Tabelle ist auf 10.000 Nachrichten begrenzt, die Indizes bleiben klein)
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_chat_messages_sender_idx ON twitch_chat_messages (sender_id, at DESC)`);
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_chat_messages_channel_idx ON twitch_chat_messages (channel_id, at DESC)`);
  // Twitch-Streamer-Regal: Schnappschüsse von Hand (scripts/twitch-shelf.mjs), gelesen in lib/twitch/shelf.ts
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_shelf (
      at     timestamptz NOT NULL,
      login  text NOT NULL,
      pos    int NOT NULL,
      target text NOT NULL,
      PRIMARY KEY (at, login, pos)
    )`);
  // Cheers (Bits) in den Kanälen der Spieler, ohne Nachrichtentext. on_server: Streamer war dabei auf dem Server.
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_cheers (
      id         text PRIMARY KEY,
      at         timestamptz NOT NULL,
      channel_id text NOT NULL,
      from_login text NOT NULL,
      from_name  text NOT NULL,
      bits       integer NOT NULL,
      on_server  boolean NOT NULL
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_cheers_channel_idx ON twitch_cheers (channel_id, at DESC)`);
  // Jede Abo-Meldung einzeln mit Stufe (die Ereignisse fassen nur Anzahlen je Minute zusammen). gift_group verbindet
  // ein Community-Geschenk mit den Einzelmeldungen je Empfänger, damit es nicht doppelt zählt. Für die interne
  // Einnahmen-Schätzung; ohne Nachrichtentext und ohne Empfänger.
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_subs (
      id         text PRIMARY KEY,
      at         timestamptz NOT NULL,
      channel_id text NOT NULL,
      kind       text NOT NULL,
      plan       text,
      months     integer,
      gift_count integer,
      gift_group text,
      from_login text,
      on_server  boolean NOT NULL
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_subs_channel_idx ON twitch_subs (channel_id, at)`);
  // Köpfe und Skins (craftattack.one, mc-heads.net): bleiben über Deploys erhalten und werden ausgeliefert, wenn die
  // Quelle gerade nicht erreichbar ist (z. B. Cloudflare-Sperre). Ein paar hundert kleine Bilder.
  await db.query(`
    CREATE TABLE IF NOT EXISTS image_cache (
      key          text PRIMARY KEY,
      content_type text NOT NULL,
      body         bytea NOT NULL,
      fetched_at   timestamptz NOT NULL
    )`);
  // Vorberechnete Auswertungen (lib/core/snapshots.ts): der Tracker schreibt, die Website liest
  await db.query(`
    CREATE TABLE IF NOT EXISTS snapshots (
      key  text PRIMARY KEY,
      at   timestamptz NOT NULL,
      data text NOT NULL
    )`);
  // Wann der Live-Chat mitschrieb (lib/twitch/ircCoverage.ts), für die VOD-Nachlese der Lücken
  await db.query(`
    CREATE TABLE IF NOT EXISTS irc_uptime (
      minute integer PRIMARY KEY,
      ok     boolean NOT NULL DEFAULT true
    )`);
  // Wiedereinstieg nach Neustart/Verbindungsabbruch: bis alle Kanäle neu beigetreten sind (~1 Min bei 107 Kanälen)
  // fehlt der Chat, ohne dass eine Minute in irc_uptime fehlt → VOD-Nachlese genau dieses Fensters
  await db.query(`
    CREATE TABLE IF NOT EXISTS irc_rejoin (
      from_ms bigint PRIMARY KEY,
      to_ms   bigint NOT NULL,
      done    boolean NOT NULL DEFAULT false
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS irc_joined (
      player text NOT NULL,
      bin    integer NOT NULL,
      PRIMARY KEY (player, bin)
    )`);
  // Chat-Spuren der Zuschauerwanderung (lib/viewers/chatMoves.ts): nur Summen je 5-Minuten-Abschnitt und Kanalpaar
  await db.query(`
    CREATE TABLE IF NOT EXISTS viewer_chat_moves (
      bin     integer NOT NULL,
      from_id text NOT NULL,
      to_id   text NOT NULL,
      n       integer NOT NULL DEFAULT 0,
      stay    integer NOT NULL DEFAULT 0,
      back    integer NOT NULL DEFAULT 0,
      PRIMARY KEY (bin, from_id, to_id)
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS player_history (
      player           text NOT NULL,
      at               timestamptz NOT NULL,
      online           boolean NOT NULL DEFAULT false,
      viewers          integer,
      playtime_seconds integer,
      deaths           integer,
      diamonds         integer,
      blocks_broken    integer,
      mobs_killed      integer,
      distance         double precision,
      damage_dealt     double precision,
      totems_used      integer,
      food_eaten       integer,
      followers_on_server integer,
      PRIMARY KEY (player, at)
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS player_history_at_idx ON player_history (at)`);
  await db.query(`ALTER TABLE player_history ADD COLUMN IF NOT EXISTS followers_on_server integer`);
  await db.query(`ALTER TABLE player_history ADD COLUMN IF NOT EXISTS damage_dealt double precision`);
  await db.query(`ALTER TABLE player_history ADD COLUMN IF NOT EXISTS totems_used integer`);
  await db.query(`ALTER TABLE player_history ADD COLUMN IF NOT EXISTS food_eaten integer`);
  await db.query(`ALTER TABLE player_history ADD COLUMN IF NOT EXISTS followers_total integer`);
  await db.query(`ALTER TABLE player_history ADD COLUMN IF NOT EXISTS ranks jsonb`);
  await db.query(`ALTER TABLE player_history ADD COLUMN IF NOT EXISTS stream_game_id text`);
  await db.query(`ALTER TABLE player_history ADD COLUMN IF NOT EXISTS stream_game_name text`);
  // Zusatzwerte aus /api/player/<id> als kompaktes integer[] (Reihenfolge: EXTRA_HISTORY_KEYS in lib/players/playerStats.ts),
  // höchstens alle 5 Minuten je Spieler gesetzt, sonst NULL (kostet dann nur ein Bit)
  await db.query(`ALTER TABLE player_history ADD COLUMN IF NOT EXISTS extra_stats integer[]`);
  // „Auf dem Server“ (lib/players/onServer.ts) prüft je Abo/Ereignis, ob kurz davor ein Punkt online und live war:
  // nur über diese Zeilen, ohne Blick in die Tabelle (Einnahmen-Abfragen 2–7× schneller)
  await db.query(`CREATE INDEX IF NOT EXISTS player_history_onserver_idx ON player_history (player, at) WHERE online AND viewers IS NOT NULL`);
  // Letzter Zählerwert je Spieler zu einem Zeitpunkt (Ränge vor 24 h, „Stand vor …“) und Summen-Kurven: offline sind die
  // Zähler leer, ohne diesen Index lief die Suche dann weit zurück (Ränge 1,5 s → 0,1 s). ~50 MB
  await db.query(
    `CREATE INDEX IF NOT EXISTS player_history_counters_idx ON player_history (player, at) WHERE blocks_broken IS NOT NULL OR mobs_killed IS NOT NULL OR distance IS NOT NULL OR damage_dealt IS NOT NULL OR totems_used IS NOT NULL OR food_eaten IS NOT NULL`,
  );
  // Letzter Stand der Zusatzwerte je Spieler (lib/tracker/extraEvents.ts), nur ~10 % der Zeilen
  await db.query(`CREATE INDEX IF NOT EXISTS player_history_extra_idx ON player_history (player, at) WHERE extra_stats IS NOT NULL`);
  // Fortschritt von scripts/vod-chat.mjs (legt sie sonst selbst genauso an); gelesen in lib/twitch/earnings.ts
  await db.query(`
    CREATE TABLE IF NOT EXISTS vod_chat_progress (
      vod_id     text PRIMARY KEY,
      player     text NOT NULL,
      position_s integer NOT NULL DEFAULT 0,
      done       boolean NOT NULL DEFAULT false,
      requests   integer NOT NULL DEFAULT 0,
      comments   integer NOT NULL DEFAULT 0,
      found      jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_at timestamptz NOT NULL DEFAULT now(),
      read_s     integer NOT NULL DEFAULT 0
    )`);
  // Top-Listen je Spieler (meistabgebaute Blöcke usw.): jede Minute, aber nur Änderungen; stündlich ein
  // vollständiger Stand als Anker. Kompakt als {"liste": {"item": anzahl}} ohne Anzeigenamen
  await db.query(`
    CREATE TABLE IF NOT EXISTS player_top_history (
      player text NOT NULL,
      at     timestamptz NOT NULL,
      tops   jsonb NOT NULL,
      PRIMARY KEY (player, at)
    )`);
  // anchor = vollständiger Stand; false = nur die seit dem vorigen Stand geänderten Einträge.
  // Alte Zeilen waren immer vollständig. („full" wäre ein reserviertes Wort in PostgreSQL.)
  await db.query(`ALTER TABLE player_top_history ADD COLUMN IF NOT EXISTS anchor boolean NOT NULL DEFAULT true`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS history (
      at               timestamptz PRIMARY KEY,
      online_count     integer NOT NULL,
      player_count     integer,
      live_count       integer NOT NULL,
      viewers          integer NOT NULL,
      playtime_seconds bigint NOT NULL,
      deaths           integer NOT NULL
    )`);
  await db.query(`ALTER TABLE history ADD COLUMN IF NOT EXISTS player_count integer`);
  // Twitch-Verlauf aus der Helix-API (auch rückwirkend, z. B. für Tracker-Lücken): Archiv-VODs = Stream-Zeiten mit
  // Titel, Clips = Momente mit Zeitpunkt. Holt nur der Tracker (lib/twitch/twitchHistory.ts).
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_vods (
      id         text PRIMARY KEY,
      player     text NOT NULL,
      login      text NOT NULL,
      created_at timestamptz NOT NULL,
      duration_s integer NOT NULL,
      title      text NOT NULL,
      view_count integer NOT NULL DEFAULT 0,
      fetched_at timestamptz NOT NULL
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_vods_player_idx ON twitch_vods (player, created_at)`);
  // VODs vor Staffelbeginn (nur Zeit und Länge, für „Stunden live auf Twitch“ auf /youtube); getrennt von twitch_vods,
  // damit Chat-Abruf, Lückenfüllung usw. sie nicht anfassen. Twitch löscht VODs je nach Kanal nach 7 bis 60 Tagen.
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_vods_pre (
      id         text PRIMARY KEY,
      player     text NOT NULL,
      created_at timestamptz NOT NULL,
      duration_s integer NOT NULL,
      fetched_at timestamptz NOT NULL
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS twitch_clips (
      id           text PRIMARY KEY,
      player       text NOT NULL,
      created_at   timestamptz NOT NULL,
      title        text NOT NULL,
      view_count   integer NOT NULL DEFAULT 0,
      creator_name text,
      vod_id       text,
      vod_offset   integer,
      duration     real,
      url          text NOT NULL,
      thumbnail    text,
      fetched_at   timestamptz NOT NULL
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_clips_player_idx ON twitch_clips (player, created_at)`);
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_clips_views_idx ON twitch_clips (view_count DESC)`);
  // Clip entstand, während der Streamer auf dem Server war (gesetzt von lib/twitch/twitchHistory.ts; NULL = noch offen)
  await db.query(`ALTER TABLE twitch_clips ADD COLUMN IF NOT EXISTS on_server boolean`);
  // „Gemeinsam streamen“ beim Clippen (lib/twitch/costream.ts): Session und Gäste laut Twitch, NULL = noch nicht nachgeschlagen
  await db.query(`ALTER TABLE twitch_clips ADD COLUMN IF NOT EXISTS costream_session text`);
  await db.query(`ALTER TABLE twitch_clips ADD COLUMN IF NOT EXISTS costream_guests text[]`);
  await db.query(`ALTER TABLE twitch_clips ADD COLUMN IF NOT EXISTS costream_checked_at timestamptz`);
  await db.query(`CREATE INDEX IF NOT EXISTS twitch_clips_costream_open_idx ON twitch_clips (created_at) WHERE costream_checked_at IS NULL`);
  // YouTube (lib/youtube/youtube.ts, YouTube Data API v3): Kanäle der Teilnehmer (nur selbst verlinkte, data/youtube-channels.json)
  // und ihre Uploads seit YOUTUBE_SINCE – alle Uploads (für den CraftAttack-Anteil), ohne Beschreibung (Platz sparen)
  await db.query(`
    CREATE TABLE IF NOT EXISTS youtube_channels (
      id         text PRIMARY KEY,
      player     text NOT NULL,
      title      text NOT NULL,
      handle     text,
      subs       integer,
      views      bigint,
      videos     integer,
      fetched_at timestamptz NOT NULL
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS youtube_videos (
      id           text PRIMARY KEY,
      channel_id   text NOT NULL,
      player       text NOT NULL,
      published_at timestamptz NOT NULL,
      title        text NOT NULL,
      format       text NOT NULL,
      duration_s   integer,
      views        bigint NOT NULL DEFAULT 0,
      likes        integer,
      comments     integer,
      live_start   timestamptz,
      live_end     timestamptz,
      ca           boolean NOT NULL DEFAULT false,
      ca14         boolean NOT NULL DEFAULT false,
      fetched_at   timestamptz NOT NULL
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS youtube_videos_player_idx ON youtube_videos (player, published_at)`);
  // CraftAttack-Zeilen der Beschreibung (lib/youtube/youtube.ts caLines); NULL = noch nicht geprüft, "" = keine
  await db.query(`ALTER TABLE youtube_videos ADD COLUMN IF NOT EXISTS desc_ca text`);
  // Seitenverhältnis Breite/Höhe des Players (hochkant < 1 = Short bis 3 Min.); NULL = noch nicht abgerufen
  await db.query(`ALTER TABLE youtube_videos ADD COLUMN IF NOT EXISTS aspect real`);
  // Stream-Aufzeichnungen (lib/youtube/youtubeVods.ts): Hinweis aus der Beschreibung (NULL = noch nicht geprüft), zugehörige
  // Twitch-VODs, woran erkannt, echter Zeitpunkt von Sekunde 0 (nur bei exakter Zuordnung)
  await db.query(`ALTER TABLE youtube_videos ADD COLUMN IF NOT EXISTS vod_hint text, ADD COLUMN IF NOT EXISTS twitch_vods text[], ADD COLUMN IF NOT EXISTS vod_how text, ADD COLUMN IF NOT EXISTS vod_start timestamptz`);
  // Abo-Verlauf je Kanal (lib/youtube/youtubeSubs.ts): offiziell stündlich (subs gerundet), Mixerno-Schätzung alle 6 Std (est_*)
  await db.query(`
    CREATE TABLE IF NOT EXISTS youtube_channel_history (
      channel_id text NOT NULL,
      at         timestamptz NOT NULL,
      subs       integer,
      views      bigint,
      videos     integer,
      est_subs   bigint,
      est_views  bigint,
      PRIMARY KEY (channel_id, at)
    )`);
  // Fan-Kanäle (lib/youtube/youtubeFans.ts): über die YouTube-Suche gefundene CraftAttack-Uploads fremder Kanäle (nicht in
  // lib/youtube/youtubeChannels.ts); ob ein Kanal ein Fan-Kanal ist, entscheidet die Handprüfung (youtube-fan-review.json)
  await db.query(`
    CREATE TABLE IF NOT EXISTS youtube_fan_channels (
      id         text PRIMARY KEY,
      title      text NOT NULL,
      handle     text,
      subs       integer,
      views      bigint,
      videos     integer,
      first_seen timestamptz NOT NULL,
      fetched_at timestamptz NOT NULL
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS youtube_fan_videos (
      id           text PRIMARY KEY,
      channel_id   text NOT NULL,
      published_at timestamptz NOT NULL,
      title        text NOT NULL,
      format       text NOT NULL,
      duration_s   integer,
      views        bigint NOT NULL DEFAULT 0,
      likes        integer,
      comments     integer,
      players      text[] NOT NULL DEFAULT '{}',
      found_by     text NOT NULL,
      fetched_at   timestamptz NOT NULL
    )`);
  // CraftAttack im Titel (sonst nur in der Beschreibung, oft eine Hashtag-Vorlage unter jedem Upload); in der Beschreibung genannte Teilnehmer
  await db.query(`ALTER TABLE youtube_fan_videos ADD COLUMN IF NOT EXISTS ca_title boolean`);
  await db.query(`ALTER TABLE youtube_fan_videos ADD COLUMN IF NOT EXISTS desc_players text[]`);
  await db.query(`CREATE INDEX IF NOT EXISTS youtube_fan_videos_channel_idx ON youtube_fan_videos (channel_id, published_at)`);
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS youtube_fans_at timestamptz`);
  // Letzter erfolgreicher Upload-Abgleich (lib/youtube/youtube.ts): ein Neustart löst keinen neuen aus (≈ 500 Einheiten)
  await db.query(`ALTER TABLE tracker_meta ADD COLUMN IF NOT EXISTS youtube_sync_at timestamptz`);
  // Upload-Listen der Fan-Kanäle (crawlFanChannels): zuletzt vollständig gelesen, neuester gesehener Upload
  await db.query(`ALTER TABLE youtube_fan_channels ADD COLUMN IF NOT EXISTS uploads_at timestamptz`);
  await db.query(`ALTER TABLE youtube_fan_channels ADD COLUMN IF NOT EXISTS uploads_until timestamptz`);
  // Früherer Sammeltyp „youtube_upload“ (24.11.) → eigene Typen für Video, Short, Live an/aus; lib/youtube/youtube.ts legt sie neu an
  await db.query(`DELETE FROM events WHERE type = 'youtube_upload'`);
  // Live beobachtete „Gemeinsam streamen“-Sessions (Twitch Stream Together) der Spieler-Kanäle, siehe lib/twitch/costream.ts
  await db.query(`
    CREATE TABLE IF NOT EXISTS costream_sessions (
      key          text PRIMARY KEY,
      host_login   text NOT NULL,
      logins       text[] NOT NULL,
      players      text[] NOT NULL,
      started_at   timestamptz NOT NULL,
      last_seen_at timestamptz NOT NULL,
      ended_at     timestamptz
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS costream_sessions_started_idx ON costream_sessions (started_at DESC)`);
  // Anwesenheit je Beteiligtem in einer „Gemeinsam streamen“-Session (Kommen und Gehen, minutengenau).
  // Eine Zeile = ein zusammenhängender Zeitraum; offene Zeile: ended_at IS NULL.
  await db.query(`
    CREATE TABLE IF NOT EXISTS costream_presence (
      id           bigserial PRIMARY KEY,
      session_key  text NOT NULL,
      login        text NOT NULL,
      player       text,
      host_login   text NOT NULL,
      started_at   timestamptz NOT NULL,
      last_seen_at timestamptz NOT NULL,
      ended_at     timestamptz
    )`);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS costream_presence_open_idx ON costream_presence (session_key, login) WHERE ended_at IS NULL`);
  await db.query(`CREATE INDEX IF NOT EXISTS costream_presence_player_idx ON costream_presence (player, started_at)`);
  // Gast-Streamer (lib/guests/guests.ts): auf CraftAttack, aber nicht in der offiziellen Spielerliste; nur Twitch-Daten,
  // eigene Tabellen, damit keine Teilnehmer-Statistik sie mitzählt. Eine Zeile je Live-Minute.
  await db.query(`
    CREATE TABLE IF NOT EXISTS guest_samples (
      login     text NOT NULL,
      at        timestamptz NOT NULL,
      stream_id text NOT NULL,
      viewers   integer NOT NULL,
      title     text NOT NULL,
      game      text,
      msgs      integer NOT NULL DEFAULT 0,
      PRIMARY KEY (login, at)
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS guest_followers (
      login     text NOT NULL,
      at        timestamptz NOT NULL,
      followers integer NOT NULL,
      PRIMARY KEY (login, at)
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS guest_vods (
      id         text PRIMARY KEY,
      login      text NOT NULL,
      created_at timestamptz NOT NULL,
      duration_s integer NOT NULL,
      title      text NOT NULL,
      view_count integer NOT NULL,
      fetched_at timestamptz NOT NULL
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS guest_clips (
      id           text PRIMARY KEY,
      login        text NOT NULL,
      created_at   timestamptz NOT NULL,
      title        text NOT NULL,
      view_count   integer NOT NULL,
      creator_name text,
      vod_id       text,
      vod_offset   integer,
      duration     real,
      url          text NOT NULL,
      thumbnail    text,
      fetched_at   timestamptz NOT NULL
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS guest_clips_login_idx ON guest_clips (login, created_at)`);
  // Raids in den Kanal, Abos, Geschenk-Abos und Bits aus dem Twitch-Chat des Gasts
  await db.query(`
    CREATE TABLE IF NOT EXISTS guest_irc (
      id     text PRIMARY KEY,
      login  text NOT NULL,
      at     timestamptz NOT NULL,
      kind   text NOT NULL,
      actor  text,
      amount integer NOT NULL DEFAULT 1,
      info   text
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS guest_irc_login_idx ON guest_irc (login, at)`);
  // YouTube der Gäste (Kanal-ID in guests.json): Uploads seit Staffelbeginn mit Zahlen, Livestreams mit Zuschauerverlauf
  await db.query(`
    CREATE TABLE IF NOT EXISTS guest_yt_videos (
      id           text PRIMARY KEY,
      login        text NOT NULL,
      channel_id   text NOT NULL,
      published_at timestamptz NOT NULL,
      title        text NOT NULL,
      format       text NOT NULL,
      duration_s   integer,
      views        bigint,
      likes        bigint,
      comments     bigint,
      live_start   timestamptz,
      live_end     timestamptz,
      fetched_at   timestamptz NOT NULL DEFAULT now()
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS guest_yt_videos_login_idx ON guest_yt_videos (login, published_at)`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS guest_yt_live (
      video_id text NOT NULL,
      at       timestamptz NOT NULL,
      login    text NOT NULL,
      viewers  integer NOT NULL,
      PRIMARY KEY (video_id, at)
    )`);
  // Tagesstand aller YouTube-Uploads (Teilnehmer, Fans, Gäste) für Aufrufe je Tag (lib/youtube/youtubeDaily.ts)
  await db.query(`
    CREATE TABLE IF NOT EXISTS youtube_video_daily (
      day      date NOT NULL,
      id       text NOT NULL,
      kind     text NOT NULL,
      views    bigint,
      likes    bigint,
      comments bigint,
      PRIMARY KEY (day, id)
    )`);
  // Vorschläge der stündlichen Gast-Suche: deutsche Minecraft-Streams mit CraftAttack im Titel von Unbekannten
  await db.query(`
    CREATE TABLE IF NOT EXISTS guest_candidates (
      login       text PRIMARY KEY,
      display     text NOT NULL,
      first_seen  timestamptz NOT NULL,
      last_seen   timestamptz NOT NULL,
      title       text NOT NULL,
      max_viewers integer NOT NULL,
      seen        integer NOT NULL DEFAULT 1
    )`);
  // Tagesquiz: einmal am Tag gezogene Fragen, für alle gleich (lib/quiz/daily.ts)
  await db.query(`
    CREATE TABLE IF NOT EXISTS quiz_daily (
      day        date PRIMARY KEY,
      questions  jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
  // Früher: Tabelle user_files für das entfernte Konto-Feature. Bestehende (leere) Tabellen bleiben unangetastet.
}
