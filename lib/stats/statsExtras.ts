import "server-only";
import { getDb } from "../core/db";
import { ensureLoaded, getEvents, getState } from "../core/store";
import { getAllSessions } from "../players/sessions";
import { getDailyEventSum } from "./totals";
import type { TrackerEvent, AfkKind } from "../core/types";
import { cached } from "./analyticsCache";
import { berlinSlot, dayKey, dayStart, shiftDay } from "../core/days";
import { getAllAfkSpans } from "../players/afk";

/* ============================================================ Statistik-Erweiterungen */

export interface DayRow {
  day: string;
  players: number;
  maxOnline: number;
  playerHours: number;
  deaths: number;
  maxViewers: number;
  /** AFK-Stunden an diesem Tag (Teil der Spielerstunden) */
  afkHours: number;
}
export interface StatsExtras {
  /** Spielerstunden je Tagesstunde (Berliner Zeit) */
  playHours: { hour: number; hours: number; afkHours: number }[];
  afk: {
    perPlayer: { id: string; name: string; uuid: string; seconds: number; onlineSeconds: number; share: number }[];
    longest: { id: string; name: string; uuid: string; seconds: number; from: string; to: string } | null;
    totalHours: number;
    /** AFK-Farmen: je Art die Top-Spieler (Sekunden) und die Gesamtstunden */
    farm: Record<AfkKind, { perPlayer: { id: string; name: string; uuid: string; seconds: number }[]; hours: number }>;
  };
  /** Längste Sessions */
  marathons: { id: string; name: string; uuid: string; seconds: number; start: string; end: string | null }[];
  heatmap: (number | null)[][]; // [7][24] Ø online
  /** AFK-Anteil an den Spielerstunden je Wochentag × Stunde (0…1, null ohne Daten) */
  heatmapAfk: (number | null)[][];
  days: DayRow[];
  deathsByHour: { hour: number; deaths: number; playerHours: number; rate: number | null }[];
  deathStreaks: { id: string; name: string; uuid: string; count: number; from: string; to: string }[];
  deathRate: { id: string; name: string; uuid: string; deaths: number; hours: number; perHour: number }[];
  loyalty: {
    perDay: { day: string; players: number }[];
    groups: { h24: number; d3: number; d7: number; gone: number };
    gone: { id: string; name: string; uuid: string; days: number; lastSeen: string }[];
    /** Alle Spieler: Tage seit zuletzt gesehen, an wie vielen Tagen da (für die Köpfe nach Gruppe) */
    seen?: { id: string; name: string; uuid: string; days: number; lastSeen: string; activeDays: number }[];
    total: number;
  };
  availability: {
    ratio: number | null;
    outages: { from: string; to: string | null; minutes: number | null }[];
    gaps: { from: string; to: string; minutes: number }[];
  };
  fullest: { at: string; value: number }[];
  mostViewers: { at: string; value: number }[];
  totals: { playerHours: number; players: number };
}

