import "server-only";
import { getDb } from "../core/db";
import { getState } from "../core/store";
import { createSwrCache } from "../core/swrCache";
import { getTwitchPage } from "../twitch/twitchPage";
import { getYoutubePage } from "../youtube/youtubePage";
import { MIN_UPLOADS_CREATOR } from "../youtube/youtubeReactions";

/**
 * Verläufe für Bestenlisten ohne eigene Zeitreihe in player_history (Graph-Quellen von /bestenlisten):
 * - YouTube-Uploads: Veröffentlichungszeit jedes CraftAttack-Uploads, ganze Staffel
 * - YouTube-Aufrufe, -Likes, -Kommentare und die Raten je 1.000 Aufrufe: Tagesstände aus youtube_video_daily
 *   (seit 6.12.2026; davor gibt es keinen Punkt statt erfundener Nullen)
 * - Zuschauerstunden auf dem Server: je Stunde wie die Bestenliste „Publikumsmagnet“ (lib/twitch/twitchPage.ts)
 *
 * Jede Quelle liefert Stände (Zeitpunkt, Wert) je Spieler und für alle zusammen; der Graph nimmt je Rasterpunkt den
 * letzten Stand davor.
 */
export const LEVEL_METRICS = ["youtubeUploads", "youtubeViews", "youtubeLikes", "youtubeComments", "youtubeLikeRate", "youtubeCommentRate", "viewerHours"] as const;
export type LevelMetric = (typeof LEVEL_METRICS)[number];
export const isLevelMetric = (m: string): m is LevelMetric => (LEVEL_METRICS as readonly string[]).includes(m);

type Line = { id: string; name: string; points: { at: string; v: number }[] };
type Query = { players: string[]; from: number | null; to: number | null; bucketMinutes: number | null; mode: "wert" | "zuwachs" };
/** Stände je Spieler (aufsteigend nach Zeit); Schlüssel "alle" = alle Spieler zusammen */
type Levels = Map<string, [number, number][]>;

const ALL = "alle";
const swr = createSwrCache("stats/levelSeries", { maxEntries: LEVEL_METRICS.length });

/** Aus Zuwächsen [Zeitpunkt, Zuwachs] je Spieler laufende Stände, dazu die Summe aller */
function fromIncrements(incs: Map<string, [number, number][]>): Levels {
  const out: Levels = new Map();
  const all: [number, number][] = [];
  for (const [id, list] of incs) {
    list.sort((a, b) => a[0] - b[0]);
    let acc = 0;
    out.set(id, list.map(([t, v]) => [t, (acc += v)]));
    all.push(...list);
  }
  all.sort((a, b) => a[0] - b[0]);
  let acc = 0;
  out.set(ALL, all.map(([t, v]) => [t, (acc += v)]));
  return out;
}

/** Tagesstände (Berlin) als Zeitpunkt: kurz nach Mitternacht gespeichert, also Stand zum Tagesbeginn */
const dayStart = (day: string) => Date.parse(`${day}T00:00:00${berlinOffset(day)}`);
const berlinOffset = (day: string) => {
  const m = new Date(`${day}T12:00:00Z`).toLocaleString("en-US", { timeZone: "Europe/Berlin", timeZoneName: "shortOffset" }).match(/GMT([+-]\d+)/);
  const h = m ? Number(m[1]) : 1;
  return `${h >= 0 ? "+" : "-"}${String(Math.abs(h)).padStart(2, "0")}:00`;
};

