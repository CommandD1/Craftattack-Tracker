import "server-only";
import { snapshot } from "../core/snapshots";

/** Vorberechnete Netze werden so oft erneuert (wie in lib/viewers/viewerMigration.ts) */
const SNAPSHOT_MS = 10 * 60_000;
import { getDb } from "../core/db";
import { emptyLink, type LinkCounts } from "./connectionWeights";
import { mentionMatcher, titleSeconds } from "./titleMentions";
import { shelfPairs } from "../twitch/shelf";
import { berlinDay, splitByBerlinDay } from "../core/berlin";
import { addClans, type DailyNetwork } from "./dailyNetwork";
import { clanDays } from "./clans";
import { shiftDay } from "../core/days";
import { getState } from "../core/store";
import { loadAllSessions } from "../players/sessions";
import { caPairTest, caSpans, onlineIndex, type CaMode } from "../players/onlineSpans";
import { getCostreamSpans } from "../twitch/costreamPairs";

/** Zeiträume für die Netz-Seiten */
export const NETWORK_RANGES: { key: string; label: string; hours: number | null }[] = [
  { key: "24h", label: "24 Std", hours: 24 },
  { key: "7d", label: "7 Tage", hours: 7 * 24 },
  { key: "alle", label: "Staffel", hours: null },
];

export interface NetworkNode {
  id: string;
  name: string;
  uuid: string;
  online: boolean;
  live: boolean;
}

/**
 * Voicechat-Zeit je Paar und Tag aus den Sitzungen (voice_session, lib/voice/voiceChat.ts: `meta.with` + `meta.withMin`).
 * Jedes Paar steht in den Sitzungen beider Spieler; je Tag zählt der größere Wert, damit nichts doppelt zählt.
 * → Map "a|b|Tag" (a < b) → Sekunden
 */
async function voicePairDays(since: Date): Promise<Map<string, number>> {
  const db = await getDb();
  const { rows } = await db.query<{ player: string; at: Date; w: string | null; m: string | null }>(
    `SELECT player, at, meta->>'with' AS w, meta->>'withMin' AS m FROM events WHERE type = 'voice_session' AND at >= $1 AND player IS NOT NULL`,
    [since],
  );
  const side = new Map<string, [number, number]>(); // "a|b|Tag" → [Sekunden aus Sicht a, aus Sicht b]
  for (const r of rows) {
    if (!r.w || !r.m) continue;
    const ws = r.w.split(","), ms = r.m.split(",").map(Number);
    const day = berlinDay(r.at.getTime());
    ws.forEach((o, i) => {
      if (!o || o === r.player || !(ms[i] > 0)) return;
      const [a, b] = r.player < o ? [r.player, o] : [o, r.player];
      const k = `${a}|${b}|${day}`;
      const v = side.get(k) ?? side.set(k, [0, 0]).get(k)!;
      v[r.player === a ? 0 : 1] += ms[i] * 60;
    });
  }
  return new Map([...side].map(([k, [x, y]]) => [k, Math.max(x, y)]));
}

/** Verbindung zweier Spieler über Twitch: Raids, geteilte Chats, Namen im Stream-Titel und Nachrichten im Chat des anderen. */
export interface ConnectionEdge extends LinkCounts {
  last: string;
}

