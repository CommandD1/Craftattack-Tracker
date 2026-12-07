import "server-only";
import { getDb } from "../core/db";
import { ensureLoaded, getEvents, getState } from "../core/store";
import { getAllSessions } from "../players/sessions";
import { EVENT_META } from "../events/events";
import type { TrackerEvent } from "../core/types";
import { dayKey, dayStart, isValidDay, shiftDay } from "../core/days";
import { firstDataAt, getLiveSessions } from "../players/liveSessions";
import { type Span, clip, getAfkSpans, spanSeconds } from "../players/afk";

export interface DayNav {
  day: string;
  prev: string | null;
  next: string | null;
  /** Erster Tag mit Daten und heute (für die Tagesauswahl) */
  firstDay: string;
  today: string;
  from: number;
  to: number;
  /** Ab wann an diesem Tag Daten vorliegen (null = ganzer Tag) */
  dataFrom: number | null;
}

async function dayNav(day: string | undefined, now: number): Promise<DayNav> {
  const today = dayKey(now);
  const d = day && isValidDay(day) && day <= today ? day : today;
  const first = await firstDataAt();
  const firstDay = first ? dayKey(first) : today;
  const from = dayStart(d);
  const to = dayStart(shiftDay(d, 1));
  return {
    day: d,
    prev: d > firstDay ? shiftDay(d, -1) : null,
    next: d < today ? shiftDay(d, 1) : null,
    firstDay,
    today,
    from,
    to,
    dataFrom: first !== null && first > from && first < to ? first : null,
  };
}

/* ============================================================ Zeitstrahl */

export interface TimelineRow {
  id: string;
  name: string;
  uuid: string;
  online: Span[];
  live: Span[];
  seconds: number;
  /** AFK-Phasen (Teil der Online-Zeit) */
  afk: Span[];
  afkSeconds: number;
  /** Davon AFK-Farm: Mobs bzw. Blöcke (Sekunden) */
  afkMobsSeconds: number;
  afkBlocksSeconds: number;
  /** Live-Zeit auf Twitch an diesem Tag (Sekunden) */
  liveSeconds: number;
}

export async function getDayTimeline(day?: string): Promise<{ nav: DayNav; rows: TimelineRow[]; now: number }> {
  const now = Date.now();
  const nav = await dayNav(day, now);
  const [sessions, lives, state, afk] = await Promise.all([getAllSessions(), getLiveSessions(), getState(), getAfkSpans(nav.from, nav.to, now)]);
  const on = clip(sessions, nav.from, nav.to, now);
  const li = clip(lives, nav.from, nav.to, now);
  const ids = new Set([...on.keys(), ...li.keys()]);
  const rows: TimelineRow[] = [...ids].map((id) => {
    const p = state.players[id];
    const o = on.get(id) ?? [];
    const a = afk.get(id) ?? [];
    const l = li.get(id) ?? [];
    return {
      id,
      name: p?.name ?? id,
      uuid: p?.uuid ?? "",
      online: o,
      live: l,
      afk: a,
      seconds: o.reduce((s, [x, y]) => s + (y - x) / 1000, 0),
      afkSeconds: spanSeconds(a),
      afkMobsSeconds: spanSeconds(a, "mobs"),
      afkBlocksSeconds: spanSeconds(a, "blocks"),
      liveSeconds: l.reduce((s, [x, y]) => s + (y - x) / 1000, 0),
    };
  });
  rows.sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name, "de"));
  return { nav, rows, now };
}

/* ============================================================ Zeitraffer */

export interface TimelapseFrame {
  at: number;
  /** Indizes in `players` */
  online: number[];
  live: number[];
  /** Indizes der Spieler, die online, aber AFK sind */
  afk: number[];
  /** Davon: AFK-Farm (Mobs bzw. Blöcke) */
  afkMobs: number[];
  afkBlocks: number[];
  deaths: number | null;
  viewers: number | null;
  messages: TimelapseMessage[];
}

/** Meldung im Zeitraffer: Spieler als Kopf, danach der Text ohne Namen; bei Toden durch Spieler der Mörder */
export interface TimelapseMessage {
  player: { id: string; name: string; uuid: string } | null;
  text: string;
  killer: { id: string; name: string; uuid: string } | null;
}

