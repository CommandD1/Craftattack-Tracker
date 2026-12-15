import "server-only";
import { getDb } from "@/lib/core/db";
import { createSwrCache } from "@/lib/core/swrCache";
import { weekdayHourFmt } from "@/lib/ui/dateFormats";
import { median } from "@/lib/youtube/youtubeFormat";
import type { YtFormat, YtVideo } from "@/lib/youtube/youtubePage";

/* ---------- Aufrufe je Tag aus youtube_video_daily (seit 6.12.2026 täglich) ---------- */

export interface YtWeek {
  /** Tage (Berlin), an denen Zuwachs gemessen ist: Stand dieses Tages minus Stand des Vortags */
  days: string[];
  /** Zuwachs je Upload und Tag (gleiche Reihenfolge wie `days`), nur Uploads mit Zuwachs */
  gains: Map<string, number[]>;
}

const swr = createSwrCache("youtube/youtubeAnalyses", { maxEntries: 1 });
/** So viele Tage zurück */
const WEEK_DAYS = 14;

/** Tägliche Stände aller CraftAttack-Uploads der Teilnehmer, als Zuwachs je Tag */
export function getYoutubeWeek(): Promise<YtWeek> {
  return swr("woche", 60 * 60_000, async () => {
    const db = await getDb();
    const r = await db.query<{ id: string; day: string; views: string | null; pub: string }>(
      `SELECT d.id, d.day::text AS day, d.views, v.published_at::text AS pub
         FROM youtube_video_daily d JOIN youtube_videos v ON v.id = d.id
        WHERE v.ca14 AND d.kind = 'own' AND d.day >= (SELECT max(day) FROM youtube_video_daily) - $1::int
        ORDER BY d.id, d.day`,
      [WEEK_DAYS],
    );
    const all = [...new Set(r.rows.map((x) => x.day))].sort();
    // der erste Tag dient nur als Ausgangsstand
    const days = all.slice(1);
    const idx = new Map(days.map((d, i) => [d, i]));
    const gains = new Map<string, number[]>();
    let prev: { id: string; day: string; views: number } | null = null;
    for (const x of r.rows) {
      const views = x.views === null ? null : Number(x.views);
      if (views === null) continue;
      const i = idx.get(x.day);
      let gain: number | null = null;
      if (prev && prev.id === x.id) gain = views - prev.views;
      // erst im Zeitraum erschienen: alles ist Zuwachs (der Vortag kannte den Upload noch nicht)
      else if (i !== undefined && i > 0 && Date.parse(x.pub) > Date.parse(`${all[i]}T00:00:00Z`) - 36 * 3600_000) gain = views;
      if (i !== undefined && gain !== null && gain > 0) {
        const g = gains.get(x.id) ?? Array<number>(days.length).fill(0);
        g[i] = gain;
        gains.set(x.id, g);
      }
      prev = { id: x.id, day: x.day, views };
    }
    return { days, gains };
  });
}

/** Zuwachs der letzten Tage nach Alter der Uploads, dazu die Uploads mit dem meisten Zuwachs */
export function weekView(week: YtWeek, videos: YtVideo[]) {
  const byId = new Map(videos.map((v) => [v.id, v]));
  const AGE = [
    { key: "neu", label: "bis 7 Tage alt", max: 7 },
    { key: "monat", label: "8 bis 30 Tage", max: 30 },
    { key: "alt", label: "älter", max: Infinity },
  ] as const;
  const days = week.days.map((day) => ({ day, neu: 0, monat: 0, alt: 0 }));
  const rows: { v: YtVideo; gain: number }[] = [];
  for (const [id, g] of week.gains) {
    const v = byId.get(id);
    if (!v) continue;
    let sum = 0;
    g.forEach((n, i) => {
      if (!n) return;
      const age = (Date.parse(`${week.days[i]}T00:00:00Z`) - v.at) / 86_400_000;
      days[i][AGE.find((a) => age <= a.max)!.key] += n;
      sum += n;
    });
    rows.push({ v, gain: sum });
  }
  rows.sort((a, b) => b.gain - a.gain);
  const total = days.reduce((s, d) => s + d.neu + d.monat + d.alt, 0);
  const old = days.reduce((s, d) => s + d.alt, 0);
  return { days, top: rows, total, oldShare: total ? old / total : 0, ages: AGE };
}

/* ---------- Beste Upload-Zeit ---------- */

const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function berlinSlot(ms: number) {
  const parts = weekdayHourFmt.formatToParts(ms);
  const wd = WD.indexOf(parts.find((p) => p.type === "weekday")!.value);
  const hour = Number(parts.find((p) => p.type === "hour")!.value) % 24;
  return { wd, hour };
}

export const HOUR_BLOCKS = [
  { from: 0, to: 6, label: "0–6 Uhr" },
  { from: 6, to: 12, label: "6–12 Uhr" },
  { from: 12, to: 15, label: "12–15 Uhr" },
  { from: 15, to: 18, label: "15–18 Uhr" },
  { from: 18, to: 21, label: "18–21 Uhr" },
  { from: 21, to: 24, label: "21–24 Uhr" },
];

