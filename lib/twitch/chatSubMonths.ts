import "server-only";
import { getDb } from "../core/db";

/**
 * Genaue Abo-Dauer der Chatter (nicht öffentlich, nur für Summen): Twitch schickt im Live-Chat bei jeder Nachricht
 * `badge-info=subscriber/27` (bzw. `founder/27`) mit den Abo-Monaten insgesamt. Das sichtbare Abzeichen
 * (`badges=subscriber/24`) ist nur die Stufe des Kanals; die VOD-Chats liefern nur diese Stufe.
 * Gespeichert wird je Kanal und Chatter eine Zeile (`twitch_chat_sub_months`): höchste gesehene Monatszahl, Stufe
 * (1000/2000/3000 aus der Abzeichen-Version), Founder, erstes und letztes Sehen. Gepuffert, einmal pro Minute
 * geschrieben; der Puffer ist begrenzt.
 */

const FLUSH_MS = 60_000;
const MAX_PENDING = 20_000;
const BATCH = 2_000;

interface Row {
  chan: string;
  user: string;
  login: string;
  months: number;
  plan: string | null;
  founder: boolean;
  first: number;
  last: number;
}

type Globals = typeof globalThis & {
  __acChatSubMonths?: { pending: Map<string, Row>; timer: ReturnType<typeof setInterval> | null; dropped: number };
};

function mem() {
  const g = globalThis as Globals;
  g.__acChatSubMonths ??= { pending: new Map(), timer: null, dropped: 0 };
  return g.__acChatSubMonths;
}

/** `badge-info` und `badges` einer Nachricht → Monate, Stufe, Founder (null ohne Abo) */
export function parseSubBadge(badgeInfo: string | undefined, badges: string | undefined): { months: number; plan: string | null; founder: boolean } | null {
  if (!badgeInfo) return null;
  const m = badgeInfo.match(/(?:^|,)(subscriber|founder)\/(\d+)/);
  const months = m ? Number(m[2]) : 0;
  if (!m || !Number.isInteger(months) || months <= 0 || months > 1000) return null;
  const v = Number(badges?.match(/(?:^|,)subscriber\/(\d+)/)?.[1]);
  const plan = !Number.isFinite(v) ? null : v >= 3000 ? "3000" : v >= 2000 ? "2000" : "1000";
  return { months, plan, founder: m[1] === "founder" || /(?:^|,)founder\//.test(badges ?? "") };
}

/** Eine Chat-Nachricht im Kanal des Spielers `chan` (Twitch-Nutzer-ID `user`) */
export function noteSubMonths(chan: string, user: string | undefined, login: string, tags: Record<string, string>, at: number) {
  if (!user || !Number.isFinite(at)) return;
  const sub = parseSubBadge(tags["badge-info"], tags.badges);
  if (!sub) return;
  const m = mem();
  const key = `${chan}|${user}`;
  const p = m.pending.get(key);
  if (p) {
    p.months = Math.max(p.months, sub.months);
    p.plan = sub.plan ?? p.plan;
    p.founder ||= sub.founder;
    p.login = login;
    p.first = Math.min(p.first, at);
    p.last = Math.max(p.last, at);
  } else if (m.pending.size < MAX_PENDING) {
    m.pending.set(key, { chan, user, login, ...sub, first: at, last: at });
  } else {
    m.dropped++;
  }
  m.timer ??= setInterval(() => void flushSubMonths(), FLUSH_MS);
}

export async function flushSubMonths() {
  const m = mem();
  if (m.dropped) {
    console.warn(`[chat-abo] Puffer voll, ${m.dropped} Meldungen übersprungen`);
    m.dropped = 0;
  }
  if (!m.pending.size) return;
  const rows = [...m.pending.values()];
  m.pending.clear();
  try {
    const db = await getDb();
    for (let i = 0; i < rows.length; i += BATCH) {
      const part = rows.slice(i, i + BATCH);
      const values: unknown[] = [];
      const ph = part.map((r, k) => {
        values.push(r.chan, r.user, r.login, r.months, r.plan, r.founder, new Date(r.first), new Date(r.last));
        const o = k * 8;
        return `($${o + 1}, $${o + 2}, $${o + 3}, $${o + 4}, $${o + 5}, $${o + 6}, $${o + 7}, $${o + 8})`;
      });
      await db.query(
        `INSERT INTO twitch_chat_sub_months (channel_id, user_id, login, months, plan, founder, first_at, last_at) VALUES ${ph.join(", ")}
         ON CONFLICT (channel_id, user_id) DO UPDATE SET
           login = EXCLUDED.login,
           months = GREATEST(twitch_chat_sub_months.months, EXCLUDED.months),
           plan = COALESCE(EXCLUDED.plan, twitch_chat_sub_months.plan),
           founder = twitch_chat_sub_months.founder OR EXCLUDED.founder,
           first_at = LEAST(twitch_chat_sub_months.first_at, EXCLUDED.first_at),
           last_at = GREATEST(twitch_chat_sub_months.last_at, EXCLUDED.last_at)`,
        values,
      );
    }
  } catch (e) {
    // Beim nächsten Mal erneut versuchen (Puffergrenze gilt weiter)
    for (const r of rows) if (m.pending.size < MAX_PENDING && !m.pending.has(`${r.chan}|${r.user}`)) m.pending.set(`${r.chan}|${r.user}`, r);
    console.error("[chat-abo] Speichern fehlgeschlagen:", e instanceof Error ? e.message : e);
  }
}
