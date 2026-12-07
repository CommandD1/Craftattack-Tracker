import { SEASON_START_MS } from "../core/season";
import "server-only";
import { getDb } from "../core/db";
import { loadGuestFile, loadGuests, type Guest } from "./guestList";
import { fetchFollowerCounts, fetchLiveStreams, helixPage, parseDuration, TWITCH_ENABLED, userId } from "../twitch/twitch";
import { parseTwitchIrcMessage } from "../twitch/twitchIrc";
import { syncGuestYoutube } from "./guestsYoutube";

/**
 * Gast-Streamer: spielen auf CraftAttack, stehen aber nicht in der offiziellen Spielerliste von craftattack.one
 * (z. B. JJCrash, /api/player kennt ihn nicht). Server-Werte gibt es für sie nicht, nur das, was Twitch liefert:
 * - jede Minute Live-Status, Zuschauer, Titel, Spiel und Chat-Nachrichten pro Minute (guest_samples)
 * - stündlich Follower (guest_followers)
 * - alle 30 Min VODs seit Staffelbeginn, alle 3 Std Clips (guest_vods, guest_clips)
 * - YouTube (Kanal-ID in guests.json): Uploads und Livestreams mit Zuschauern (lib/guests/guestsYoutube.ts)
 * - eigener anonymer Chat-Empfänger: Raids in den Kanal, Abos, Geschenk-Abos, Bits (guest_irc)
 * Alles in eigenen Tabellen, damit keine Teilnehmer-Statistik Gäste mitzählt. Liste von Hand in
 * FACE_REVIEW_DIR/guests.json (`{"guests":[{"login":"jjcrash","name":"JJCrash","note":"…"}]}`), ohne Datei nur JJCrash.
 */

const POLL_MS = 60_000;
const FOLLOWER_MS = 3600_000;
const VOD_MS = 30 * 60_000;
const CLIP_MS = 3 * 3600_000;
const DISCOVER_MS = 3600_000;
/** Stream-Titel nennt CraftAttack (wie CA_TITLE_SQL in lib/guests/guestsView.ts) */
const CA_TITLE = /craft[ -]?attack|\bca ?14\b/i;
const IRC_URL = "wss://irc-ws.chat.twitch.tv:443";

/** Chat-Nachrichten je Kanal seit dem letzten Live-Poll */
const msgs = new Map<string, number>();
const ids = new Map<string, string>();

async function guestId(login: string): Promise<string | null> {
  if (ids.has(login)) return ids.get(login)!;
  const id = await userId(login).catch(() => null);
  if (id) ids.set(login, id);
  return id;
}

async function pollLive(guests: Guest[]) {
  const live = await fetchLiveStreams(guests.map((g) => g.login));
  const db = await getDb();
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  for (const g of guests) {
    const n = msgs.get(g.login) ?? 0;
    msgs.set(g.login, 0);
    const s = live.get(g.login);
    if (!s) continue;
    await db.query(
      `INSERT INTO guest_samples (login, at, stream_id, viewers, title, game, msgs) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (login, at) DO UPDATE SET viewers = EXCLUDED.viewers, title = EXCLUDED.title, game = EXCLUDED.game, msgs = guest_samples.msgs + EXCLUDED.msgs`,
      [g.login, at, s.startedAt, s.viewers, s.title, s.gameName || null, n],
    );
  }
}

async function pollFollowers(guests: Guest[]) {
  const channels = (await Promise.all(guests.map(async (g) => ({ login: g.login, id: await guestId(g.login) })))).filter((c): c is { login: string; id: string } => !!c.id);
  const counts = await fetchFollowerCounts(channels);
  const db = await getDb();
  const at = new Date(Math.floor(Date.now() / 3600_000) * 3600_000);
  for (const c of channels) {
    const n = counts.get(c.id);
    if (n == null) continue;
    await db.query(`INSERT INTO guest_followers (login, at, followers) VALUES ($1, $2, $3) ON CONFLICT (login, at) DO UPDATE SET followers = EXCLUDED.followers`, [c.login, at, n]);
  }
}

type VideoApi = { id: string; created_at: string; duration: string; title: string; view_count: number };
type ClipApi = { id: string; url: string; created_at: string; title: string; view_count: number; creator_name: string; video_id: string; vod_offset: number | null; duration: number; thumbnail_url: string };

