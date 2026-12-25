import "server-only";
import { getDb } from "../core/db";

/**
 * Weitere Live-Chat-Signale der Spieler-Kanäle (nicht öffentlich, nur Summen; Auswertung /vorschau/<key>/live-chat):
 * - je Kanal und Stunde (`twitch_chat_hourly`): Nachrichten, davon von Abonnenten, Moderatoren, VIPs, erste Nachricht
 *   im Kanal überhaupt (`first-msg`), Rückkehrer (`returning-chatter`), Kanalpunkte-Hervorhebungen, Power-ups
 *   (animierte/gigantische Nachrichten) sowie Nachrichten im Nur-Follower- bzw. Nur-Abo-Modus; getrennt danach, ob der
 *   Streamer gerade auf dem Server war und ob er live war (sonst Offline-Chat). Gepuffert, einmal pro Minute addiert.
 * - Hype Chat (bezahlte angeheftete Nachrichten, `twitch_chat_paid`): Betrag, Währung, Stufe
 * - Watch-Streaks (`viewermilestone`, `twitch_watch_streaks`): wie viele Streams in Folge
 * - Chat-Modi (ROOMSTATE, `twitch_chat_modes`): jede Änderung von Nur-Follower, Nur-Abo, Emote, Langsam, Unique
 */

const FLUSH_MS = 60_000;
const MAX_PENDING = 20_000;
const BATCH = 1_000;
const COLS = ["msgs", "sub_msgs", "mod_msgs", "vip_msgs", "first_msg", "first_sub", "returners", "highlights", "powerups", "fo_msgs", "fo_sub_msgs", "so_msgs"] as const;
type Col = (typeof COLS)[number];

/** Modus → Wert (-1/0 = aus; Nur-Follower: -1 aus, sonst Mindest-Follow-Minuten) */
export const MODES = { "followers-only": "fo", "subs-only": "so", "emote-only": "emote", slow: "slow", r9k: "r9k" } as const;
type Mode = (typeof MODES)[keyof typeof MODES];
export const modeOn = (mode: string, v: number) => (mode === "fo" ? v >= 0 : v > 0);

interface Bucket {
  chan: string;
  hour: number;
  on: boolean;
  live: boolean;
  c: Record<Col, number>;
}

type Globals = typeof globalThis & {
  __acChatSignals?: {
    pending: Map<string, Bucket>;
    modes: Map<string, Partial<Record<Mode, number>>>;
    timer: ReturnType<typeof setInterval> | null;
    dropped: number;
  };
};

function mem() {
  const g = globalThis as Globals;
  g.__acChatSignals ??= { pending: new Map(), modes: new Map(), timer: null, dropped: 0 };
  return g.__acChatSignals;
}

const flag = (v: string | undefined) => v === "1";
const hasBadge = (badges: string | undefined, b: string) => new RegExp(`(?:^|,)${b}/`).test(badges ?? "");

function modeActive(chan: string, mode: Mode) {
  const v = mem().modes.get(chan)?.[mode];
  return v != null && modeOn(mode, v);
}

/** Eine Chat-Nachricht (keine Kopie aus geteiltem Chat) im Kanal des Spielers `chan` */
export function noteChatSignals(chan: string, tags: Record<string, string>, at: number, onServer: boolean, live: boolean) {
  if (!Number.isFinite(at)) return;
  const m = mem();
  const hour = Math.floor(at / 3600_000) * 3600_000;
  const key = `${chan}|${hour}|${onServer ? 1 : 0}|${live ? 1 : 0}`;
  let b = m.pending.get(key);
  if (!b) {
    if (m.pending.size >= MAX_PENDING) {
      m.dropped++;
      return;
    }
    b = { chan, hour, on: onServer, live, c: Object.fromEntries(COLS.map((k) => [k, 0])) as Record<Col, number> };
    m.pending.set(key, b);
  }
  const sub = flag(tags.subscriber) || hasBadge(tags.badges, "subscriber") || hasBadge(tags.badges, "founder");
  const msgId = tags["msg-id"] ?? "";
  b.c.msgs++;
  if (sub) b.c.sub_msgs++;
  if (flag(tags.mod) || hasBadge(tags.badges, "moderator")) b.c.mod_msgs++;
  if (flag(tags.vip) || hasBadge(tags.badges, "vip")) b.c.vip_msgs++;
  if (flag(tags["first-msg"])) {
    b.c.first_msg++;
    if (sub) b.c.first_sub++;
  }
  if (flag(tags["returning-chatter"])) b.c.returners++;
  if (msgId === "highlighted-message" || msgId === "skip-subs-mode-message") b.c.highlights++;
  if (msgId === "gigantified-emote-message" || msgId === "animated-message") b.c.powerups++;
  if (modeActive(chan, "fo")) {
    b.c.fo_msgs++;
    if (sub) b.c.fo_sub_msgs++;
  }
  if (modeActive(chan, "so")) b.c.so_msgs++;
  m.timer ??= setInterval(() => void flushChatSignals(), FLUSH_MS);
}