/** Raids, geteilte Chats und Chat-Nachrichten seit `hours` Stunden (null = gesamte Erfassung), zu Paaren zusammengefasst. */
export async function getConnections(hours: number | null): Promise<ConnectionEdge[]> {
  const db = await getDb();
  const since = hours === null ? new Date(0) : new Date(Date.now() - hours * 3600_000);
  const [raids, chats, messages, streams, players, voice, costream] = await Promise.all([
    db.query<{ src: string; dst: string; n: number; last: Date }>(
      `SELECT player AS src, meta->>'raidTargetPlayerId' AS dst, count(*)::int AS n, max(at) AS last
         FROM events
        WHERE type = 'raid' AND at >= $1 AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL
        GROUP BY 1, 2`,
      [since],
    ),
    db.query<{ participants: string[]; started_at: Date; last_seen_at: Date; ended_at: Date | null }>(
      `SELECT participants, started_at, last_seen_at, ended_at
         FROM shared_chat_sessions
        WHERE coalesce(ended_at, now()) >= $1 AND cardinality(participants) > 1`,
      [since],
    ),
    // Nur der Kanal, in dem geschrieben wurde; Kopien im geteilten Chat (shared_with) zählen nicht extra
    db.query<{ src: string; dst: string; n: number; last: Date }>(
      `SELECT sender_id AS src, channel_id AS dst, count(*)::int AS n, max(at) AS last
         FROM twitch_chat_messages
        WHERE at >= $1 AND sender_id <> channel_id
        GROUP BY 1, 2`,
      [since],
    ),
    // Titel ab Stream-Start und bei jedem Wechsel; ein Abschnitt vor `since` kann noch hineinreichen (bis 72 Std)
    db.query<{ player: string; at: Date; title: string | null }>(
      `SELECT player, at, CASE WHEN type = 'stream_end' THEN NULL ELSE coalesce(meta->>'title', '') END AS title
         FROM events
        WHERE type IN ('stream_start', 'stream_title', 'stream_end') AND player IS NOT NULL AND at >= $1`,
      [new Date(since.getTime() - 72 * 3600_000)],
    ),
    db.query<{ id: string; name: string; twitch_login: string | null; live: boolean }>(`SELECT id, name, twitch_login, live IS NOT NULL AS live FROM players`),
    voicePairDays(since),
    getCostreamSpans(),
  ]);

  const pairs = new Map<string, ConnectionEdge>();
  const pair = (x: string, y: string) => {
    const [a, b] = x < y ? [x, y] : [y, x];
    const key = `${a}|${b}`;
    let e = pairs.get(key);
    if (!e)
      pairs.set(
        key,
        (e = { ...emptyLink(a, b), last: new Date(0).toISOString() }),
      );
    return e;
  };
  const touch = (e: ConnectionEdge, at: Date) => {
    if (at.toISOString() > e.last) e.last = at.toISOString();
  };

  for (const r of raids.rows) {
    if (r.src === r.dst) continue;
    const e = pair(r.src, r.dst);
    if (r.src === e.a) e.raidsAB += r.n;
    else e.raidsBA += r.n;
    touch(e, r.last);
  }
  for (const s of chats.rows) {
    const ids = [...new Set(s.participants)].sort();
    // Bei aus dem Chat erschlossenen Sessions ist last_seen_at der letzte Hinweis; laufende zählen bis jetzt
    const end = s.ended_at ?? new Date();
    const seconds = Math.max(0, Math.round((end.getTime() - Math.max(s.started_at.getTime(), since.getTime())) / 1000));
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const e = pair(ids[i], ids[j]);
        e.chats++;
        e.chatSeconds += seconds;
        if (!s.ended_at) e.now = true;
        touch(e, s.last_seen_at);
      }
  }
  const match = mentionMatcher(players.rows.map((p) => ({ id: p.id, name: p.name, twitchLogin: p.twitch_login })));
  const live = new Set(players.rows.filter((p) => p.live).map((p) => p.id));
  const titles = titleSeconds(
    streams.rows.map((r) => ({ player: r.player, at: r.at.getTime(), title: r.title })),
    match,
    since.getTime(),
    Date.now(),
    live,
  );
  for (const [key, t] of titles) {
    const [src, dst] = key.split("|");
    const e = pair(src, dst);
    if (src === e.a) e.titleAB += t.seconds;
    else e.titleBA += t.seconds;
    touch(e, new Date(t.last));
  }
  for (const m of messages.rows) {
    const e = pair(m.src, m.dst);
    if (m.src === e.a) e.msgsAB += m.n;
    else e.msgsBA += m.n;
    touch(e, m.last);
  }
  for (const [k, s] of voice) {
    const [a, b] = k.split("|");
    const e = pair(a, b);
    e.voiceSeconds = (e.voiceSeconds ?? 0) + s;
  }
  for (const c of costream) {
    const from = Math.max(c.from, since.getTime());
    if (c.to <= from) continue;
    const e = pair(c.a, c.b);
    e.costreamSeconds = (e.costreamSeconds ?? 0) + Math.round((c.to - from) / 1000);
    touch(e, new Date(c.to));
  }
  return [...pairs.values()];
}