async function syncVods(guests: Guest[]) {
  const db = await getDb();
  for (const g of guests) {
    const uid = await guestId(g.login);
    if (!uid) continue;
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const res: { data: VideoApi[]; cursor: string | null } = await helixPage<VideoApi>("videos", { user_id: uid, type: "archive", first: "100", ...(cursor ? { after: cursor } : {}) });
      for (const v of res.data) {
        if (Date.parse(v.created_at) + parseDuration(v.duration) * 1000 < SEASON_START_MS) continue;
        await db.query(
          `INSERT INTO guest_vods (id, login, created_at, duration_s, title, view_count, fetched_at) VALUES ($1, $2, $3, $4, $5, $6, now())
           ON CONFLICT (id) DO UPDATE SET duration_s = EXCLUDED.duration_s, title = EXCLUDED.title, view_count = EXCLUDED.view_count, fetched_at = now()`,
          [v.id, g.login, new Date(v.created_at), parseDuration(v.duration), v.title, v.view_count],
        );
      }
      cursor = res.cursor;
      if (!cursor || res.data.some((v) => Date.parse(v.created_at) < SEASON_START_MS)) break;
    }
  }
}

async function syncClips(guests: Guest[]) {
  const db = await getDb();
  for (const g of guests) {
    const uid = await guestId(g.login);
    if (!uid) continue;
    const last = (await db.query<{ at: Date | null }>(`SELECT max(created_at) AS at FROM guest_clips WHERE login = $1`, [g.login])).rows[0]?.at;
    const from = Math.max(SEASON_START_MS, (last?.getTime() ?? 0) - 2 * 86400_000);
    let cursor: string | null = null;
    for (let page = 0; page < 60; page++) {
      const res: { data: ClipApi[]; cursor: string | null } = await helixPage<ClipApi>("clips", {
        broadcaster_id: uid,
        started_at: new Date(from).toISOString(),
        ended_at: new Date().toISOString(),
        first: "100",
        ...(cursor ? { after: cursor } : {}),
      });
      for (const c of res.data)
        await db.query(
          `INSERT INTO guest_clips (id, login, created_at, title, view_count, creator_name, vod_id, vod_offset, duration, url, thumbnail, fetched_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
           ON CONFLICT (id) DO UPDATE SET view_count = EXCLUDED.view_count, title = EXCLUDED.title, fetched_at = now()`,
          [c.id, g.login, new Date(c.created_at), c.title, c.view_count, c.creator_name || null, c.video_id || null, c.vod_offset ?? null, c.duration, c.url, c.thumbnail_url || null],
        );
      cursor = res.cursor;
      if (!cursor || res.data.length === 0) break;
    }
  }
}

/* ---------- Chat-Empfänger (anonym, nur lesen) ---------- */

const SUB_KINDS: Record<string, "sub" | "gift"> = {
  sub: "sub",
  resub: "sub",
  giftpaidupgrade: "sub",
  anongiftpaidupgrade: "sub",
  primepaidupgrade: "sub",
  subgift: "gift",
  anonsubgift: "gift",
  "anon-subgift": "gift",
};

let socket: WebSocket | null = null;
let joined = new Set<string>();

async function saveIrc(row: { id: string; login: string; at: Date; kind: string; actor: string | null; amount: number; info: string | null }) {
  const db = await getDb();
  await db.query(`INSERT INTO guest_irc (id, login, at, kind, actor, amount, info) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`, [
    row.id,
    row.login,
    row.at,
    row.kind,
    row.actor,
    row.amount,
    row.info,
  ]);
}

function onLine(line: string) {
  if (line.startsWith("PING")) {
    socket?.send(line.replace("PING", "PONG") + "\r\n");
    return;
  }
  const m = parseTwitchIrcMessage(line);
  if (!m) return;
  const channel = m.params[0]?.replace(/^#/, "").toLowerCase();
  if (!channel) return;
  const at = new Date(Number(m.tags["tmi-sent-ts"]) || Date.now());
  const id = m.tags.id;
  if (m.command === "PRIVMSG") {
    msgs.set(channel, (msgs.get(channel) ?? 0) + 1);
    const bits = Number(m.tags.bits ?? 0);
    if (bits > 0 && id) void saveIrc({ id, login: channel, at, kind: "cheer", actor: m.tags.login ?? m.prefix?.split("!")[0] ?? null, amount: bits, info: null }).catch(() => {});
    return;
  }
  if (m.command !== "USERNOTICE" || !id) return;
  const t = m.tags["msg-id"] ?? "";
  const actor = m.tags.login ?? null;
  if (t === "raid") {
    void saveIrc({ id, login: channel, at, kind: "raid", actor: m.tags["msg-param-login"] ?? actor, amount: Number(m.tags["msg-param-viewerCount"] ?? 0), info: null }).catch(() => {});
    return;
  }
  const kind = SUB_KINDS[t];
  if (kind) void saveIrc({ id, login: channel, at, kind, actor: t.startsWith("anon") ? null : actor, amount: 1, info: m.tags["msg-param-sub-plan"] ?? null }).catch(() => {});
}

function connectIrc(logins: string[]) {
  if (socket || typeof WebSocket === "undefined" || logins.length === 0) return;
  const ws = new WebSocket(IRC_URL);
  socket = ws;
  joined = new Set();
  ws.addEventListener("open", () => {
    ws.send("PASS SCHMOOPIIE\r\n");
    ws.send(`NICK justinfan${Math.floor(Math.random() * 9_000_000 + 1_000_000)}\r\n`);
    ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands\r\n");
    syncJoins(logins);
  });
  ws.addEventListener("message", (e: MessageEvent) => {
    if (typeof e.data !== "string") return;
    for (const line of e.data.split(/\r\n/)) if (line) onLine(line);
  });
  ws.addEventListener("close", () => {
    if (socket === ws) socket = null;
  });
  ws.addEventListener("error", () => ws.close());
}

function syncJoins(logins: string[]) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  for (const l of logins) {
    if (joined.has(l)) continue;
    socket.send(`JOIN #${l}\r\n`);
    joined.add(l);
  }
  for (const l of [...joined]) {
    if (logins.includes(l)) continue;
    socket.send(`PART #${l}\r\n`);
    joined.delete(l);
  }
}

