import "server-only";
import { getDb } from "../core/db";
import type { TrackerEvent, TrackerState } from "../core/types";
import { ensureLoaded, g } from "../core/store";
import { appendEvents } from "../events/eventStore";
import { iso, toDate } from "../core/storeRows";

/** Chat zwischen Spielern und geteilter Chat in der Datenbank */

export interface TwitchChatMessage {
  id: string;
  at: string;
  senderId: string;
  senderName: string;
  channelId: string;
  channelName: string;
  message: string;
  /** Geteilter Chat: weitere Spieler-Kanäle, in denen dieselbe Nachricht erschien */
  sharedWith?: string[];
}

/** Länge, bis zu der eine Chat-Nachricht im Ereignis steht (die volle Nachricht bleibt im Chat-Verlauf) */
const CHAT_EVENT_MAX_LENGTH = 300;

/**
 * Chat-Nachricht eines Spielers im Kanal eines anderen als Ereignis. Die ID hängt an der Nachricht, damit
 * Kopien aus dem geteilten Chat und der Nachtrag beim Start dasselbe Ereignis treffen. `channelLogin` braucht
 * `attachVods`, um die Stelle im VOD des Kanals zu verlinken.
 */
export function chatEvent(message: TwitchChatMessage, players: TrackerState["players"]): TrackerEvent {
  const text = message.message.length > CHAT_EVENT_MAX_LENGTH ? `${message.message.slice(0, CHAT_EVENT_MAX_LENGTH - 1)}…` : message.message;
  return {
    id: `chat-${message.id}`,
    at: message.at,
    type: "chat",
    player: message.senderId,
    playerName: message.senderName,
    uuid: players[message.senderId]?.uuid,
    where: "twitch",
    meta: {
      channelId: message.channelId,
      channelName: message.channelName,
      channelUuid: players[message.channelId]?.uuid ?? null,
      channelLogin: players[message.channelId]?.twitchLogin ?? message.channelId,
      message: text,
    },
  };
}

/** Ereignisse für gespeicherte Chat-Nachrichten, die noch keins haben (einmal beim Start). */
export async function backfillChatEvents(): Promise<number> {
  await ensureLoaded();
  const store = g();
  const db = await getDb();
  const rows = (await db.query<ChatRow>(`SELECT id, at, sender_id, sender_name, channel_id, channel_name, message, shared_with FROM twitch_chat_messages ORDER BY at`)).rows;
  if (rows.length === 0 || !store.state) return 0;
  const inserted = await appendEvents(rows.map((row) => chatEvent(chatFromRow(row), store.state!.players)));
  store.state.eventCount += inserted.size;
  return inserted.size;
}

/**
 * Speichert eine Chat-Nachricht genau einmal. Im geteilten Chat (Stream Together) kommt dieselbe Nachricht in
 * jedem beteiligten Kanal an; alle Kopien haben dieselbe ID. Spätere Kopien ergänzen nur `shared_with`.
 * Liefert `true`, wenn die Nachricht neu war.
 */