/** Hype Chat: bezahlte angeheftete Nachricht (Tags `pinned-chat-paid-*`) */
export async function recordPaidChat(id: string | undefined, chan: string, user: string | undefined, tags: Record<string, string>, at: number, onServer: boolean, live: boolean) {
  const raw = Number(tags["pinned-chat-paid-amount"]);
  if (!id || !Number.isFinite(raw) || raw <= 0) return;
  const exp = Number(tags["pinned-chat-paid-exponent"]);
  const amount = raw / 10 ** (Number.isFinite(exp) && exp >= 0 && exp <= 4 ? exp : 2);
  const db = await getDb();
  await db.query(
    `INSERT INTO twitch_chat_paid (id, at, channel_id, user_id, amount, currency, level, on_server, live) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO NOTHING`,
    [id, new Date(at), chan, user ?? null, amount, tags["pinned-chat-paid-currency"] || null, tags["pinned-chat-paid-level"] || null, onServer, live],
  );
}

/** Watch-Streak (USERNOTICE `viewermilestone`, Kategorie `watch-streak`) */
export async function recordWatchStreak(id: string | undefined, chan: string, tags: Record<string, string>, at: number, onServer: boolean, live: boolean) {
  if (!id || tags["msg-param-category"] !== "watch-streak") return;
  const streak = Number(tags["msg-param-value"]);
  if (!Number.isInteger(streak) || streak <= 0 || streak > 100_000) return;
  const db = await getDb();
  await db.query(
    `INSERT INTO twitch_watch_streaks (id, at, channel_id, user_id, streak, on_server, live) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
    [id, new Date(at), chan, tags["user-id"] ?? null, streak, onServer, live],
  );
}

/** ROOMSTATE: Änderungen der Chat-Modi speichern (beim Beitritt kommt der volle Zustand, danach nur Änderungen) */
export async function recordRoomState(chan: string, tags: Record<string, string>, at: number) {
  const m = mem();
  const cur = m.modes.get(chan) ?? {};
  const rows: [Mode, number][] = [];
  for (const [tag, mode] of Object.entries(MODES) as [string, Mode][]) {
    if (tags[tag] == null || tags[tag] === "") continue;
    const v = Number(tags[tag]);
    if (!Number.isFinite(v) || cur[mode] === v) continue;
    cur[mode] = v;
    rows.push([mode, v]);
  }
  m.modes.set(chan, cur);
  if (!rows.length) return;
  const db = await getDb();
  const values: unknown[] = [];
  const ph = rows.map(([mode, v], k) => {
    values.push(chan, new Date(at), mode, v);
    return `($${k * 4 + 1}, $${k * 4 + 2}, $${k * 4 + 3}, $${k * 4 + 4})`;
  });
  await db.query(`INSERT INTO twitch_chat_modes (channel_id, at, mode, value) VALUES ${ph.join(", ")} ON CONFLICT DO NOTHING`, values);
}

export async function flushChatSignals() {
  const m = mem();
  if (m.dropped) {
    console.warn(`[chat-signale] Puffer voll, ${m.dropped} Nachrichten nicht gezählt`);
    m.dropped = 0;
  }
  if (!m.pending.size) return;
  const rows = [...m.pending.values()];
  m.pending.clear();
  try {
    const db = await getDb();
    const n = 4 + COLS.length;
    for (let i = 0; i < rows.length; i += BATCH) {
      const part = rows.slice(i, i + BATCH);
      const values: unknown[] = [];
      const ph = part.map((r, k) => {
        values.push(r.chan, new Date(r.hour), r.on, r.live, ...COLS.map((c) => r.c[c]));
        return `(${Array.from({ length: n }, (_, j) => `$${k * n + j + 1}`).join(", ")})`;
      });
      await db.query(
        `INSERT INTO twitch_chat_hourly (channel_id, hour, on_server, live, ${COLS.join(", ")}) VALUES ${ph.join(", ")}
         ON CONFLICT (channel_id, hour, on_server, live) DO UPDATE SET ${COLS.map((c) => `${c} = twitch_chat_hourly.${c} + EXCLUDED.${c}`).join(", ")}`,
        values,
      );
    }
  } catch (e) {
    // Beim nächsten Mal erneut versuchen: zurück in den Puffer addieren
    for (const r of rows) {
      const key = `${r.chan}|${r.hour}|${r.on ? 1 : 0}|${r.live ? 1 : 0}`;
      const p = m.pending.get(key);
      if (p) for (const c of COLS) p.c[c] += r.c[c];
      else if (m.pending.size < MAX_PENDING) m.pending.set(key, r);
    }
    console.error("[chat-signale] Speichern fehlgeschlagen:", e instanceof Error ? e.message : e);
  }
}