export async function getStatsExtras(): Promise<StatsExtras> {
  return cached("statsExtras", 120_000, async () => {
    const now = Date.now();
    await ensureLoaded();
    const db = await getDb();
    const [hourly, deathsPerDay, sessions, state, events, gapRows, topOnline, topViewers] = await Promise.all([
      db.query<{ h: Date; avg_online: number | string; max_online: number; max_viewers: number; n: number | string }>(
        `SELECT date_trunc('hour', at) AS h, avg(online_count) AS avg_online, max(online_count) AS max_online, max(viewers) AS max_viewers, count(*) AS n
           FROM history GROUP BY 1 ORDER BY 1`,
      ),
      getDailyEventSum("death"),
      getAllSessions(),
      getState(),
      getEvents(),
      db.query<{ at: Date; prev: Date }>(
        `SELECT at, prev FROM (SELECT at, lag(at) OVER (ORDER BY at) AS prev FROM history) x WHERE prev IS NOT NULL AND at - prev > interval '5 minutes' ORDER BY at DESC LIMIT 20`,
      ),
      db.query<{ at: Date; v: number }>(`SELECT at, online_count AS v FROM history ORDER BY online_count DESC, at ASC LIMIT 400`),
      db.query<{ at: Date; v: number }>(`SELECT at, viewers AS v FROM history ORDER BY viewers DESC, at ASC LIMIT 400`),
    ]);

    // Heatmap Wochentag × Stunde (Ø online)
    const sum = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
    const cnt = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
    const hourOfDay = Array(24).fill(0) as number[]; // Spielerstunden je Tagesstunde
    const dayAgg = new Map<string, { maxOnline: number; maxViewers: number; playerHours: number }>();
    for (const r of hourly.rows) {
      const t = new Date(r.h).getTime();
      const { dow, hour } = berlinSlot(t + 1800_000);
      const avg = Number(r.avg_online);
      // Anteil der Stunde, der tatsächlich beobachtet wurde (30-s-Takt → max. 120 Punkte)
      const share = Math.min(1, Number(r.n) / 110);
      sum[dow][hour] += avg;
      cnt[dow][hour] += 1;
      hourOfDay[hour] += avg * share;
      const d = dayKey(t + 1800_000);
      const a = dayAgg.get(d) ?? { maxOnline: 0, maxViewers: 0, playerHours: 0 };
      a.maxOnline = Math.max(a.maxOnline, r.max_online);
      a.maxViewers = Math.max(a.maxViewers, r.max_viewers);
      a.playerHours += avg * share;
      dayAgg.set(d, a);
    }
    const heatmap = sum.map((row, d) => row.map((v, h) => (cnt[d][h] ? Math.round((v / cnt[d][h]) * 10) / 10 : null)));

    // Spieler pro Tag und Spielstunden pro Tag aus Sessions
    const playersPerDay = new Map<string, Set<string>>();
    const hoursPerDay = new Map<string, number>();
    const trackedSec = new Map<string, number>();
    for (const s of sessions) {
      const a = Date.parse(s.start);
      const b = s.end ? Date.parse(s.end) : now;
      if (b <= a) continue;
      trackedSec.set(s.player, (trackedSec.get(s.player) ?? 0) + (b - a) / 1000);
      let t = a;
      while (t < b) {
        const d = dayKey(t);
        const next = Math.min(b, dayStart(shiftDay(d, 1)));
        (playersPerDay.get(d) ?? playersPerDay.set(d, new Set()).get(d)!).add(s.player);
        hoursPerDay.set(d, (hoursPerDay.get(d) ?? 0) + (next - t) / 3600_000);
        t = next;
      }
    }
    // AFK-Phasen über die ganze Laufzeit: je Spieler, je Tag, längste Phase
    // Ganze Staffel: vorberechnet im Tracker (dieselben Phasen wie für die Bestenliste)
    const afkSpans = await getAllAfkSpans();
    const afkPerDay = new Map<string, number>();
    const afkPerPlayer = new Map<string, number>();
    const farmPerPlayer: Record<AfkKind, Map<string, number>> = { mobs: new Map(), blocks: new Map() };
    let longestAfk: StatsExtras["afk"]["longest"] = null;
    for (const [id, spans] of afkSpans) {
      for (const [a, b, kind] of spans) {
        afkPerPlayer.set(id, (afkPerPlayer.get(id) ?? 0) + (b - a) / 1000);
        if (kind) farmPerPlayer[kind].set(id, (farmPerPlayer[kind].get(id) ?? 0) + (b - a) / 1000);
        if (!longestAfk || b - a > longestAfk.seconds * 1000) {
          longestAfk = { id, name: state.players[id]?.name ?? id, uuid: state.players[id]?.uuid ?? "", seconds: Math.round((b - a) / 1000), from: new Date(a).toISOString(), to: new Date(b).toISOString() };
        }
        let t = a;
        while (t < b) {
          const d = dayKey(t);
          const next = Math.min(b, dayStart(shiftDay(d, 1)));
          afkPerDay.set(d, (afkPerDay.get(d) ?? 0) + (next - t) / 3600_000);
          t = next;
        }
      }
    }
    const afkPlayers: StatsExtras["afk"]["perPlayer"] = [...afkPerPlayer]
      .map(([id, seconds]) => {
        const onlineSeconds = trackedSec.get(id) ?? 0;
        return { id, name: state.players[id]?.name ?? id, uuid: state.players[id]?.uuid ?? "", seconds: Math.round(seconds), onlineSeconds: Math.round(onlineSeconds), share: onlineSeconds > 0 ? Math.min(1, seconds / onlineSeconds) : 0 };
      })
      .sort((a, b) => b.seconds - a.seconds);
    const farmList = (m: Map<string, number>) => ({
      perPlayer: [...m]
        .map(([id, seconds]) => ({ id, name: state.players[id]?.name ?? id, uuid: state.players[id]?.uuid ?? "", seconds: Math.round(seconds) }))
        .sort((x, y) => y.seconds - x.seconds)
        .slice(0, 8),
      hours: [...m.values()].reduce((s, v) => s + v, 0) / 3600,
    });
    const afk: StatsExtras["afk"] = {
      perPlayer: afkPlayers.slice(0, 10),
      longest: longestAfk,
      totalHours: [...afkPerDay.values()].reduce((s, v) => s + v, 0),
      farm: { mobs: farmList(farmPerPlayer.mobs), blocks: farmList(farmPerPlayer.blocks) },
    };

    // Längste Sessions
    const marathons: StatsExtras["marathons"] = sessions
      .map((s) => ({ id: s.player, name: state.players[s.player]?.name ?? s.player, uuid: state.players[s.player]?.uuid ?? "", seconds: Math.round(((s.end ? Date.parse(s.end) : now) - Date.parse(s.start)) / 1000), start: s.start, end: s.end }))
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 8);

    // AFK-Spielerstunden je Wochentag × Stunde und je Tagesstunde (aus den AFK-Phasen, in 10-Minuten-Schritten)
    const afkSlot = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
    const afkHour = Array(24).fill(0) as number[];
    for (const spansOf of afkSpans.values()) {
      for (const [a, b] of spansOf) {
        for (let t = a; t < b; t += 600_000) {
          const part = Math.min(600_000, b - t) / 3600_000;
          const { dow, hour } = berlinSlot(t);
          afkSlot[dow][hour] += part;
          afkHour[hour] += part;
        }
      }
    }
    // sum[d][h] = Σ Ø online über alle beobachteten Stunden dieses Slots ≈ Spielerstunden im Slot
    const heatmapAfk = sum.map((row, d) => row.map((v, h) => (cnt[d][h] && v > 0 ? Math.min(1, afkSlot[d][h] / v) : null)));
    const playHours = hourOfDay.map((h, hour) => ({ hour, hours: Math.round(h * 10) / 10, afkHours: Math.round(Math.min(h, afkHour[hour]) * 10) / 10 }));

    const deathsDay = new Map(deathsPerDay.map((d) => [d.day, d.value]));
    const allDays = [...new Set([...dayAgg.keys(), ...playersPerDay.keys()])].sort();
    const days: DayRow[] = allDays.map((day) => ({
      day,
      players: playersPerDay.get(day)?.size ?? 0,
      maxOnline: dayAgg.get(day)?.maxOnline ?? 0,
      playerHours: hoursPerDay.get(day) ?? dayAgg.get(day)?.playerHours ?? 0,
      deaths: deathsDay.get(day) ?? 0,
      maxViewers: dayAgg.get(day)?.maxViewers ?? 0,
      afkHours: afkPerDay.get(day) ?? 0,
    }));

    // Tode nach Tagesstunde
    const deathEvents = events.filter((e) => e.type === "death");
    const deathsHour = Array(24).fill(0) as number[];
    // Tode vor der Erfassung (aus /api/player) nicht in Raten, die durch vom Tracker gemessene Zeit teilen
    for (const e of deathEvents) if (!e.meta?.beforeTracking) deathsHour[berlinSlot(Date.parse(e.at)).hour] += e.delta ?? 1;
    const deathsByHour = deathsHour.map((d, hour) => {
      const ph = hourOfDay[hour];
      return { hour, deaths: d, playerHours: Math.round(ph), rate: ph >= 3 ? Math.round((d / ph) * 100 * 10) / 10 : null };
    });

    // Tod-Serien (≥ 3 Tode eines Spielers in 60 Minuten)
    const byPlayer = new Map<string, TrackerEvent[]>();
    for (const e of deathEvents) if (e.player && !e.meta?.unknown) (byPlayer.get(e.player) ?? byPlayer.set(e.player, []).get(e.player)!).push(e);
    const deathStreaks: StatsExtras["deathStreaks"] = [];
    for (const [id, list] of byPlayer) {
      list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      let i = 0;
      while (i < list.length) {
        let j = i;
        let count = 0;
        while (j < list.length && Date.parse(list[j].at) - Date.parse(list[i].at) <= 3600_000) count += list[j++].delta ?? 1;
        if (count >= 3) {
          deathStreaks.push({ id, name: list[i].playerName ?? id, uuid: list[i].uuid ?? "", count, from: list[i].at, to: list[j - 1].at });
          i = j;
        } else i++;
      }
    }
    deathStreaks.sort((a, b) => b.count - a.count || Date.parse(b.from) - Date.parse(a.from));

    // Todesrate je Spieler (Tode laut Ereignissen / getrackte Online-Stunden)
    const deathRate: StatsExtras["deathRate"] = [];
    for (const [id, list] of byPlayer) {
      const hours = (trackedSec.get(id) ?? 0) / 3600;
      const deaths = list.reduce((s, e) => s + (e.meta?.beforeTracking ? 0 : (e.delta ?? 1)), 0);
      if (hours < 1 || deaths < 2) continue;
      deathRate.push({ id, name: state.players[id]?.name ?? id, uuid: state.players[id]?.uuid ?? "", deaths, hours: Math.round(hours * 10) / 10, perHour: Math.round((deaths / hours) * 100) / 100 });
    }
    deathRate.sort((a, b) => b.perHour - a.perHour);

    // Treue
    const players = Object.values(state.players).filter((p) => p.sessions > 0 || p.online);
    const groups = { h24: 0, d3: 0, d7: 0, gone: 0 };
    const gone: StatsExtras["loyalty"]["gone"] = [];
    const seen: NonNullable<StatsExtras["loyalty"]["seen"]> = [];
    const activeDays = new Map<string, number>();
    for (const set of playersPerDay.values()) for (const id of set) activeDays.set(id, (activeDays.get(id) ?? 0) + 1);
    for (const p of players) {
      const ageDays = p.online ? 0 : (now - Date.parse(p.lastSeen)) / 86400_000;
      if (ageDays <= 1) groups.h24++;
      else if (ageDays <= 3) groups.d3++;
      else if (ageDays <= 7) groups.d7++;
      else groups.gone++;
      if (ageDays > 3) gone.push({ id: p.id, name: p.name, uuid: p.uuid, days: Math.floor(ageDays), lastSeen: p.lastSeen });
      seen.push({ id: p.id, name: p.name, uuid: p.uuid, days: Math.floor(ageDays), lastSeen: p.online ? new Date(now).toISOString() : p.lastSeen, activeDays: activeDays.get(p.id) ?? 0 });
    }
    gone.sort((a, b) => b.days - a.days);
    seen.sort((a, b) => a.days - b.days || b.activeDays - a.activeDays || a.name.localeCompare(b.name, "de"));
    const loyalty = { perDay: allDays.map((day) => ({ day, players: playersPerDay.get(day)?.size ?? 0 })), groups, gone, seen, total: players.length };

    // Verfügbarkeit
    const first = hourly.rows.length ? new Date(hourly.rows[0].h).getTime() : now;
    const serverEvents = events.filter((e) => e.type === "server_online" || e.type === "server_offline").sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const outages: StatsExtras["availability"]["outages"] = [];
    let offlineSince: string | null = state.latest && state.latest.serverOnline === false && serverEvents.length === 0 ? state.startedAt : null;
    for (const e of serverEvents) {
      if (e.type === "server_offline") offlineSince = e.at;
      else if (offlineSince) {
        outages.push({ from: offlineSince, to: e.at, minutes: Math.round((Date.parse(e.at) - Date.parse(offlineSince)) / 60_000) });
        offlineSince = null;
      }
    }
    if (offlineSince) outages.push({ from: offlineSince, to: null, minutes: null });
    const offlineMs = outages.reduce((s, o) => s + ((o.to ? Date.parse(o.to) : now) - Date.parse(o.from)), 0);
    const span = now - first;
    const gaps = gapRows.rows.map((r) => ({ from: new Date(r.prev).toISOString(), to: new Date(r.at).toISOString(), minutes: Math.round((new Date(r.at).getTime() - new Date(r.prev).getTime()) / 60_000) }));
    const availability = { ratio: span > 3600_000 ? Math.max(0, 1 - offlineMs / span) : null, outages: outages.reverse().slice(0, 10), gaps };

    // Vollste Momente (mind. 2 h Abstand)
    const spread = (rows: { at: Date; v: number }[]) => {
      const out: { at: string; value: number }[] = [];
      for (const r of rows) {
        const t = new Date(r.at).getTime();
        if (out.some((o) => Math.abs(Date.parse(o.at) - t) < 2 * 3600_000)) continue;
        out.push({ at: new Date(t).toISOString(), value: Number(r.v) });
        if (out.length >= 8) break;
      }
      return out;
    };

    const totals = { playerHours: [...hoursPerDay.values()].reduce((s, v) => s + v, 0), players: players.length };
    return { playHours, afk, marathons, heatmap, heatmapAfk, days, deathsByHour, deathStreaks: deathStreaks.slice(0, 10), deathRate: deathRate.slice(0, 10), loyalty, availability, fullest: spread(topOnline.rows), mostViewers: spread(topViewers.rows), totals };
  });
}

/* ============================================================ Startseite: Verlauf + Bewegung */

export interface TrendPoint {
  at: number;
  online: number;
  live: number;
  viewers: number;
}

/** Letzte `hours` Stunden Server-Verlauf, auf 2-Minuten-Bündel (Maximum) verdichtet. */
export async function getHistoryRange(hours: number): Promise<TrendPoint[]> {
  return cached(`range:${hours}`, 60_000, async () => {
    await ensureLoaded();
    const db = await getDb();
    const minutes = hours <= 6 ? 1 : hours <= 24 ? 2 : 5;
    const rows = (
      await db.query<{ at: Date; online: number; live: number; viewers: number }>(
        `SELECT to_timestamp(floor(extract(epoch FROM at) / ($1 * 60)) * ($1 * 60)) AS at, max(online_count) AS online, max(live_count) AS live, max(viewers) AS viewers
           FROM history WHERE at >= $2 GROUP BY 1 ORDER BY 1`,
        [minutes, new Date(Date.now() - hours * 3600_000)],
      )
    ).rows;
    return rows.map((r) => ({ at: new Date(r.at).getTime(), online: Number(r.online), live: Number(r.live), viewers: Number(r.viewers) }));
  });
}