export async function saveTwitchChatMessage(message: TwitchChatMessage): Promise<boolean> {
  const db = await getDb();
  const shared = message.sharedWith ?? [];
  const inserted = await db.query(
    `INSERT INTO twitch_chat_messages (id, at, sender_id, sender_name, channel_id, channel_name, message, shared_with)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [message.id, toDate(message.at), message.senderId, message.senderName, message.channelId, message.channelName, message.message, shared.length ? shared : null],
  );
  if (inserted.rows.length === 0) {
    if (shared.length) {
      await db.query(
        `UPDATE twitch_chat_messages
            SET shared_with = ARRAY(SELECT DISTINCT unnest(COALESCE(shared_with, '{}') || $2::text[]))
          WHERE id = $1 AND NOT (COALESCE(shared_with, '{}') @> $2::text[])`,
        [message.id, shared],
      );
    }
    return false;
  }
  return true;
}

type ChatRow = {
  id: string;
  at: Date;
  sender_id: string;
  sender_name: string;
  channel_id: string;
  channel_name: string;
  message: string;
  shared_with: string[] | null;
};
const chatFromRow = (row: ChatRow): TwitchChatMessage => ({
  id: row.id,
  at: iso(row.at)!,
  senderId: row.sender_id,
  senderName: row.sender_name,
  channelId: row.channel_id,
  channelName: row.channel_name,
  message: row.message,
  sharedWith: row.shared_with ?? [],
});

interface ChatPartner {
  id: string;
  name: string;
  count: number;
}

interface PlayerChat {
  /** Nachrichten des Spielers in fremden Chats */
  sent: TwitchChatMessage[];
  /** Nachrichten anderer Spieler im Chat dieses Spielers */
  received: TwitchChatMessage[];
  sentTotal: number;
  receivedTotal: number;
  /** In wessen Chat schreibt der Spieler am meisten? */
  writesIn: ChatPartner[];
  /** Wer schreibt am meisten in seinem Chat? */
  visitors: ChatPartner[];
}

/** Chat eines Spielers fürs Profil: beide Richtungen plus die häufigsten Partner. Nutzt die Indizes auf sender_id/channel_id. */
export async function getPlayerTwitchChat(
  id: string,
  limit = 30,
  /** Nur Nachrichten, für die das gilt (z. B. CraftAttack-Filter, lib/players/craftScope.ts); Summen und Partner zählen dann nur diese */
  keep?: (m: { at: string; senderId: string; channelId: string }) => boolean,
): Promise<PlayerChat> {
  const db = await getDb();
  const cols = "id, at, sender_id, sender_name, channel_id, channel_name, message, shared_with";
  const partners = (rows: { id: string; name: string; count: string | number }[]) => rows.map((r) => ({ id: r.id, name: r.name, count: Number(r.count) }));
  if (keep) {
    // Schlanke Zeilen aller Nachrichten prüfen, dann nur die neuesten passenden vollständig laden
    const light = await db.query<{ id: string; at: Date; sender_id: string; sender_name: string; channel_id: string; channel_name: string }>(
      `SELECT id, at, sender_id, sender_name, channel_id, channel_name FROM twitch_chat_messages
        WHERE sender_id = $1 OR channel_id = $1 ORDER BY at DESC, id DESC`,
      [id],
    );
    const ok = light.rows.filter((r) => keep({ at: r.at.toISOString(), senderId: r.sender_id, channelId: r.channel_id }));
    const tally = (rows: typeof ok, key: "channel" | "sender") => {
      const m = new Map<string, { id: string; name: string; count: number }>();
      for (const r of rows) {
        const pid = key === "channel" ? r.channel_id : r.sender_id;
        const e = m.get(pid) ?? m.set(pid, { id: pid, name: key === "channel" ? r.channel_name : r.sender_name, count: 0 }).get(pid)!;
        e.count++;
      }
      return [...m.values()].sort((a, b) => b.count - a.count);
    };
    const sentRows = ok.filter((r) => r.sender_id === id);
    const recvRows = ok.filter((r) => r.channel_id === id);
    const ids = [...new Set([...sentRows.slice(0, limit), ...recvRows.slice(0, limit)].map((r) => r.id))];
    const full = ids.length ? (await db.query<ChatRow>(`SELECT ${cols} FROM twitch_chat_messages WHERE id = ANY($1)`, [ids])).rows : [];
    const byId = new Map(full.map((r) => [r.id, r]));
    const pick = (rows: typeof ok) => rows.slice(0, limit).flatMap((r) => (byId.has(r.id) ? [chatFromRow(byId.get(r.id)!)] : []));
    const w = tally(sentRows, "channel");
    const v = tally(recvRows, "sender");
    return { sent: pick(sentRows), received: pick(recvRows), sentTotal: sentRows.length, receivedTotal: recvRows.length, writesIn: w.slice(0, 6), visitors: v.slice(0, 6) };
  }
  const [sent, received, writesIn, visitors] = await Promise.all([
    db.query<ChatRow>(`SELECT ${cols} FROM twitch_chat_messages WHERE sender_id = $1 ORDER BY at DESC, id DESC LIMIT $2`, [id, limit]),
    db.query<ChatRow>(`SELECT ${cols} FROM twitch_chat_messages WHERE channel_id = $1 ORDER BY at DESC, id DESC LIMIT $2`, [id, limit]),
    db.query<{ id: string; name: string; count: string }>(
      `SELECT channel_id AS id, max(channel_name) AS name, count(*) AS count FROM twitch_chat_messages
        WHERE sender_id = $1 GROUP BY channel_id ORDER BY count(*) DESC, max(at) DESC`,
      [id],
    ),
    db.query<{ id: string; name: string; count: string }>(
      `SELECT sender_id AS id, max(sender_name) AS name, count(*) AS count FROM twitch_chat_messages
        WHERE channel_id = $1 GROUP BY sender_id ORDER BY count(*) DESC, max(at) DESC`,
      [id],
    ),
  ]);
  const w = partners(writesIn.rows);
  const v = partners(visitors.rows);
  return {
    sent: sent.rows.map(chatFromRow),
    received: received.rows.map(chatFromRow),
    sentTotal: w.reduce((sum, p) => sum + p.count, 0),
    receivedTotal: v.reduce((sum, p) => sum + p.count, 0),
    writesIn: w.slice(0, 6),
    visitors: v.slice(0, 6),
  };
}

export async function getRecentTwitchChatMessages(limit = 50): Promise<TwitchChatMessage[]> {
  const db = await getDb();
  const rows = await db.query<ChatRow>(
    `SELECT id, at, sender_id, sender_name, channel_id, channel_name, message, shared_with
       FROM twitch_chat_messages ORDER BY at DESC, id DESC LIMIT $1`,
    [limit],
  );
  return rows.rows.map(chatFromRow);
}

/* ---------- Geteilter Chat (Stream Together) ---------- */

export interface SharedChatSession {
  key: string;
  sessionId: string | null;
  /** "api": von Twitch bestätigt, "chat": aus geteilten Nachrichten erschlossen */
  source: "api" | "chat";
  /** Beteiligte erfasste Spieler (IDs) */
  participants: string[];
  /** Weitere beteiligte Kanäle, die keine erfassten Spieler sind */
  otherCount: number;
  startedAt: string;
  lastSeenAt: string;
  endedAt: string | null;
}

type SharedRow = { key: string; session_id: string | null; source: string; participants: string[]; other_count: number; started_at: Date; last_seen_at: Date; ended_at: Date | null };
const sharedFromRow = (r: SharedRow): SharedChatSession => ({
  key: r.key,
  sessionId: r.session_id,
  source: r.source === "api" ? "api" : "chat",
  participants: r.participants,
  otherCount: r.other_count,
  startedAt: iso(r.started_at)!,
  lastSeenAt: iso(r.last_seen_at)!,
  endedAt: iso(r.ended_at),
});

export async function saveSharedChatSession(s: SharedChatSession): Promise<void> {
  const db = await getDb();
  await db.query(
    `INSERT INTO shared_chat_sessions (key, session_id, source, participants, other_count, started_at, last_seen_at, ended_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (key) DO UPDATE SET participants = EXCLUDED.participants, other_count = EXCLUDED.other_count,
       last_seen_at = EXCLUDED.last_seen_at, ended_at = EXCLUDED.ended_at`,
    [s.key, s.sessionId, s.source, s.participants, s.otherCount, toDate(s.startedAt), toDate(s.lastSeenAt), toDate(s.endedAt)],
  );
}

/** Noch laufende geteilte Chats (für den Neustart des Trackers und die Anzeige) */
export async function getActiveSharedChatSessions(): Promise<SharedChatSession[]> {
  const db = await getDb();
  return (await db.query<SharedRow>(`SELECT * FROM shared_chat_sessions WHERE ended_at IS NULL ORDER BY started_at DESC`)).rows.map(sharedFromRow);
}

/** Geteilte Chats eines Spielers, neueste zuerst */
export async function getPlayerSharedChatSessions(id: string, limit = 20): Promise<SharedChatSession[]> {
  const db = await getDb();
  return (
    await db.query<SharedRow>(`SELECT * FROM shared_chat_sessions WHERE $1 = ANY(participants) ORDER BY started_at DESC LIMIT $2`, [id, limit])
  ).rows.map(sharedFromRow);
}