/**
 * Netz für die Seiten: nur erfasste Spieler, an den Browser gehen nur die Zählwerte (gewichtet wird dort).
 * `nodes` enthält alle erfassten Spieler, auch ohne Verbindung (für Suche und „alle Spieler“-Ansichten).
 */
/**
 * Netz für die Seiten. Für die Zeiträume der Seiten (24 Std, 7 Tage, Staffel) vom Tracker alle 10 Minuten
 * vorberechnet (lib/core/snapshots.ts); `at` sagt, wie alt das Ergebnis ist.
 */
export async function getNetwork(hours: number | null): Promise<{ nodes: NetworkNode[]; edges: LinkCounts[]; at: number }> {
  if (!NETWORK_RANGES.some((r) => r.hours === hours)) return { ...(await computeNetwork(hours)), at: Date.now() };
  const { value, at } = await snapshot(`network:${hours ?? "alle"}`, () => computeNetwork(hours), SNAPSHOT_MS);
  return { ...value, at };
}

async function computeNetwork(hours: number | null): Promise<{ nodes: NetworkNode[]; edges: LinkCounts[] }> {
  // getState statt loadTracker: läuft auch im Hintergrund des Trackers (ohne Seitenanfrage)
  const [state, all] = await Promise.all([getState(), getConnections(hours)]);
  const linked: LinkCounts[] = all
    .filter((e) => state.players[e.a] && state.players[e.b])
    .map((e) => {
      const { last, ...counts } = e;
      void last;
      return counts;
    });
  // Twitch-Regal: aktueller Stand, gilt für jeden Zeitraum
  const byPair = new Map(linked.map((e) => [`${e.a}|${e.b}`, e]));
  for (const [a, b, ab, ba] of await shelfPairs(state)) {
    const k = `${a}|${b}`;
    const e = byPair.get(k) ?? emptyLink(a, b);
    byPair.set(k, e);
    e.shelfAB = ab;
    e.shelfBA = ba;
  }
  // Clantag: die Tage des Zeitraums
  const today = berlinDay(Date.now());
  const days = [today];
  while (days.length < (hours === null ? 365 : Math.ceil(hours / 24))) days.unshift(shiftDay(days[0], -1));
  const ids = Object.keys(state.players);
  addClans(byPair, ids, await clanDays(ids, days), days.length, 0, days.length - 1);
  const nodes = Object.values(state.players).map((p) => ({ id: p.id, name: p.name, uuid: p.uuid, online: p.online, live: Boolean(p.live) }));
  return { nodes, edges: [...byPair.values()] };
}

/**
 * Netz je Tag (Gruppen über die Zeit), vom Tracker alle 10 Minuten vorberechnet. `mode` (siehe CaMode): `einer` nur,
 * was geschah, während mindestens einer der beiden auf dem Server war, `beide` nur, während beide gleichzeitig online
 * waren (Raid, Nachricht: zu dem Zeitpunkt; geteilter Chat und Titel: nur diese Zeit). Wer nicht mehr spielt, verliert
 * so seine Twitch-Verbindungen danach.
 */
export async function getDailyNetwork(mode: CaMode = "alle"): Promise<{ nodes: NetworkNode[]; daily: DailyNetwork; at: number }> {
  const key = mode === "alle" ? "daily-network" : mode === "einer" ? "daily-network:server" : "daily-network:beide";
  const { value, at } = await snapshot(key, () => computeDailyNetwork(mode), SNAPSHOT_MS);
  return { ...value, at };
}

