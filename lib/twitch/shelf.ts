import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import type { TrackerState } from "../core/types";

/**
 * Twitch-Streamer-Regal („My Streamer Shelf“ auf der Kanal-Startseite): wen ein Streamer auf Twitch empfiehlt.
 * Schnappschüsse von Hand per scripts/twitch-shelf.mjs (Tabelle twitch_shelf); hier der neueste, auf Spieler
 * abgebildet. Das Regal pflegt der Streamer selbst (oder lässt Team-Mitglieder automatisch einsetzen).
 */

export interface Shelf {
  /** Zeitpunkt des Schnappschusses (ms), null = noch keiner */
  at: number | null;
  /** Spieler-ID → empfohlene Spieler (Reihenfolge wie im Regal) */
  recommends: Map<string, string[]>;
  /** Spieler-ID → Spieler, die ihn empfehlen */
  recommendedBy: Map<string, string[]>;
  /** Spieler mit Regal (auch ohne Teilnehmer darin) */
  withShelf: Set<string>;
  /** Login → Anzahl Empfehlungen außerhalb der Teilnehmer (Gäste usw.) */
  others: Map<string, string[]>;
  /** "von|zu" → erster Schnappschuss mit dieser Empfehlung (ms) */
  since: Map<string, number>;
}

const swr = createSwrCache("twitch/shelf", { maxEntries: 2 });

async function loadRaw(): Promise<{ at: number | null; rows: { login: string; target: string; since: number }[] }> {
  const db = await getDb();
  try {
    // since = erster Schnappschuss, in dem die Empfehlung (ohne Unterbrechung bis heute nicht nötig) vorkam
    const r = await db.query<{ at: Date; login: string; target: string; since: Date }>(
      `SELECT s.at, s.login, s.target,
              (SELECT min(f.at) FROM twitch_shelf f WHERE f.login = s.login AND f.target = s.target) AS since
         FROM twitch_shelf s WHERE s.at = (SELECT max(at) FROM twitch_shelf) ORDER BY s.login, s.pos`,
    );
    return { at: r.rows[0]?.at.getTime() ?? null, rows: r.rows.map((x) => ({ login: x.login, target: x.target, since: x.since.getTime() })) };
  } catch {
    return { at: null, rows: [] };
  }
}

export async function getShelf(state: TrackerState): Promise<Shelf> {
  const raw = await swr("shelf", 10 * 60_000, loadRaw);
  const byLogin = new Map<string, string>();
  for (const p of Object.values(state.players)) {
    if (p.twitchLogin) byLogin.set(p.twitchLogin.toLowerCase(), p.id);
  }
  const recommends = new Map<string, string[]>();
  const recommendedBy = new Map<string, string[]>();
  const withShelf = new Set<string>();
  const others = new Map<string, string[]>();
  const since = new Map<string, number>();
  for (const r of raw.rows) {
    const from = byLogin.get(r.login);
    const to = byLogin.get(r.target);
    if (from) withShelf.add(from);
    if (!to) {
      if (from) others.set(r.target, [...(others.get(r.target) ?? []), from]);
      continue;
    }
    if (!from || from === to) continue;
    recommends.set(from, [...(recommends.get(from) ?? []), to]);
    recommendedBy.set(to, [...(recommendedBy.get(to) ?? []), from]);
    since.set(`${from}|${to}`, r.since);
  }
  return { at: raw.at, recommends, recommendedBy, withShelf, others, since };
}

/**
 * Paare aus dem Regal für das Netz: [a, b, a empfiehlt b, b empfiehlt a, seit (ms)] mit a < b. „seit“ = frühester
 * Schnappschuss, in dem eine der beiden Empfehlungen vorkam (vorher gibt es keine Regal-Daten).
 */
export async function shelfPairs(state: TrackerState): Promise<[string, string, number, number, number][]> {
  const { recommends, since } = await getShelf(state);
  const m = new Map<string, [string, string, number, number, number]>();
  for (const [x, list] of recommends)
    for (const y of list) {
      const [a, b] = x < y ? [x, y] : [y, x];
      const k = `${a}|${b}`;
      const t = since.get(`${x}|${y}`) ?? 0;
      const e = m.get(k) ?? m.set(k, [a, b, 0, 0, t]).get(k)!;
      if (x === a) e[2] = 1;
      else e[3] = 1;
      e[4] = Math.min(e[4], t);
    }
  return [...m.values()];
}