/** Mindestalter, damit ein Upload Zeit hatte, seine Aufrufe zu sammeln */
const MIN_AGE_MS = 14 * 86_400_000;
/** Erst ab so vielen Uploads desselben Creators im selben Format gibt es einen brauchbaren Vergleichswert */
const MIN_GROUP = 5;

export interface SlotStat {
  n: number;
  /** Median von Aufrufe ÷ üblichen Aufrufen des Creators im selben Format; 1 = wie immer */
  ratio: number | null;
}

/**
 * Wann erscheinende Uploads besser laufen. Jeder Upload wird mit dem Median seines Creators im selben Format verglichen,
 * sonst bestimmen die großen Kanäle das Ergebnis allein.
 */
export function uploadTiming(videos: YtVideo[], now: number, formats: YtFormat[] = ["video", "short"]) {
  const ready = videos.filter((v) => formats.includes(v.format) && now - v.at >= MIN_AGE_MS);
  const groups = new Map<string, number[]>();
  for (const v of ready) {
    const k = `${v.player}|${v.format}`;
    groups.set(k, [...(groups.get(k) ?? []), v.views]);
  }
  const base = new Map([...groups].filter(([, a]) => a.length >= MIN_GROUP).map(([k, a]) => [k, median(a)]));
  const out = Object.fromEntries(
    formats.map((f) => {
      const wd = Array.from({ length: 7 }, () => [] as number[]);
      const hb = HOUR_BLOCKS.map(() => [] as number[]);
      let n = 0;
      for (const v of ready) {
        if (v.format !== f) continue;
        const m = base.get(`${v.player}|${v.format}`);
        if (!m) continue;
        const { wd: d, hour } = berlinSlot(v.at);
        const r = v.views / m;
        wd[d].push(r);
        hb[HOUR_BLOCKS.findIndex((b) => hour >= b.from && hour < b.to)].push(r);
        n++;
      }
      const stat = (a: number[]): SlotStat => ({ n: a.length, ratio: a.length >= 8 ? median(a) : null });
      return [f, { n, wd: wd.map(stat), hours: hb.map(stat) }];
    }),
  ) as Record<YtFormat, { n: number; wd: SlotStat[]; hours: SlotStat[] }>;
  return out;
}

/* ---------- Vom Stream zum Video ---------- */

export const DELAY_BUCKETS = [
  { max: 12, label: "unter 12 Std" },
  { max: 24, label: "12–24 Std" },
  { max: 48, label: "1–2 Tage" },
  { max: 24 * 7, label: "2–7 Tage" },
  { max: Infinity, label: "länger" },
];

/**
 * Abstand zwischen dem Beginn des (letzten) Twitch-Streams, aus dem ein Upload stammt, und dem Upload. Nur Uploads mit
 * eindeutig zugeordnetem Stream (Ton oder Link); der Stream selbst dauert meist ein paar Stunden davon.
 */
export function streamDelays(videos: YtVideo[], format: YtFormat) {
  const rows = videos
    .filter((v) => v.format === format && v.twitch.length)
    .map((v) => ({ v, h: (v.at - Math.max(...v.twitch.map((t) => t.at))) / 3600_000 }))
    .filter((r) => r.h > 0);
  const buckets = DELAY_BUCKETS.map((b, i) => ({ ...b, n: rows.filter((r) => r.h < b.max && (i === 0 || r.h >= DELAY_BUCKETS[i - 1].max)).length }));
  const per = new Map<string, number[]>();
  for (const r of rows) per.set(r.v.player, [...(per.get(r.v.player) ?? []), r.h]);
  const creators = [...per]
    .map(([player, hs]) => ({ player, n: hs.length, med: median(hs), fast: Math.min(...hs) }))
    .filter((c) => c.n >= 2)
    .sort((a, b) => a.med - b.med);
  return { n: rows.length, med: rows.length ? median(rows.map((r) => r.h)) : null, buckets, creators };
}

/* ---------- Likes und Kommentare ---------- */

/** Ab so vielen Aufrufen zählt ein Upload für „meistdiskutiert“, sonst führen Kleinstzahlen */
const MIN_VIEWS_TALK = 20_000;

export function interaction(videos: YtVideo[], formats: { key: YtFormat; plural: string }[]) {
  const rate = (vs: YtVideo[], k: "likes" | "comments") => {
    const withK = vs.filter((v) => v[k] !== null);
    const views = withK.reduce((s, v) => s + v.views, 0);
    return views ? (withK.reduce((s, v) => s + (v[k] ?? 0), 0) / views) * 1000 : null;
  };
  const byFormat = formats.map((f) => {
    const vs = videos.filter((v) => v.format === f.key);
    return { ...f, n: vs.length, likes: rate(vs, "likes"), comments: rate(vs, "comments") };
  });
  const talked = videos
    .filter((v) => v.comments !== null && v.views >= MIN_VIEWS_TALK)
    .map((v) => ({ v, rate: ((v.comments ?? 0) / v.views) * 1000 }))
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 10);
  return { byFormat, talked, all: { likes: rate(videos, "likes"), comments: rate(videos, "comments") }, minViews: MIN_VIEWS_TALK };
}