/** Index des ersten Tages ≥ day (sonst der letzte Tag), damit eine Regal-Empfehlung ab dann zählt */
function shelfDay(days: string[], day: string): number {
  const i = days.findIndex((d) => d >= day);
  return i < 0 ? Math.max(0, days.length - 1) : i;
}

async function computeDailyNetwork(mode: CaMode): Promise<{ nodes: NetworkNode[]; daily: DailyNetwork }> {
  const db = await getDb();
  const now = Date.now();
  const online = mode === "alle" ? null : onlineIndex(await loadAllSessions(), now);
  const pairOk = caPairTest(online, mode);
  const [state, raidRows, chats, messageRows, streams, players, voice, costream] = await Promise.all([
    getState(),
    db.query<{ src: string; dst: string; at: Date }>(
      `SELECT player AS src, meta->>'raidTargetPlayerId' AS dst, at
         FROM events
        WHERE type = 'raid' AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL`,
    ),
    db.query<{ participants: string[]; started_at: Date; ended_at: Date | null }>(
      `SELECT participants, started_at, ended_at FROM shared_chat_sessions WHERE cardinality(participants) > 1`,
    ),
    db.query<{ src: string; dst: string; at: Date }>(`SELECT sender_id AS src, channel_id AS dst, at FROM twitch_chat_messages WHERE sender_id <> channel_id`),
    db.query<{ player: string; at: Date; title: string | null }>(
      `SELECT player, at, CASE WHEN type = 'stream_end' THEN NULL ELSE coalesce(meta->>'title', '') END AS title
         FROM events
        WHERE type IN ('stream_start', 'stream_title', 'stream_end') AND player IS NOT NULL`,
    ),
    db.query<{ id: string; name: string; twitch_login: string | null; live: boolean }>(`SELECT id, name, twitch_login, live IS NOT NULL AS live FROM players`),
    voicePairDays(new Date(0)),
    getCostreamSpans(mode === "alle" ? "alle" : "ca"),
  ]);
  const known = (id: string) => Boolean(state.players[id]);
  // Je Tag zählen; mit Filter nur, wenn einer bzw. beide zu dem Zeitpunkt online waren
  const count = (rows: { src: string; dst: string; at: Date }[]) => {
    const m = new Map<string, { src: string; dst: string; day: string; n: number }>();
    for (const r of rows) {
      const t = r.at.getTime();
      if (pairOk && !pairOk(r.src, r.dst, t)) continue;
      const day = berlinDay(t);
      const k = `${r.src}|${r.dst}|${day}`;
      const e = m.get(k) ?? m.set(k, { src: r.src, dst: r.dst, day, n: 0 }).get(k)!;
      e.n++;
    }
    return [...m.values()];
  };
  const raids = { rows: count(raidRows.rows) };
  const messages = { rows: count(messageRows.rows) };
  // Zeile je Tag und Paar
  const rows = new Map<string, LinkCounts & { day: string }>();
  const row = (day: string, x: string, y: string) => {
    const [a, b] = x < y ? [x, y] : [y, x];
    const k = `${day}|${a}|${b}`;
    return rows.get(k) ?? rows.set(k, { ...emptyLink(a, b), day }).get(k)!;
  };
  for (const r of raids.rows) {
    if (r.src === r.dst || !known(r.src) || !known(r.dst)) continue;
    const e = row(r.day, r.src, r.dst);
    if (r.src === e.a) e.raidsAB += r.n;
    else e.raidsBA += r.n;
  }
  for (const m of messages.rows) {
    if (!known(m.src) || !known(m.dst)) continue;
    const e = row(m.day, m.src, m.dst);
    if (m.src === e.a) e.msgsAB += m.n;
    else e.msgsBA += m.n;
  }
  const nowPairs: [string, string][] = [];
  for (const s of chats.rows) {
    const ids = [...new Set(s.participants)].filter(known).sort();
    const end = (s.ended_at ?? new Date()).getTime();
    const start = s.started_at.getTime();
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const parts = caSpans(online, mode, ids[i], ids[j], start, end);
        if (!parts.length) continue;
        row(berlinDay(parts[0][0]), ids[i], ids[j]).chats++;
        for (const [pa, pb] of parts)
          splitByBerlinDay(pa, pb, (day, a, b) => {
            row(day, ids[i], ids[j]).chatSeconds += Math.round((b - a) / 1000);
          });
        if (!s.ended_at && (!pairOk || pairOk(ids[i], ids[j], now))) nowPairs.push([ids[i], ids[j]]);
      }
  }
  const match = mentionMatcher(players.rows.map((p) => ({ id: p.id, name: p.name, twitchLogin: p.twitch_login })));
  const live = new Set(players.rows.filter((p) => p.live).map((p) => p.id));
  titleSeconds(
    streams.rows.map((r) => ({ player: r.player, at: r.at.getTime(), title: r.title })),
    match,
    0,
    Date.now(),
    live,
    (key, day, seconds) => {
      const [src, dst] = key.split("|");
      if (!known(src) || !known(dst)) return;
      const e = row(day, src, dst);
      if (src === e.a) e.titleAB += seconds;
      else e.titleBA += seconds;
    },
    online ? (src, dst, from, to) => caSpans(online, mode, src, dst, from, to) : undefined,
  );
  // Voicechat: immer auf dem Server (die Gruppe gibt es nur dort), zählt also in jedem Modus
  for (const [k, s] of voice) {
    const [a, b, day] = k.split("|");
    if (!known(a) || !known(b)) continue;
    const e = row(day, a, b);
    e.voiceSeconds = (e.voiceSeconds ?? 0) + s;
  }
  // Gemeinsam gestreamt: wie geteilter Chat nur die Zeit, die zum Modus passt
  for (const c of costream) {
    if (!known(c.a) || !known(c.b)) continue;
    for (const [pa, pb] of caSpans(online, mode, c.a, c.b, c.from, c.to))
      splitByBerlinDay(pa, pb, (day, a, b) => {
        const e = row(day, c.a, c.b);
        e.costreamSeconds = (e.costreamSeconds ?? 0) + Math.round((b - a) / 1000);
      });
  }
  const days = [...new Set([...rows.values()].map((r) => r.day))].sort();
  const ids = Object.keys(state.players).sort();
  const dayIx = new Map(days.map((d, i) => [d, i]));
  const idIx = new Map(ids.map((id, i) => [id, i]));
  const daily: DailyNetwork = {
    days,
    ids,
    rows: [...rows.values()].map((r) => [
      dayIx.get(r.day)!,
      idIx.get(r.a)!,
      idIx.get(r.b)!,
      r.raidsAB,
      r.raidsBA,
      r.chats,
      r.chatSeconds,
      Math.round(r.titleAB),
      Math.round(r.titleBA),
      r.msgsAB,
      r.msgsBA,
      r.voiceSeconds ?? 0,
      r.costreamSeconds ?? 0,
    ]),
    now: nowPairs.map(([a, b]) => [idIx.get(a)!, idIx.get(b)!]),
    // Twitch-Regal: zählt in jedem Zeitraum, der bis zum Tag des ersten Schnappschusses mit der Empfehlung reicht
    shelf: (await shelfPairs(state))
      .filter(([a, b]) => idIx.has(a) && idIx.has(b))
      .map(([a, b, ab, ba, since]) => [idIx.get(a)!, idIx.get(b)!, ab, ba, shelfDay(days, berlinDay(since))]),
    clans: await clanDays(ids, days),
  };
  const nodes = Object.values(state.players).map((p) => ({ id: p.id, name: p.name, uuid: p.uuid, online: p.online, live: Boolean(p.live) }));
  return { nodes, daily };
}