export interface Timelapse {
  nav: DayNav;
  stepMinutes: number;
  players: { id: string; name: string; uuid: string }[];
  frames: TimelapseFrame[];
}

const TIMELAPSE_TYPES = new Set<TrackerEvent["type"]>(["death", "first_join", "milestone", "record", "rank", "server_online", "server_offline", "stream_start"]);

export async function getTimelapse(day?: string): Promise<Timelapse> {
  const now = Date.now();
  const nav = await dayNav(day, now);
  const step = 5;
  const stepMs = step * 60_000;
  const [sessions, lives, state, events, afkSpans] = await Promise.all([getAllSessions(), getLiveSessions(), getState(), getEvents(), getAfkSpans(nav.from, nav.to, now)]);
  await ensureLoaded();
  const db = await getDb();
  const hist = (
    await db.query<{ at: Date; deaths: number | string; viewers: number | string }>(
      `SELECT to_timestamp(floor(extract(epoch FROM at) / $1) * $1) AS at, max(deaths) AS deaths, max(viewers) AS viewers
         FROM history WHERE at >= $2 AND at < $3 GROUP BY 1 ORDER BY 1`,
      [step * 60, new Date(nav.from), new Date(nav.to)],
    )
  ).rows;
  const histAt = new Map(hist.map((h) => [new Date(h.at).getTime(), h]));

  const on = clip(sessions, nav.from, nav.to, now);
  const li = clip(lives, nav.from, nav.to, now);
  const ids = [...new Set([...on.keys(), ...li.keys()])];
  const players = ids
    .map((id) => ({ id, name: state.players[id]?.name ?? id, uuid: state.players[id]?.uuid ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const index = new Map(players.map((p, i) => [p.id, i]));
  const covers = (spans: Span[] | undefined, t: number) => Boolean(spans?.some(([a, b]) => a <= t && t < b));

  // Ereignisse des Tages als kurze Texte
  const dayEvents = events.filter((e) => {
    const t = Date.parse(e.at);
    return t >= nav.from && t < nav.to && TIMELAPSE_TYPES.has(e.type) && !(e.type === "death" && e.meta?.unknown);
  });
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const message = (e: TrackerEvent): TimelapseMessage => ({
    player: e.player ? { id: e.player, name: e.playerName ?? e.player, uuid: e.uuid ?? "" } : null,
    text: EVENT_META[e.type].text(e),
    killer:
      e.type === "death" && str(e.meta?.killerId)
        ? { id: str(e.meta?.killerId), name: str(e.meta?.killerName) || str(e.meta?.killerId), uuid: str(e.meta?.killerUuid) }
        : null,
  });

  const end = Math.min(nav.to, now);
  const frames: TimelapseFrame[] = [];
  let ei = 0;
  const sorted = [...dayEvents].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let lastDeaths: number | null = null;
  for (let t = nav.from; t <= end; t += stepMs) {
    const online: number[] = [];
    const live: number[] = [];
    const afk: number[] = [];
    const afkMobs: number[] = [];
    const afkBlocks: number[] = [];
    for (const id of ids) {
      const i = index.get(id)!;
      const isOn = covers(on.get(id), t);
      if (isOn) online.push(i);
      if (covers(li.get(id), t)) live.push(i);
      const span = isOn ? afkSpans.get(id)?.find(([a, b]) => a <= t && t < b) : undefined;
      if (span) {
        afk.push(i);
        if (span[2] === "mobs") afkMobs.push(i);
        if (span[2] === "blocks") afkBlocks.push(i);
      }
    }
    const h = histAt.get(t);
    if (h) lastDeaths = Number(h.deaths);
    const messages: TimelapseMessage[] = [];
    while (ei < sorted.length && Date.parse(sorted[ei].at) <= t) {
      if (Date.parse(sorted[ei].at) > t - stepMs) messages.push(message(sorted[ei]));
      ei++;
    }
    frames.push({ at: t, online, live, afk, afkMobs, afkBlocks, deaths: h ? Number(h.deaths) : lastDeaths, viewers: h ? Number(h.viewers) : null, messages: messages.slice(0, 6) });
  }
  return { nav, stepMinutes: step, players, frames };
}
