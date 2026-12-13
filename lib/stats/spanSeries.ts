import "server-only";
import { getState } from "../core/store";
import { getAllSessions } from "../players/sessions";
import { firstDataAt } from "../players/liveSessions";
import { getAfkSeries } from "../players/afk";
import { getTwitchPage } from "../twitch/twitchPage";
import { getSeries, type SeriesMetric } from "./series";

type Line = { id: string; name: string; points: { at: string; v: number }[] };
export type SeriesResult = { series: Line[]; bucketMinutes: number };
type Query = { players: string[]; from: number | null; to: number | null; bucketMinutes: number | null; mode: "wert" | "zuwachs" };

/**
 * Aufsummierte Dauer aus Zeitabschnitten je Spieler ([von, bis) in ms, je Spieler sortiert) als Zeitreihe in Sekunden.
 * Ohne gewählte Spieler eine Linie „Alle Spieler“. Gleiche Rasterwahl wie bei der AFK-Zeit.
 */
export function spansToSeries(spans: Map<string, [number, number][]>, names: (id: string) => string, first: number | null, q: Query): SeriesResult {
  const now = Date.now();
  const from = q.from ?? first ?? now;
  const to = Math.min(q.to ?? now, now);
  const spanMin = Math.max(1, (to - from) / 60_000);
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];
  const minutes = q.bucketMinutes ?? (steps.find((s) => s >= 5 && spanMin / s <= 600) ?? 1440);
  const stepMs = minutes * 60_000;
  const t0 = Math.floor(from / stepMs) * stepMs;
  const cumulative = (list: [number, number][]) => {
    const points: { at: string; v: number }[] = [];
    let acc = 0;
    let k = 0;
    for (let t = t0; t <= to; t += stepMs) {
      const end = t + stepMs;
      while (k < list.length && list[k][1] <= end) {
        acc += (list[k][1] - list[k][0]) / 1000;
        k++;
      }
      let partial = 0;
      for (let j = k; j < list.length && list[j][0] < end; j++) partial += Math.max(0, end - list[j][0]) / 1000;
      points.push({ at: new Date(Math.min(end, now)).toISOString(), v: Math.round(acc + partial) });
    }
    return points;
  };
  let series: Line[];
  if (q.players.length) series = q.players.map((id) => ({ id, name: names(id), points: cumulative(spans.get(id) ?? []) }));
  else {
    const all = [...spans.values()].map(cumulative);
    const n = all[0]?.length ?? 0;
    series = [{ id: "alle", name: "Alle Spieler", points: Array.from({ length: n }, (_, i) => ({ at: all[0][i].at, v: all.reduce((s, l) => s + (l[i]?.v ?? 0), 0) })) }];
  }
  if (q.mode === "zuwachs") series = series.map((s) => ({ ...s, points: s.points.slice(1).map((p, i) => ({ at: p.at, v: Math.max(0, p.v - s.points[i].v) })) }));
  return { series, bucketMinutes: minutes };
}

const sortAll = (m: Map<string, [number, number][]>) => {
  for (const l of m.values()) l.sort((a, b) => a[0] - b[0]);
  return m;
};

/** Online-Zeit laut Tracker (Dauergäste): Sitzungen aus Join/Leave */
async function trackedSpans(): Promise<Map<string, [number, number][]>> {
  const now = Date.now();
  const out = new Map<string, [number, number][]>();
  for (const s of await getAllSessions()) {
    const a = Date.parse(s.start);
    const b = s.end ? Date.parse(s.end) : now;
    if (b > a) (out.get(s.player) ?? out.set(s.player, []).get(s.player)!).push([a, b]);
  }
  return sortAll(out);
}

/**
 * Stream-Zeit auf dem Server (Dauersender) wie in der Bestenliste: je Spieler und Stunde die Sekunden live auf dem Server,
 * dazu die aus VODs ergänzten Tracker-Lücken. Innerhalb der Stunde als Abschnitt ab Stundenbeginn angenähert.
 */
async function streamSpans(): Promise<Map<string, [number, number][]>> {
  const tw = await getTwitchPage();
  const out = new Map<string, [number, number][]>();
  for (const x of [...tw.hours, ...tw.fill]) if (x.so > 0) (out.get(x.player) ?? out.set(x.player, []).get(x.player)!).push([x.h, x.h + x.so * 1000]);
  return sortAll(out);
}

/** Zeitreihe einer Kennzahl: Spalten aus dem Verlauf (getSeries) oder aufsummierte Abschnitte (AFK, Online-Zeit, Stream-Zeit) */
export async function getAnySeries(metric: SeriesMetric, q: Query): Promise<SeriesResult> {
  if (metric === "afkSeconds" || metric === "afkMobsSeconds" || metric === "afkBlocksSeconds")
    return getAfkSeries({ ...q, kind: metric === "afkMobsSeconds" ? "mobs" : metric === "afkBlocksSeconds" ? "blocks" : undefined });
  if (metric === "trackedSeconds" || metric === "streamSeconds") {
    const [spans, state, first] = await Promise.all([metric === "trackedSeconds" ? trackedSpans() : streamSpans(), getState(), firstDataAt()]);
    return spansToSeries(spans, (id) => state.players[id]?.name ?? id, first, q);
  }
  return getSeries({ metric, ...q });
}
