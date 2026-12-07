import { dayRange } from "@/lib/dayRange";
import { WEEKDAYS, isoDayFmt, weekdayHourFmt, utcDmFmt, utcDayFmt, dmTimeFmt } from "@/lib/dateFormats";
import Link from "next/link";
import { boardHref } from "@/lib/leaderboards";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { FigValue } from "@/components/FigValue";
import { Head } from "@/components/Head";
import { ShowMore } from "@/components/ShowMore";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { loadTracker } from "@/lib/data";
import { num, dec } from "@/lib/format";
import { getYoutubePage, type YtFormat, type YtVideo } from "@/lib/youtubePage";
import { getYoutubeSubs } from "@/lib/youtubeSubsView";
import { SubsSection } from "./SubsSection";
import "./youtube.css";

export const metadata: Metadata = {
  title: "YouTube",
  description: "CraftAttack 14 auf YouTube: Uploads, Aufrufe, Livestreams und wer wen in Titeln nennt – gesamt oder je Spieler.",
};

const DEATH_DAY = "2026-11-01";
const SEASON_DAY = "2026-10-10";
/** Tagesverlauf ab hier: einige Wochen vor Staffelbeginn zum Vergleich */
const CHART_FROM = "2026-09-15";
const FORMATS: { key: YtFormat; label: string; plural: string }[] = [
  { key: "video", label: "Video", plural: "Videos" },
  { key: "short", label: "Short", plural: "Shorts" },
  { key: "livestream", label: "Livestream", plural: "Livestreams" },
];