async function youtubeDaily(): Promise<{ views: Levels; likes: Levels; comments: Levels; likeRate: Levels; commentRate: Levels }> {
  const db = await getDb();
  const r = await db.query<{ player: string; day: string; n: string; views: string | null; likes: string | null; comments: string | null }>(
    `SELECT v.player, d.day::text AS day, count(*) AS n, sum(d.views) AS views, sum(d.likes) AS likes, sum(d.comments) AS comments
       FROM youtube_video_daily d JOIN youtube_videos v ON v.id = d.id
      WHERE d.kind = 'own' AND v.ca14
      GROUP BY v.player, d.day ORDER BY d.day`,
  );
  const views: Levels = new Map(), likes: Levels = new Map(), comments: Levels = new Map(), likeRate: Levels = new Map(), commentRate: Levels = new Map();
  const push = (m: Levels, id: string, t: number, v: number) => (m.get(id) ?? m.set(id, []).get(id)!).push([t, v]);
  const allDay = new Map<string, [number, number, number]>();
  for (const x of r.rows) {
    const t = dayStart(x.day);
    const [vw, lk, cm] = [Number(x.views ?? 0), Number(x.likes ?? 0), Number(x.comments ?? 0)];
    push(views, x.player, t, vw);
    push(likes, x.player, t, lk);
    push(comments, x.player, t, cm);
    // Raten wie in der Bestenliste erst ab MIN_UPLOADS_CREATOR Uploads
    if (vw > 0 && Number(x.n) >= MIN_UPLOADS_CREATOR) {
      push(likeRate, x.player, t, Math.round((lk / vw) * 10_000) / 10);
      push(commentRate, x.player, t, Math.round((cm / vw) * 10_000) / 10);
    }
    const a = allDay.get(x.day) ?? [0, 0, 0];
    allDay.set(x.day, [a[0] + vw, a[1] + lk, a[2] + cm]);
  }
  for (const [day, [vw, lk, cm]] of [...allDay].sort((a, b) => a[0].localeCompare(b[0]))) {
    const t = dayStart(day);
    push(views, ALL, t, vw);
    push(likes, ALL, t, lk);
    push(comments, ALL, t, cm);
    if (vw > 0) {
      push(likeRate, ALL, t, Math.round((lk / vw) * 10_000) / 10);
      push(commentRate, ALL, t, Math.round((cm / vw) * 10_000) / 10);
    }
  }
  return { views, likes, comments, likeRate, commentRate };
}

function levelsOf(metric: LevelMetric): Promise<Levels> {
  return swr(metric, 60 * 60_000, async () => {
    if (metric === "youtubeUploads") {
      const incs = new Map<string, [number, number][]>();
      for (const v of (await getYoutubePage()).videos) (incs.get(v.player) ?? incs.set(v.player, []).get(v.player)!).push([v.at, 1]);
      return fromIncrements(incs);
    }
    if (metric === "viewerHours") {
      // Zuschauerstunden am Ende der Stunde gutschreiben; Tracker-Lücken mit der Schätzung aus den VODs wie in der Liste
      const tw = await getTwitchPage();
      const incs = new Map<string, [number, number][]>();
      for (const h of tw.hours) if (h.vhOn > 0) (incs.get(h.player) ?? incs.set(h.player, []).get(h.player)!).push([h.h + 3600_000, h.vhOn]);
      for (const f of tw.fill) if (f.vhEst > 0) (incs.get(f.player) ?? incs.set(f.player, []).get(f.player)!).push([f.h + 3600_000, f.vhEst]);
      return fromIncrements(incs);
    }
    const d = await youtubeDaily();
    return metric === "youtubeViews" ? d.views : metric === "youtubeLikes" ? d.likes : metric === "youtubeComments" ? d.comments : metric === "youtubeLikeRate" ? d.likeRate : d.commentRate;
  });
}

/** Zeitreihe aus Ständen: je Rasterpunkt der letzte Stand davor; vor dem ersten Stand kein Punkt */
export async function getLevelSeries(metric: LevelMetric, q: Query, counter: boolean): Promise<{ series: Line[]; bucketMinutes: number }> {
  const [levels, state] = await Promise.all([levelsOf(metric), getState()]);
  const now = Date.now();
  const firstAt = Math.min(...[...levels.values()].map((l) => l[0]?.[0] ?? Infinity));
  const from = q.from ?? (Number.isFinite(firstAt) ? firstAt : now);
  const to = Math.min(q.to ?? now, now);
  const spanMin = Math.max(1, (to - from) / 60_000);
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];
  const minutes = q.bucketMinutes ?? (steps.find((s) => s >= 5 && spanMin / s <= 600) ?? 1440);
  const stepMs = minutes * 60_000;
  const t0 = Math.floor(from / stepMs) * stepMs;
  const line = (list: [number, number][]) => {
    const points: { at: string; v: number }[] = [];
    let k = -1;
    for (let t = t0; t <= to; t += stepMs) {
      const end = Math.min(t + stepMs, now);
      while (k + 1 < list.length && list[k + 1][0] <= end) k++;
      if (k >= 0) points.push({ at: new Date(end).toISOString(), v: list[k][1] });
    }
    return points;
  };
  const ids = q.players.length ? q.players : [ALL];
  let series: Line[] = ids.map((id) => ({ id, name: id === ALL ? "Alle Spieler" : (state.players[id]?.name ?? id), points: line(levels.get(id) ?? []) }));
  if (counter && q.mode === "zuwachs") series = series.map((s) => ({ ...s, points: s.points.slice(1).map((p, i) => ({ at: p.at, v: Math.max(0, p.v - s.points[i].v) })) }));
  return { series, bucketMinutes: minutes };
}
