import "server-only";
import { getDb } from "../core/db";

/**
 * Gelöschte Chat-Nachrichten in den Spieler-Kanälen (Live-IRC, lib/twitch/twitchIrc.ts). NICHT ÖFFENTLICH: Das ist
 * Zuschauerchat (Regel: Zuschauerchat nie zeigen) und wird nur gespeichert, auf keiner Seite angezeigt.
 *
 * - CLEARMSG (Mod löscht eine Nachricht): Twitch schickt den Text mit → eine Zeile `kind = 'msg'`.
 * - CLEARCHAT mit Nutzer (Timeout/Bann): ohne Text. Twitch blendet alle Nachrichten des Nutzers aus; gespeichert werden
 *   die, die noch im Kurzzeitpuffer liegen (RECENT_MS), sonst eine Zeile ohne Text. `kind = 'timeout' | 'ban'`.
 * - CLEARCHAT ohne Nutzer (/clear): eine Zeile `kind = 'clear'` ohne Text.
 *
 * Der Puffer hält nur Nachrichten der letzten Minuten je Kanal (begrenzt, Heap 280 MB im Tracker).
 */

/** So lange bleibt eine Nachricht im Puffer, um sie einem Timeout/Bann zuordnen zu können */
const RECENT_MS = 10 * 60_000;
const MAX_PER_CHANNEL = 300;
const MAX_CHANNELS = 200;

export interface RecentMsg {
  id: string;
  userId: string;
  login: string;
  text: string;
  at: number;
}

type Globals = typeof globalThis & { __acChatRecent?: Map<string, RecentMsg[]> };
function buffer(): Map<string, RecentMsg[]> {
  const gl = globalThis as Globals;
  return (gl.__acChatRecent ??= new Map());
}

/** Jede Nachricht (Ursprungskanal) kurz merken */
export function rememberRecent(channelId: string, m: RecentMsg) {
  const b = buffer();
  let list = b.get(channelId);
  if (!list) {
    if (b.size >= MAX_CHANNELS) b.delete(b.keys().next().value!);
    b.set(channelId, (list = []));
  }
  list.push(m);
  const cut = m.at - RECENT_MS;
  let drop = 0;
  while (drop < list.length && (list[drop].at < cut || list.length - drop > MAX_PER_CHANNEL)) drop++;
  if (drop) list.splice(0, drop);
}

export interface Deleted {
  id: string;
  channelId: string;
  /** Zeitpunkt der Nachricht (ms), falls bekannt */
  at: number | null;
  deletedAt: number;
  kind: "msg" | "timeout" | "ban" | "clear";
  userId: string | null;
  login: string | null;
  text: string | null;
  /** Timeout-Dauer in Sekunden */
  duration: number | null;
}

async function save(rows: Deleted[]) {
  if (!rows.length) return;
  const db = await getDb();
  for (const r of rows)
    await db.query(
      `INSERT INTO twitch_chat_deleted (id, channel_id, at, deleted_at, kind, user_id, login, message, duration_s)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING`,
      [r.id, r.channelId, r.at === null ? null : new Date(r.at), new Date(r.deletedAt), r.kind, r.userId, r.login, r.text, r.duration],
    );
}

/** CLEARMSG: eine Nachricht gelöscht (Text kommt mit) */
export async function recordClearMsg(channelId: string, tags: Record<string, string>, text: string | null) {
  const target = tags["target-msg-id"];
  if (!target) return;
  const deletedAt = Number(tags["tmi-sent-ts"]) || Date.now();
  const hit = buffer().get(channelId)?.find((m) => m.id === target);
  await save([{ id: target, channelId, at: hit?.at ?? null, deletedAt, kind: "msg", userId: hit?.userId ?? null, login: tags.login || hit?.login || null, text: text ?? hit?.text ?? null, duration: null }]);
}

/** CLEARCHAT: Timeout/Bann eines Nutzers (Login im Text) oder ganzer Chat geleert */
export async function recordClearChat(channelId: string, tags: Record<string, string>, login: string | null) {
  const deletedAt = Number(tags["tmi-sent-ts"]) || Date.now();
  const userId = tags["target-user-id"] || null;
  if (!userId) {
    await save([{ id: `clear:${channelId}:${deletedAt}`, channelId, at: null, deletedAt, kind: "clear", userId: null, login: null, text: null, duration: null }]);
    return;
  }
  const dur = Number(tags["ban-duration"]);
  const kind = tags["ban-duration"] ? "timeout" : "ban";
  const duration = Number.isFinite(dur) && dur > 0 ? dur : null;
  const hits = (buffer().get(channelId) ?? []).filter((m) => m.userId === userId && m.at <= deletedAt + 1000);
  const base = { channelId, deletedAt, kind, userId, duration } as const;
  await save(
    hits.length
      ? hits.map((m) => ({ ...base, id: m.id, at: m.at, login: m.login, text: m.text }))
      : [{ ...base, id: `${kind}:${channelId}:${userId}:${deletedAt}`, at: null, login, text: null }],
  );
}