const short = (d: string) => utcDmFmt.format(new Date(`${d}T12:00:00Z`));
const long = (d: string) => utcDayFmt.format(new Date(`${d}T12:00:00Z`));
const dayOf = (ms: number) => isoDayFmt.format(new Date(ms));
const h = (s: number) => `${dec(s / 3600)} h`;
const factor = (f: number) => `×${f.toLocaleString("de-DE", { maximumFractionDigits: f >= 10 ? 0 : 1, minimumFractionDigits: f >= 10 ? 0 : 1 })}`;
const compact = (n: number) => (n >= 1e6 ? `${dec(n / 1e6)} Mio.` : n >= 10_000 ? `${dec(n / 1000, 0)} Tsd.` : num(n));
const len = (s: number | null) => (s === null ? "–" : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} h` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
/** Für Kacheln: Zahl und Einheit getrennt (lange Zahlen schrumpfen sonst) */
const fig = (n: number): [string, string | undefined] => (n >= 1e6 ? [dec(n / 1e6), "Mio."] : n >= 10_000 ? [dec(n / 1000, 0), "Tsd."] : [num(n), undefined]);
const watch = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
function weekdayHour(ms: number) {
  const p = weekdayHourFmt.formatToParts(new Date(ms));
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.find((x) => x.type === "weekday")!.value);
  return { wd, hour: Number(p.find((x) => x.type === "hour")!.value) };
}

/* ---------- Diagramme (SVG, ohne Bibliothek) ---------- */

interface ChartDay {
  day: string;
  video: number;
  short: number;
  livestream: number;
  tip: string;
}
interface ChartLine {
  cls: string;
  label: string;
  values: (number | null)[];
  unit: (v: number) => string;
}

/** Je Tag gestapelte Balken (Formate) und bis zu zwei Linien mit eigener Skala; Todestag markiert */
function DayChart({ data, lines, barUnit, label }: { data: ChartDay[]; lines: ChartLine[]; barUnit: (v: number) => string; label: string }) {
  const W = 1000, H = 300, top = 16, bottom = 28;
  const ch = H - top - bottom;
  const n = Math.max(1, data.length);
  const bw = W / n;
  const maxBar = Math.max(1, ...data.map((d) => d.video + d.short + d.livestream));
  const y = (v: number, max: number) => top + ch - (v / (max * 1.05)) * ch;
  const death = data.findIndex((d) => d.day === DEATH_DAY);
  const season = data.findIndex((d) => d.day === SEASON_DAY);
  return (
    <figure className="yt-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} className="yt-chart__grid" x1={0} x2={W} y1={y(maxBar * f, maxBar)} y2={y(maxBar * f, maxBar)} />
        ))}
        {data.map((d, i) => {
          const x = i * bw + bw * 0.15;
          const w = bw * 0.7;
          let acc = 0;
          const seg = (v: number, cls: string) => {
            if (!v) return null;
            const y0 = y(acc + v, maxBar);
            const y1 = y(acc, maxBar);
            acc += v;
            return <rect key={cls} className={cls} x={x} y={y0} width={w} height={Math.max(0, y1 - y0)} />;
          };
          return (
            <g key={d.day}>
              <title>{d.tip}</title>
              {seg(d.video, "yt-chart__video")}
              {seg(d.short, "yt-chart__short")}
              {seg(d.livestream, "yt-chart__live")}
              <rect x={i * bw} y={top} width={bw} height={ch} fill="transparent" />
            </g>
          );
        })}
        {lines.map((l) => {
          const max = Math.max(1, ...l.values.map((v) => v ?? 0));
          const d = l.values
            .map((v, i) => ({ v, x: i * bw + bw / 2 }))
            .filter((p) => p.v !== null)
            .map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${y(p.v!, max).toFixed(1)}`)
            .join("");
          return <path key={l.cls} className={l.cls} d={d} />;
        })}
        {[
          [season, "Start 10.10."],
          [death, "Todestag 1.11."],
        ].map(([i, t]) =>
          (i as number) >= 0 ? (
            <g key={t as string}>
              <line className="yt-chart__death" x1={(i as number) * bw} x2={(i as number) * bw} y1={top} y2={top + ch} />
              <text className="yt-chart__label" x={(i as number) * bw + 6} y={top + 12}>
                {t}
              </text>
            </g>
          ) : null,
        )}
        {data.map((d, i) =>
          i % 7 === 0 ? (
            <text key={d.day} className="yt-chart__axis" x={i * bw + bw / 2} y={H - 8} textAnchor="middle">
              {short(d.day)}
            </text>
          ) : null,
        )}
        <text className="yt-chart__axis" x={4} y={y(maxBar, maxBar) - 4}>
          {barUnit(maxBar)}
        </text>
      </svg>
      <figcaption className="yt-legend">
        <span>
          <i className="yt-chart__video" /> Videos
        </span>
        <span>
          <i className="yt-chart__short" /> Shorts
        </span>
        <span>
          <i className="yt-chart__live" /> YouTube-Livestreams
        </span>
        {lines.map((l) => (
          <span key={l.cls}>
            <i className={`yt-legend__line ${l.cls.replace("yt-chart__", "yt-legend__line--")}`} /> {l.label} (eigene Skala, max. {l.unit(Math.max(0, ...l.values.map((v) => v ?? 0)))})
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** Wochentag × Uhrzeit (Berlin): wann hochgeladen wird */
function Heatmap({ videos }: { videos: YtVideo[] }) {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const v of videos) {
    const { wd, hour } = weekdayHour(v.at);
    if (wd >= 0) grid[wd][hour]++;
  }
  const max = Math.max(1, ...grid.flat());
  const best = grid.flatMap((r, wd) => r.map((n, hour) => ({ n, wd, hour }))).sort((a, b) => b.n - a.n)[0];
  return (
    <figure className="yt-heat">
      <div className="yt-heat__grid" role="img" aria-label="Uploads nach Wochentag und Uhrzeit">
        <span />
        {Array.from({ length: 24 }, (_, i) => (
          <span key={i} className="yt-heat__hour">
            {i % 3 === 0 ? i : ""}
          </span>
        ))}
        {grid.map((row, wd) => (
          <div key={wd} className="yt-heat__row">
            <span className="yt-heat__wd">{WEEKDAYS[wd]}</span>
            {row.map((n, hour) => (
              <span key={hour} className="yt-heat__cell" style={{ "--a": n / max } as React.CSSProperties} title={`${WEEKDAYS[wd]} ${hour}–${hour + 1} Uhr: ${num(n)} Uploads`} />
            ))}
          </div>
        ))}
      </div>
      {best && best.n > 0 && (
        <figcaption className="yt-legend">
          Am häufigsten: {WEEKDAYS[best.wd]} {best.hour}–{best.hour + 1} Uhr ({num(best.n)} Uploads). Uhrzeit in deutscher Zeit, Veröffentlichung laut YouTube.
        </figcaption>
      )}
    </figure>
  );
}

/** Länge gegen Aufrufe, beide logarithmisch; `mark` = hervorgehobener Spieler */
function Scatter({ videos, mark, name }: { videos: YtVideo[]; mark: string | null; name: (id: string) => string }) {
  const W = 1000, H = 340, l = 64, r = 12, t = 12, b = 34;
  const pts = videos.filter((v) => v.dur && v.dur > 0 && v.views > 0);
  const lx = (s: number) => Math.log10(Math.min(Math.max(s, 10), 12 * 3600));
  const x0 = lx(10), x1 = lx(12 * 3600);
  const maxV = Math.max(10, ...pts.map((v) => v.views));
  const y1 = Math.log10(maxV) + 0.1, y0 = Math.max(0, Math.log10(Math.max(1, Math.min(...pts.map((v) => v.views)))) - 0.1);
  const X = (s: number) => l + ((lx(s) - x0) / (x1 - x0)) * (W - l - r);
  const Y = (v: number) => t + (1 - (Math.log10(v) - y0) / (y1 - y0)) * (H - t - b);
  const xticks = [[60, "1 Min"], [600, "10 Min"], [3600, "1 Std"], [4 * 3600, "4 Std"]] as const;
  const yticks = [100, 1000, 10_000, 100_000, 1_000_000].filter((v) => Math.log10(v) >= y0 && Math.log10(v) <= y1);
  const sorted = mark ? [...pts.filter((v) => v.player !== mark), ...pts.filter((v) => v.player === mark)] : pts;
  return (
    <figure className="yt-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Länge und Aufrufe der Uploads">
        {xticks.map(([s, lab]) => (
          <g key={s}>
            <line className="yt-chart__grid" x1={X(s)} x2={X(s)} y1={t} y2={H - b} />
            <text className="yt-chart__axis" x={X(s)} y={H - 10} textAnchor="middle">
              {lab}
            </text>
          </g>
        ))}
        {yticks.map((v) => (
          <g key={v}>
            <line className="yt-chart__grid" x1={l} x2={W - r} y1={Y(v)} y2={Y(v)} />
            <text className="yt-chart__axis" x={l - 6} y={Y(v) + 4} textAnchor="end">
              {compact(v)}
            </text>
          </g>
        ))}
        {sorted.map((v) => (
          <a key={v.id} href={watch(v.id)} target="_blank" rel="noopener noreferrer">
            <circle
              className={`yt-dot yt-dot--${v.format}`}
              data-dim={mark && v.player !== mark ? "" : undefined}
              cx={X(v.dur!)}
              cy={Y(v.views)}
              r={mark && v.player === mark ? 6 : 4}
            >
              <title>{`${name(v.player)}: ${v.title} · ${len(v.dur)} · ${num(v.views)} Aufrufe`}</title>
            </circle>
          </a>
        ))}
      </svg>
      <figcaption className="yt-legend">
        <span>
          <i className="yt-chart__video" /> Videos
        </span>
        <span>
          <i className="yt-chart__short" /> Shorts
        </span>
        <span>
          <i className="yt-chart__live" /> Livestreams
        </span>
        <span>Beide Achsen logarithmisch. Punkt anklicken öffnet das Video.</span>
      </figcaption>
    </figure>
  );
}

/** Waagerechter Balken mit Wert */
function Bar({ v, max, cls = "" }: { v: number; max: number; cls?: string }) {
  return (
    <span className={`yt-bar ${cls}`}>
      <i style={{ width: `${max > 0 ? Math.max(0.5, (v / max) * 100) : 0}%` }} />
    </span>
  );
}

/* ---------- Seite ---------- */

/** Alle Zahlen der Seite; die Abschnitte darunter zeigen sie nur an */
async function loadYoutube(props: PageProps<"/youtube">) {
  const sp = await props.searchParams;
  const [data, { state }, subsHist] = await Promise.all([getYoutubePage(), loadTracker(), getYoutubeSubs()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const who = (id: string, size = 24) => (
    <Link className="yt-who" href={`/youtube?spieler=${encodeURIComponent(id)}`} scroll={false}>
      <Head id={id} uuid={state.players[id]?.uuid} name={name(id)} size={size} decorative /> <span>{name(id)}</span>
    </Link>
  );
  const creators = [...new Set(data.videos.map((v) => v.player))].filter((p) => state.players[p]);
  const player = typeof sp.spieler === "string" && creators.includes(sp.spieler) ? sp.spieler : null;
  const pick = creators.map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid, alias: state.players[id]?.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const all = data.videos.filter((v) => state.players[v.player]);
  const mine = player ? all.filter((v) => v.player === player) : all;

  // Je Creator
  const per = creators
    .map((p) => {
      const vs = all.filter((v) => v.player === p);
      const views = vs.reduce((s, v) => s + v.views, 0);
      const likes = vs.reduce((s, v) => s + (v.likes ?? 0), 0);
      const comments = vs.reduce((s, v) => s + (v.comments ?? 0), 0);
      const subs = data.channels.filter((c) => c.player === p).reduce((s, c) => s + (c.subs ?? 0), 0);
      const n = (f: YtFormat) => vs.filter((v) => v.format === f).length;
      return {
        p,
        n: vs.length,
        video: n("video"),
        short: n("short"),
        live: n("livestream"),
        views,
        likes,
        comments,
        subs,
        avg: views / Math.max(1, vs.length),
        likeRate: views ? (likes / views) * 1000 : 0,
        share: data.seasonUploads[p] ? vs.filter((v) => v.at >= Date.parse(`${SEASON_DAY}T10:00:00Z`)).length / data.seasonUploads[p] : null,
        liveS: vs.reduce((s, v) => s + (v.liveS ?? 0), 0),
      };
    })
    .sort((a, b) => b.views - a.views);
  const me = player ? per.find((r) => r.p === player)! : null;
  const rank = player ? per.findIndex((r) => r.p === player) + 1 : 0;

  // Kennzahlen
  const sum = (f: (v: YtVideo) => number) => mine.reduce((s, v) => s + f(v), 0);
  const views = sum((v) => v.views);
  const likes = sum((v) => v.likes ?? 0);
  const comments = sum((v) => v.comments ?? 0);
  const liveS = sum((v) => v.liveS ?? 0);
  const myChannels = data.channels.filter((c) => (player ? c.player === player : creators.includes(c.player)) && all.some((v) => v.channel === c.id));
  const subs = myChannels.reduce((s, c) => s + (c.subs ?? 0), 0);

  // Tagesverlauf
  const lastDay = dayOf(data.made);
  const firstDay = player && mine.length ? [CHART_FROM, dayOf(mine[0].at)].sort()[0] : CHART_FROM;
  const span = dayRange(firstDay, lastDay);
  const byDay = new Map(span.map((d) => [d, { video: 0, short: 0, livestream: 0, views: 0, n: 0 }]));
  for (const v of mine) {
    const d = byDay.get(dayOf(v.at));
    if (!d) continue;
    d[v.format]++;
    d.views += v.views;
    d.n++;
  }
  const insightDay = new Map(data.insights.days.map((d) => [d.day, d]));
  const twitchOf = (d: string) =>
    player ? (data.twitchDays[player]?.[d] ?? 0) / 3600 : creators.reduce((s, p) => s + (data.twitchDays[p]?.[d] ?? 0), 0) / 3600;
  // vor dem ersten bekannten VOD: keine Daten (nicht 0)
  const twitchKnown = (d: string) => (data.twitchFirst !== null && d >= data.twitchFirst ? twitchOf(d) : null);
  const chartDays: ChartDay[] = span.map((d) => {
    const x = byDay.get(d)!;
    return { day: d, video: x.video, short: x.short, livestream: x.livestream, tip: `${long(d)}: ${x.video} Videos, ${x.short} Shorts, ${x.livestream} Livestreams · ${num(x.views)} Aufrufe · Twitch ${twitchKnown(d) === null ? "keine Daten" : `${dec(twitchOf(d))} h`}` };
  });
  const viewDays: ChartDay[] = span.map((d) => {
    const x = byDay.get(d)!;
    const vs = mine.filter((v) => dayOf(v.at) === d);
    const f = (k: YtFormat) => vs.filter((v) => v.format === k).reduce((s, v) => s + v.views, 0);
    return { day: d, video: f("video"), short: f("short"), livestream: f("livestream"), tip: `${long(d)}: ${num(x.views)} Aufrufe für ${x.n} Uploads dieses Tages` };
  });
  const seasonDays = span.filter((d) => d >= SEASON_DAY);
  const perDay = (from: string, to: string) => {
    const ds = seasonDays.filter((d) => d >= from && d < to);
    return ds.length ? ds.reduce((s, d) => s + byDay.get(d)!.n, 0) / ds.length : 0;
  };
  const peak = seasonDays.map((d) => ({ d, n: byDay.get(d)!.n })).sort((a, b) => b.n - a.n)[0];

  // Formate
  const formats = FORMATS.map((f) => {
    const vs = mine.filter((v) => v.format === f.key);
    return { ...f, n: vs.length, views: vs.reduce((s, v) => s + v.views, 0), med: median(vs.map((v) => v.views)) };
  });
  const maxFmtViews = Math.max(1, ...formats.map((f) => f.views));

  // Nennungen in Titeln: Name oder Twitch-Login als eigenes Wort (mind. 4 Zeichen), nicht der eigene
  const terms = Object.values(state.players)
    .map((p) => ({ id: p.id, re: [...new Set([p.name, p.twitchLogin, p.id].filter((x): x is string => !!x && x.length >= 4).map((x) => x.toLowerCase()))] }))
    .filter((t) => t.re.length);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const reOf = new Map(terms.map((t) => [t.id, new RegExp(`(^|[^a-z0-9_äöü])@?(${t.re.map(esc).join("|")})(?![a-z0-9_äöü])`, "i")]));
  const mentions: { from: string; to: string; video: YtVideo }[] = [];
  for (const v of all) for (const [id, re] of reOf) if (id !== v.player && re.test(v.title)) mentions.push({ from: v.player, to: id, video: v });
  const countBy = (list: typeof mentions, key: "from" | "to") => {
    const m = new Map<string, number>();
    for (const x of list) m.set(x[key], (m.get(x[key]) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const named = countBy(player ? mentions.filter((m) => m.from === player) : mentions, "to").filter(([id]) => state.players[id]);
  const namedBy = player ? countBy(mentions.filter((m) => m.to === player), "from") : countBy(mentions, "from");
  const maxNamed = Math.max(1, ...named.map((x) => x[1]));
  const maxNamedBy = Math.max(1, ...namedBy.map((x) => x[1]));

  // Top-Uploads
  const top = [...mine].sort((a, b) => b.views - a.views);
  const maxCreatorViews = Math.max(1, ...per.map((r) => r.views));

  // Bonus und Live-Zeit (lib/youtubeInsights.ts)
  const bonus = data.insights.bonus.filter((r) => !player || r.player === player);
  const medianBonus = data.insights.bonus.length ? median(data.insights.bonus.map((r) => r.factor)) : null;
  const bonusSkipped = data.insights.bonusSkipped.filter((r) => (!player || r.player === player) && state.players[r.player]);
  const bonusUp = data.insights.bonus.filter((r) => r.factor >= 1).length;
  const liveRows = data.insights.live.filter((r) => r.youtubeS > 0 && (!player || r.player === player)).sort((a, b) => b.youtubeS - a.youtubeS);
  const maxLive = Math.max(1, ...liveRows.map((r) => r.twitchS + r.youtubeOnlyS));

  const base = "/youtube";

  return { player, name, pick, base, creators, mine, views, likes, comments, liveS, subs, me, per, rank, data, all, perDay, peak, chartDays, span, twitchKnown, insightDay, viewDays, top, who, maxCreatorViews, formats, maxFmtViews, named, maxNamed, namedBy, maxNamedBy, medianBonus, bonusUp, bonus, bonusSkipped, liveRows, maxLive, subsHist };
}
type YoutubeView = Awaited<ReturnType<typeof loadYoutube>>;

async function Youtube(props: PageProps<"/youtube">) {
  const v = await loadYoutube(props);
  const { player, name, all, subsHist, data, creators, who } = v;
  return (
    <>
      <Kopf v={v} />

      <Kennzahlen v={v} />

      <Kanaele v={v} />

      <Verlauf v={v} />

      <AufrufeJeTag v={v} />

      <TopVideos v={v} />

      <CreatorTabelle v={v} />

      <Formate v={v} />

      <section className="block" data-tone="paper" aria-labelledby="yt-laenge">
        <div className="wrap">
          <h2 className="t-2" id="yt-laenge">
            Länge und Aufrufe
          </h2>
          <p className="yt-lead">Jeder Punkt ein Upload.{player ? ` Die von ${name(player)} sind hervorgehoben.` : ""}</p>
          <Scatter videos={all} mark={player} name={name} />
        </div>
      </section>

      <Namen v={v} />

      <SubsSection subs={subsHist} channels={data.channels} players={creators} player={player} who={(id) => who(id)} name={name} />

      <Bonus v={v} />

      <LiveVergleich v={v} />
    </>
  );
}

/** Titel und Kanal-Auswahl */
function Kopf({ v }: { v: YoutubeView }) {
  const { player, name, pick, base, creators } = v;
  return (
    <section className="block page-head" data-tone="ender">
      <div className="wrap">
        <p className="eyebrow">Uploads</p>
        <h1 className="t-1">{player ? `${name(player)} auf YouTube` : "YouTube"}</h1>
        <p className="lead">
          Was die Teilnehmer zu CraftAttack 14 auf YouTube veröffentlichen: Videos, Shorts und Livestreams, neben Twitch. Nur Kanäle, die die Teilnehmer selbst verlinken;
          Zahlen von der offiziellen YouTube-Schnittstelle, alle 6 Stunden aktualisiert. Als CraftAttack zählt, was „Craft Attack“ im Titel oder Staffel 14 in der
          Beschreibung nennt.
        </p>
        <div className="yt-pick">
          <PlayerPickNav players={pick} value={player} base={base} label="Spieler" />
        </div>
        <PlayerMemory value={player} known={creators} />
      </div>
    </section>
  );
}

/** Kacheln mit den Summen */
function Kennzahlen({ v }: { v: YoutubeView }) {
  const { mine, views, likes, comments, liveS, subs, player, me, per, rank, creators } = v;
  return (
    <section className="block block--tight" data-tone="ink">
      <div className="wrap">
        <dl className="grid st-figs st-figs--7">
          <Link href={boardHref("youtubeUploads")} className="box st-fig" data-tone="youtube">
            <dt>Uploads</dt>
            <FigValue>{num(mine.length)}</FigValue>
          </Link>
          <Link href={boardHref("youtubeViews")} className="box st-fig" data-tone="white">
            <dt title="Summe der aktuellen Aufrufe aller CraftAttack-Uploads">Aufrufe</dt>
            <FigValue unit={fig(views)[1]}>{fig(views)[0]}</FigValue>
          </Link>
          <div className="box st-fig" data-tone="white">
            <dt>Likes</dt>
            <FigValue unit={fig(likes)[1]}>{fig(likes)[0]}</FigValue>
          </div>
          <div className="box st-fig" data-tone="white">
            <dt>Kommentare</dt>
            <FigValue unit={fig(comments)[1]}>{fig(comments)[0]}</FigValue>
          </div>
          <Link href={"#yt-live"} className="box st-fig" data-tone="white">
            <dt title="Live-Zeit der CraftAttack-Livestreams auf YouTube">Live auf YouTube</dt>
            <FigValue unit="h">{dec(liveS / 3600, 0)}</FigValue>
          </Link>
          <Link href={"#yt-abos"} className="box st-fig" data-tone="white">
            <dt title="Abonnenten der Kanäle mit CraftAttack-Uploads (doppelte Zuschauer zählen mehrfach)">Abos</dt>
            <FigValue unit={fig(subs)[1]}>{fig(subs)[0]}</FigValue>
          </Link>
          {player && me ? (
            <Link href={boardHref("youtubeViews")} className="box st-fig" data-tone="white">
              <dt title="Platz nach Aufrufen unter allen Creators mit CraftAttack-Uploads">Platz</dt>
              <FigValue unit={`von ${per.length}`}>{num(rank)}</FigValue>
            </Link>
          ) : (
            <Link href={"#yt-creator"} className="box st-fig" data-tone="white">
              <dt>Creator</dt>
              <FigValue>{num(creators.length)}</FigValue>
            </Link>
          )}
        </dl>
      </div>
    </section>
  );
}

/** Kanäle des gewählten Spielers */
function Kanaele({ v }: { v: YoutubeView }) {
  const { player, me, data, all, name, per } = v;
  return (
    player && me && (
      <section className="block" data-tone="paper" aria-labelledby="yt-kanaele">
        <div className="wrap">
          <h2 className="t-2" id="yt-kanaele">
            Kanäle
          </h2>
          <ul className="yt-channels">
            {data.channels
              .filter((c) => c.player === player)
              .sort((a, b) => (b.subs ?? 0) - (a.subs ?? 0))
              .map((c) => {
                const n = all.filter((v) => v.channel === c.id).length;
                return (
                  <li key={c.id} className="box" data-tone="white">
                    <a href={`https://www.youtube.com/channel/${encodeURIComponent(c.id)}`} target="_blank" rel="noopener noreferrer">
                      <b>{c.title}</b>
                    </a>
                    <small className="muted">
                      {c.handle ?? ""} · {c.subs !== null ? `${compact(c.subs)} Abos` : "Abos verborgen"} · {num(n)} CraftAttack-Uploads
                    </small>
                  </li>
                );
              })}
          </ul>
          <p className="yt-lead">
            {me.share !== null && (
              <>
                Seit Staffelstart waren <strong>{Math.round(me.share * 100)} %</strong> aller Uploads von {name(player)} CraftAttack ({num(Math.round(me.share * (data.seasonUploads[player] ?? 0)))} von{" "}
                {num(data.seasonUploads[player] ?? 0)}).{" "}
              </>
            )}
            Im Schnitt {num(me.avg)} Aufrufe je Upload (alle Creator: {num(median(per.map((r) => r.avg)))} im Median), {dec(me.likeRate)} Likes je 1.000 Aufrufe.{" "}
            <Link href={`/spieler/${encodeURIComponent(player)}`}>Profil von {name(player)}</Link>
          </p>
        </div>
      </section>
    )
  );
}

/** Uploads je Tag */
function Verlauf({ v }: { v: YoutubeView }) {
  const { perDay, peak, player, data, chartDays, span, twitchKnown, insightDay } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="yt-verlauf">
      <div className="wrap">
        <h2 className="t-2" id="yt-verlauf">
          Uploads je Tag
        </h2>
        <p className="yt-lead">
          Bis zum 31.10. im Schnitt <strong>{dec(perDay(SEASON_DAY, DEATH_DAY))}</strong> CraftAttack-Uploads am Tag, ab dem Todestag{" "}
          <strong>{dec(perDay(DEATH_DAY, "9999"))}</strong>
          {peak && peak.n > 0 ? ` · am meisten am ${long(peak.d)} (${num(peak.n)})` : ""}. Daneben {player ? "seine" : "alle"} Stunden live auf Twitch, auch vor der Staffel
          {data.twitchFirst ? ` (ab ${long(data.twitchFirst)}; ältere VODs hat Twitch schon gelöscht)` : ""}
          {player ? "" : ", und die meisten Spieler gleichzeitig online"}.
        </p>
        <DayChart
          data={chartDays}
          label="CraftAttack-Uploads auf YouTube pro Tag neben Twitch-Stream-Zeit"
          barUnit={(v) => `${num(v)} Uploads`}
          lines={[
            { cls: "yt-chart__viewers", label: "Stunden live auf Twitch", values: span.map(twitchKnown), unit: (v) => `${dec(v, 0)} h` },
            ...(player ? [] : [{ cls: "yt-chart__online", label: "Spieler online, Tageshöchstwert", values: span.map((d) => insightDay.get(d)?.onlineMax ?? null), unit: (v: number) => num(v) }]),
          ]}
        />
      </div>
    </section>
  );
}

/** Aufrufe nach Upload-Tag */
function AufrufeJeTag({ v }: { v: YoutubeView }) {
  const { viewDays } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="yt-aufrufe">
      <div className="wrap">
        <h2 className="t-2" id="yt-aufrufe">
          Aufrufe nach Veröffentlichungstag
        </h2>
        <p className="yt-lead">Heutige Aufrufe aller Uploads, nach dem Tag, an dem sie erschienen sind. Ältere Videos hatten mehr Zeit, Aufrufe zu sammeln.</p>
        <DayChart data={viewDays} label="Aufrufe der CraftAttack-Uploads nach Veröffentlichungstag" barUnit={(v) => `${compact(v)} Aufrufe`} lines={[]} />
      </div>
    </section>
  );
}

/** Meistgesehene Uploads */
function TopVideos({ v }: { v: YoutubeView }) {
  const { player, top, who } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="yt-top">
      <div className="wrap">
        <h2 className="t-2" id="yt-top">
          {player ? "Alle Uploads" : "Meistgesehen"}
        </h2>
        <ShowMore height={620} label="Uploads">
          <div className="yt-scroll">
            <table className="yt-table">
              <thead>
                <tr>
                  <th className="yt-num">#</th>
                  <th>Titel</th>
                  {!player && <th>Creator</th>}
                  <th>Art</th>
                  <th className="yt-num">Erschienen</th>
                  <th className="yt-num">Länge</th>
                  <th className="yt-num">Aufrufe</th>
                  <th className="yt-num">Likes</th>
                  <th className="yt-num">Kommentare</th>
                </tr>
              </thead>
              <tbody>
                {(player ? top : top.slice(0, 50)).map((v, i) => (
                  <tr key={v.id}>
                    <td className="yt-num">{i + 1}</td>
                    <td className="yt-title">
                      <a href={watch(v.id)} target="_blank" rel="noopener noreferrer">
                        {v.title}
                      </a>
                    </td>
                    {!player && <td>{who(v.player)}</td>}
                    <td>
                      <i className={`yt-key yt-key--${v.format}`} /> {FORMATS.find((f) => f.key === v.format)!.label}
                    </td>
                    <td className="yt-num">{dmTimeFmt.format(new Date(v.at))}</td>
                    <td className="yt-num">{v.format === "livestream" && v.liveS ? len(v.liveS) : len(v.dur)}</td>
                    <td className="yt-num">
                      <strong>{num(v.views)}</strong>
                    </td>
                    <td className="yt-num">{v.likes !== null ? num(v.likes) : "–"}</td>
                    <td className="yt-num">{v.comments !== null ? num(v.comments) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ShowMore>
      </div>
    </section>
  );
}

/** Alle Creator nach Aufrufen */
function CreatorTabelle({ v }: { v: YoutubeView }) {
  const { player, per, who, maxCreatorViews } = v;
  return (
    !player && (
      <section className="block" data-tone="paper" aria-labelledby="yt-creator">
        <div className="wrap">
          <h2 className="t-2" id="yt-creator">
            Creator
          </h2>
          <p className="yt-lead">
            Alle Teilnehmer mit CraftAttack-Uploads nach Aufrufen. „Anteil CA“ = wie viele ihrer Uploads seit Staffelstart CraftAttack waren. Name anklicken für die
            Einzelansicht.
          </p>
          <ShowMore height={720} label="Creator">
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th className="yt-num">#</th>
                    <th>Creator</th>
                    <th className="yt-num">Uploads</th>
                    <th className="yt-num" title="Videos / Shorts / Livestreams">V / S / L</th>
                    <th className="yt-num">Aufrufe</th>
                    <th aria-hidden="true" />
                    <th className="yt-num">Ø je Upload</th>
                    <th className="yt-num" title="Likes je 1.000 Aufrufe">Likes ‰</th>
                    <th className="yt-num">Anteil CA</th>
                    <th className="yt-num">Abos</th>
                  </tr>
                </thead>
                <tbody>
                  {per.map((r, i) => (
                    <tr key={r.p}>
                      <td className="yt-num">{i + 1}</td>
                      <td>{who(r.p)}</td>
                      <td className="yt-num">{num(r.n)}</td>
                      <td className="yt-num">
                        <small>
                          {r.video} / {r.short} / {r.live}
                        </small>
                      </td>
                      <td className="yt-num">
                        <strong>{compact(r.views)}</strong>
                      </td>
                      <td className="yt-barcell">
                        <Bar v={r.views} max={maxCreatorViews} />
                      </td>
                      <td className="yt-num">{compact(r.avg)}</td>
                      <td className="yt-num">{dec(r.likeRate)}</td>
                      <td className="yt-num">{r.share !== null ? `${Math.round(r.share * 100)} %` : "–"}</td>
                      <td className="yt-num">{r.subs ? compact(r.subs) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ShowMore>
        </div>
      </section>
    )
  );
}

/** Videos, Shorts und Livestreams im Vergleich */
function Formate({ v }: { v: YoutubeView }) {
  const { formats, maxFmtViews, mine } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="yt-formate">
      <div className="wrap yt-two">
        <div>
          <h2 className="t-2" id="yt-formate">
            Formate
          </h2>
          <div className="yt-scroll">
          <table className="yt-table">
            <thead>
              <tr>
                <th>Art</th>
                <th className="yt-num">Anzahl</th>
                <th className="yt-num">Aufrufe</th>
                <th aria-hidden="true" />
                <th className="yt-num" title="Typische Aufrufe je Upload">Median</th>
              </tr>
            </thead>
            <tbody>
              {formats.map((f) => (
                <tr key={f.key}>
                  <td>
                    <i className={`yt-key yt-key--${f.key}`} /> {f.plural}
                  </td>
                  <td className="yt-num">{num(f.n)}</td>
                  <td className="yt-num">{compact(f.views)}</td>
                  <td className="yt-barcell">
                    <Bar v={f.views} max={maxFmtViews} cls={`yt-bar--${f.key}`} />
                  </td>
                  <td className="yt-num">{f.n ? compact(f.med) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
        <div>
          <h2 className="t-2">Wann hochgeladen wird</h2>
          <Heatmap videos={mine} />
        </div>
      </div>
    </section>
  );
}

/** Wer wen im Titel nennt */
function Namen({ v }: { v: YoutubeView }) {
  const { player, name, named, who, maxNamed, namedBy, maxNamedBy } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="yt-namen">
      <div className="wrap yt-two">
        <div>
          <h2 className="t-2" id="yt-namen">
            {player ? `Wen ${name(player)} im Titel nennt` : "Wer in Titeln genannt wird"}
          </h2>
          <p className="yt-lead">Name oder Twitch-Name eines anderen Teilnehmers im Titel eines CraftAttack-Uploads (auch als @Erwähnung).</p>
          {named.length ? (
            <ShowMore height={420} label="Spieler">
              <ol className="yt-rank">
                {named.map(([id, n]) => (
                  <li key={id}>
                    {who(id)} <Bar v={n} max={maxNamed} /> <b className="yt-num">{num(n)}</b>
                  </li>
                ))}
              </ol>
            </ShowMore>
          ) : (
            <p className="muted">Niemand.</p>
          )}
        </div>
        <div>
          <h2 className="t-2">{player ? `Wer ${name(player)} im Titel nennt` : "Wer andere im Titel nennt"}</h2>
          <p className="yt-lead">{player ? "Uploads anderer Creator mit seinem Namen im Titel." : "Creator nach Zahl der Nennungen anderer Teilnehmer in ihren Titeln."}</p>
          {namedBy.length ? (
            <ShowMore height={420} label="Spieler">
              <ol className="yt-rank">
                {namedBy.map(([id, n]) => (
                  <li key={id}>
                    {who(id)} <Bar v={n} max={maxNamedBy} /> <b className="yt-num">{num(n)}</b>
                  </li>
                ))}
              </ol>
            </ShowMore>
          ) : (
            <p className="muted">Niemand.</p>
          )}
        </div>
      </div>
    </section>
  );
}

/** CraftAttack gegen andere Videos desselben Kanals */
function Bonus({ v }: { v: YoutubeView }) {
  const { medianBonus, bonusUp, data, bonus, who, bonusSkipped, name } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="yt-bonus">
      <div className="wrap">
        <h2 className="t-2" id="yt-bonus">
          Hat sich CraftAttack auf YouTube gelohnt?
        </h2>
        <p className="yt-lead">
          Verglichen wird <strong>je Kanal</strong>: CraftAttack-14-Videos gegen die Videos ohne CraftAttack auf demselben Kanal, seit Staffelbeginn. Ein Zweitkanal hat
          andere Zuschauerzahlen als der Hauptkanal, darum stehen Creator mit mehreren Kanälen mehrfach da. Nur normale Videos (keine Shorts und Livestreams), mindestens
          drei Tage alt (frische Videos sammeln noch Aufrufe), mindestens fünf je Seite. Videos zu alten Staffeln wie Rundtouren durch CraftAttack 13 zählen nicht.
        </p>
        <p className="yt-lead">
          „Typisch“ ist der Median: Ein einzelnes Video mit sehr vielen Aufrufen verschiebt ihn kaum, anders als den Durchschnitt. „Darüber“ zeigt zusätzlich, wie viele
          CraftAttack-Videos mehr Aufrufe hatten als das typische andere Video.
          {medianBonus !== null && (
            <>
              {" "}
              Auf {num(bonusUp)} von {num(data.insights.bonus.length)} Kanälen lief CraftAttack besser, im Mittel mit {factor(medianBonus)} so vielen Aufrufen.
            </>
          )}
        </p>
        {bonus.length ? (
          <div className="yt-scroll">
            <table className="yt-table">
              <thead>
                <tr>
                  <th>Creator</th>
                  <th>Kanal</th>
                  <th className="yt-num">CraftAttack</th>
                  <th className="yt-num">Andere</th>
                  <th className="yt-num" title="CraftAttack-Videos mit mehr Aufrufen als das typische andere Video">Darüber</th>
                  <th className="yt-num">Faktor</th>
                  <th aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {bonus.map((r) => {
                  const f = Math.max(-1, Math.min(1, Math.log10(r.factor) / 1.3));
                  return (
                    <tr key={r.channel}>
                      <td>{who(r.player)}</td>
                      <td>{r.channelTitle}</td>
                      <td className="yt-num">
                        {num(Math.round(r.caMedian))} <small>({r.ca} Videos)</small>
                      </td>
                      <td className="yt-num">
                        {num(Math.round(r.otherMedian))} <small>({r.other})</small>
                      </td>
                      <td className="yt-num">
                        {r.above} von {r.ca}
                      </td>
                      <td className="yt-num">
                        <strong data-up={r.factor >= 1 ? "" : undefined}>{factor(r.factor)}</strong>
                      </td>
                      <td className="yt-factor">
                        <span>
                          <i style={{ left: `${50 + Math.min(0, f) * 50}%`, width: `${Math.abs(f) * 50}%` }} data-up={f >= 0 ? "" : undefined} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Zu wenige Videos für einen Vergleich (mindestens fünf CraftAttack- und fünf andere Videos auf einem Kanal seit Staffelbeginn).</p>
        )}
        {bonusSkipped.length > 0 && (
          <p className="yt-lead muted">
            Nicht vergleichbar, weil auf dem Kanal zu wenige Videos der einen oder anderen Art liegen (CraftAttack / andere):{" "}
            {bonusSkipped.map((r, i) => (
              <span key={r.channelTitle + r.player}>
                {i ? ", " : ""}
                {r.channelTitle}
                {r.channelTitle.toLowerCase().includes(name(r.player).toLowerCase()) ? "" : ` (${name(r.player)})`} {r.ca}/{r.other}
              </span>
            ))}
            . Kanäle mit fast nur CraftAttack (VOD- und Uncut-Kanäle) lassen sich so nicht bewerten.
          </p>
        )}
      </div>
    </section>
  );
}

/** Live-Zeit auf Twitch und YouTube */
function LiveVergleich({ v }: { v: YoutubeView }) {
  const { liveRows, who, maxLive } = v;
  return (
    <section className="block" data-tone="paper" aria-labelledby="yt-live">
      <div className="wrap">
        <h2 className="t-2" id="yt-live">
          Live-Zeit auf beiden Plattformen
        </h2>
        <p className="yt-lead">
          Alle Livestreams seit Staffelbeginn, die auf YouTube als Video geblieben sind (nicht nur CraftAttack), neben der Twitch-Zeit laut Tracker. „Nur YouTube“ = kein
          gleichzeitiger Twitch-Stream.
        </p>
        {liveRows.length ? (
          <div className="yt-scroll">
            <table className="yt-table">
              <thead>
                <tr>
                  <th>Spieler</th>
                  <th className="yt-num">Twitch</th>
                  <th className="yt-num">YouTube</th>
                  <th className="yt-num">nur YouTube</th>
                  <th className="yt-num">Gesamt</th>
                  <th aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {liveRows.map((r) => (
                  <tr key={r.player} data-yt={r.youtubeOnlyS > 0 ? "" : undefined}>
                    <td>{who(r.player)}</td>
                    <td className="yt-num">{h(r.twitchS)}</td>
                    <td className="yt-num">
                      {h(r.youtubeS)} · {r.youtubeStreams}×
                    </td>
                    <td className="yt-num">{r.youtubeOnlyS > 0 ? h(r.youtubeOnlyS) : "–"}</td>
                    <td className="yt-num">
                      <strong>{h(r.twitchS + r.youtubeOnlyS)}</strong>
                    </td>
                    <td className="yt-stack">
                      <span className="yt-stack__tw" style={{ width: `${(r.twitchS / maxLive) * 100}%` }} />
                      <span className="yt-stack__yt" style={{ width: `${(r.youtubeOnlyS / maxLive) * 100}%` }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Keine YouTube-Livestreams seit Staffelbeginn.</p>
        )}
        <p className="yt-lead">
          <i className="yt-key yt-key--tw" /> Twitch <i className="yt-key yt-key--livestream" /> nur YouTube
        </p>
      </div>
    </section>
  );
}

export default function Page(props: PageProps<"/youtube">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Uploads" title="YouTube" />}>
      <Youtube {...props} />
    </Suspense>
  );
}