/* ---------- Stündliche Suche nach neuen Gästen ---------- */

type StreamApi = { user_id: string; user_login: string; user_name: string; title: string; viewer_count: number };

/**
 * Alle deutschsprachigen Minecraft-Streams durchgehen (Helix `streams`, je Seite 100, eine Anfrage pro Seite) und
 * Unbekannte mit CraftAttack im Titel als Vorschlag speichern: keine Teilnehmer (players.twitch_login), keine Gäste,
 * keine verworfenen. Übernehmen oder Verwerfen geschieht von Hand auf /vorschau/<key>/gaeste (Nachahmer-Server wie
 * „Fail Attack“ lassen sich am Titel allein nicht sicher erkennen).
 */
export async function discoverGuests() {
  const db = await getDb();
  const file = await loadGuestFile();
  const known = new Set([
    ...(await db.query<{ l: string }>(`SELECT lower(twitch_login) AS l FROM players WHERE twitch_login <> ''`)).rows.map((r) => r.l),
    ...file.guests.map((g) => g.login),
    ...file.dismissed,
  ]);
  let cursor: string | null = null;
  let found = 0;
  for (let page = 0; page < 30; page++) {
    const res: { data: StreamApi[]; cursor: string | null } = await helixPage<StreamApi>("streams", { game_id: "27471", language: "de", first: "100", ...(cursor ? { after: cursor } : {}) });
    for (const s of res.data) {
      const login = s.user_login.toLowerCase();
      if (known.has(login) || !CA_TITLE.test(s.title)) continue;
      found++;
      await db.query(
        `INSERT INTO guest_candidates (login, display, first_seen, last_seen, title, max_viewers) VALUES ($1, $2, now(), now(), $3, $4)
         ON CONFLICT (login) DO UPDATE SET display = EXCLUDED.display, last_seen = now(), title = EXCLUDED.title,
           max_viewers = greatest(guest_candidates.max_viewers, EXCLUDED.max_viewers), seen = guest_candidates.seen + 1`,
        [login, s.user_name || login, s.title, s.viewer_count],
      );
    }
    cursor = res.cursor;
    if (!cursor || res.data.length === 0) break;
  }
  if (found) console.log(`[gaeste] Suche: ${found} Streams Unbekannter mit CraftAttack im Titel`);
}

/* ---------- Taktgeber ---------- */

export function startGuestTracking() {
  if (!TWITCH_ENABLED) return;
  const gl = globalThis as typeof globalThis & { __acGuests?: boolean };
  if (gl.__acGuests) return;
  gl.__acGuests = true;
  const last = { followers: 0, vods: 0, clips: 0, discover: 0 };
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // offiziell geführte Gäste erfasst der normale Tracker
      const guests = (await loadGuests()).filter((g) => !g.player);
      const logins = guests.map((g) => g.login);
      if (socket) syncJoins(logins);
      else connectIrc(logins);
      if (Date.now() - last.discover >= DISCOVER_MS) {
        last.discover = Date.now();
        await discoverGuests().catch((e) => console.warn("[gaeste] Suche:", e instanceof Error ? e.message : e));
      }
      if (!guests.length) return;
      await pollLive(guests);
      await syncGuestYoutube(guests).catch((e) => console.warn("[gaeste] YouTube:", e instanceof Error ? e.message : e));
      const now = Date.now();
      if (now - last.followers >= FOLLOWER_MS) {
        last.followers = now;
        await pollFollowers(guests);
      }
      if (now - last.vods >= VOD_MS) {
        last.vods = now;
        await syncVods(guests);
      }
      if (now - last.clips >= CLIP_MS) {
        last.clips = now;
        await syncClips(guests);
      }
    } catch (e) {
      console.warn("[gaeste]", e instanceof Error ? e.message : e);
    } finally {
      running = false;
    }
  };
  setTimeout(() => {
    void tick();
    setInterval(() => void tick(), POLL_MS);
  }, 20_000);
}
