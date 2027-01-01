import type { LucideIcon } from "lucide-react";
import { Bar, DayChart, WeekHeatmap, type Segment } from "@/components/HubCharts";
import { playerHref } from "@/lib/ui/playerHref";
import { Fig } from "@/components/Fig";
import { Explain } from "@/components/Explain";
import { DataTable } from "@/components/DataTable";
import { PageHead } from "@/components/PageHead";
import { PickBand } from "@/components/PickBand";
import { Section } from "@/components/Section";
import { dayRange } from "@/lib/core/dayRange";
import { isoDayFmt, utcDayFmt, dmTimeFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { boardHref } from "@/lib/stats/leaderboards";
import { connection } from "next/server";
import { Head } from "@/components/Head";
import { ShowMore } from "@/components/ShowMore";
import { SegLinks } from "@/components/Seg";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { loadTracker } from "@/lib/core/data";
import { num, bigNum, bigParts, dec } from "@/lib/ui/format";
import { sumEarnings, uploadEarnings, YT_MIN_SUBS } from "@/lib/youtube/youtubeEarnings";
import { getYoutubePage, type YtFormat, type YtVideo } from "@/lib/youtube/youtubePage";
import { eurRange, eurRough, FORMATS, len, median, videoHref, watch } from "@/lib/youtube/youtubeFormat";
import { mentionPatterns } from "@/lib/youtube/titleMentions";
import { getYoutubeSubs } from "@/lib/youtube/youtubeSubsView";
import "./youtube.css";

const DEATH_DAY = "2026-11-01";
const SEASON_DAY = "2026-10-10";
/** Tagesverlauf ab hier: einige Wochen vor Staffelbeginn zum Vergleich */
const CHART_FROM = "2026-09-15";

const long = (d: string) => utcDayFmt.format(new Date(`${d}T12:00:00Z`));
const dayOf = (ms: number) => isoDayFmt.format(new Date(ms));
const h = (s: number) => `${dec(s / 3600)} h`;
const factor = (f: number) => `×${f.toLocaleString("de-DE", { maximumFractionDigits: f >= 10 ? 0 : 1, minimumFractionDigits: f >= 10 ? 0 : 1 })}`;
/* ---------- Diagramme (SVG, ohne Bibliothek) ---------- */

export interface ChartDay {
  day: string;
  video: number;
  vod: number;
  short: number;
  livestream: number;
  tip: string;
}
export interface ChartLine {
  cls: string;
  label: string;
  values: (number | null)[];
  unit: (v: number) => string;
}

/** Je Tag gestapelte Balken der Formate und bis zu zwei Linien */
export function FormatDays({ data, lines = [], barUnit, label }: { data: ChartDay[]; lines?: ChartLine[]; barUnit: (v: number) => string; label: string }) {
  const days = data.map((d) => ({
    day: d.day,
    tip: d.tip,
    segs: [
      [d.video, "yt-chart__video"],
      [d.vod, "yt-chart__vod"],
      [d.short, "yt-chart__short"],
      [d.livestream, "yt-chart__live"],
    ] as Segment[],
  }));
  return (
    <DayChart days={days} lines={lines} label={label} barUnit={barUnit}>
      <span>
        <i className="yt-chart__video" /> Videos
      </span>
      <span>
        <i className="yt-chart__vod" /> Stream-VODs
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
    </DayChart>
  );
}

/** Länge gegen Aufrufe, beide logarithmisch; `mark` = hervorgehobener Spieler */
export function Scatter({ videos, mark, name }: { videos: YtVideo[]; mark: string | null; name: (id: string) => string }) {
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
              {bigNum(v)}
            </text>
          </g>
        ))}
        {sorted.map((v) => (
          <a key={v.id} href={videoHref(v.id)}>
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
          <i className="yt-chart__vod" /> Stream-VODs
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

/* ---------- Seite ---------- */

/** Alle Zahlen der Seite; die Abschnitte darunter zeigen sie nur an */
export async function loadYoutube(searchParams: Promise<Record<string, string | string[] | undefined>>, base: string) {
  // Zuerst: getYoutubePage liest Date.now(), das meldet Next.js sonst als Fehler
  await connection();
  const sp = await searchParams;
  const [data, { state }, subsHist] = await Promise.all([getYoutubePage(), loadTracker(), getYoutubeSubs()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const who = (id: string, size = 24) => (
    <Link className="yt-who" href={`${base}?spieler=${encodeURIComponent(id)}`} scroll={false}>
      <Head id={id} uuid={state.players[id]?.uuid} name={name(id)} size={size} decorative /> <span>{name(id)}</span>
    </Link>
  );
  const creators = [...new Set(data.videos.map((v) => v.player))].filter((p) => state.players[p]);
  const player = typeof sp.spieler === "string" && creators.includes(sp.spieler) ? sp.spieler : null;
  const pick = creators.map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid, alias: state.players[id]?.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const all = data.videos.filter((v) => state.players[v.player]);
  const mine = player ? all.filter((v) => v.player === player) : all;

  const channelSubs = new Map(data.channels.map((c) => [c.id, c.subs]));
  const earnOf = new Map(all.map((v) => [v.id, uploadEarnings(v, channelSubs.get(v.channel), data.made)]));
  const earnSum = (vs: YtVideo[]) => sumEarnings(vs.map((v) => earnOf.get(v.id)!));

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
        vod: n("vod"),
        short: n("short"),
        live: n("livestream"),
        views,
        likes,
        comments,
        subs,
        earn: earnSum(vs),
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

  const earn = earnSum(mine);

  // Tagesverlauf
  const lastDay = dayOf(data.made);
  const firstDay = player && mine.length ? [CHART_FROM, dayOf(mine[0].at)].sort()[0] : CHART_FROM;
  const span = dayRange(firstDay, lastDay);
  const byDay = new Map(span.map((d) => [d, { video: 0, vod: 0, short: 0, livestream: 0, views: 0, n: 0 }]));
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
    return { day: d, video: x.video, vod: x.vod, short: x.short, livestream: x.livestream, tip: `${long(d)}: ${x.video} Videos, ${x.vod} Stream-VODs, ${x.short} Shorts, ${x.livestream} Livestreams · ${num(x.views)} Aufrufe · Twitch ${twitchKnown(d) === null ? "keine Daten" : `${dec(twitchOf(d))} h`}` };
  });
  const viewDays: ChartDay[] = span.map((d) => {
    const x = byDay.get(d)!;
    const vs = mine.filter((v) => dayOf(v.at) === d);
    const f = (k: YtFormat) => vs.filter((v) => v.format === k).reduce((s, v) => s + v.views, 0);
    return { day: d, video: f("video"), vod: f("vod"), short: f("short"), livestream: f("livestream"), tip: `${long(d)}: ${num(x.views)} Aufrufe für ${x.n} Uploads dieses Tages` };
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
    return { ...f, n: vs.length, views: vs.reduce((s, v) => s + v.views, 0), earn: earnSum(vs), med: median(vs.map((v) => v.views)) };
  });
  const maxFmtViews = Math.max(1, ...formats.map((f) => f.views));

  // Nennungen in Titeln, nicht der eigene Name
  const reOf = mentionPatterns(Object.values(state.players));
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

  // Bonus und Live-Zeit (lib/youtube/youtubeInsights.ts)
  const bonus = data.insights.bonus.filter((r) => !player || r.player === player);
  const medianBonus = data.insights.bonus.length ? median(data.insights.bonus.map((r) => r.factor)) : null;
  const bonusSkipped = data.insights.bonusSkipped.filter((r) => (!player || r.player === player) && state.players[r.player]);
  const bonusUp = data.insights.bonus.filter((r) => r.factor >= 1).length;
  const liveRows = data.insights.live.filter((r) => r.youtubeS > 0 && (!player || r.player === player)).sort((a, b) => b.youtubeS - a.youtubeS);
  const maxLive = Math.max(1, ...liveRows.map((r) => r.twitchS + r.youtubeOnlyS));


  const uuidOf = (id: string) => state.players[id]?.uuid;
  return { player, name, uuidOf, pick, base, sp, creators, mine, views, likes, comments, liveS, subs, earn, me, per, rank, data, all, perDay, peak, chartDays, span, twitchKnown, insightDay, viewDays, top, who, maxCreatorViews, formats, maxFmtViews, named, maxNamed, namedBy, maxNamedBy, medianBonus, bonusUp, bonus, bonusSkipped, liveRows, maxLive, subsHist };
}
export type YoutubeView = Awaited<ReturnType<typeof loadYoutube>>;

/** Titel und Kanal-Auswahl */
export function Kopf({ v, title, lead, kinds }: { v: YoutubeView; title?: string; lead?: React.ReactNode; kinds?: { icon: LucideIcon; label: string; hint?: string }[] }) {
  const { player, name, pick, base, creators } = v;
  const head = title ?? "YouTube";
  return (
    <>
      <PageHead eyebrow="YouTube" title={player ? `${name(player)}: ${head}` : head}>
      {lead ? <p className="lead">{lead}</p> : <p className="lead">
        CraftAttack 14 auf YouTube: Videos, Stream-VODs, Shorts und Livestreams.{" "}
        <Explain label="Woher die Zahlen kommen">
          Nur Kanäle, die die Teilnehmer selbst verlinken; Zahlen von der offiziellen YouTube-Schnittstelle, alle 6 Stunden aktualisiert. Als CraftAttack zählt, was
          „Craft Attack“ im Titel oder Staffel 14 in der Beschreibung nennt.
        </Explain>
      </p>}
        {kinds && (
          <ul className="lead-kinds" aria-label="Inhalt">
            {kinds.map((k) => (
              <li key={k.label} title={k.hint}>
                <k.icon size={16} aria-hidden /> {k.label}
              </li>
            ))}
          </ul>
        )}
      </PageHead>
      <PickBand>
        <PlayerPickNav players={pick} value={player} base={base} label="Spieler" />
        <PlayerMemory value={player} known={creators} />
      </PickBand>
    </>
  );
}

/** Kacheln mit den Summen */
export function Kennzahlen({ v }: { v: YoutubeView }) {
  const { mine, views, likes, comments, liveS, subs, earn, player, me, per, rank, creators } = v;
  const reHref = player ? `/youtube/reaktionen?spieler=${encodeURIComponent(player)}` : "/youtube/reaktionen";
  return (
    <Section tone="ink" tight>
      <dl className="grid st-figs">
        <Fig href={boardHref("youtubeUploads")} tone="youtube" label="Uploads">{num(mine.length)}</Fig>
        <Fig href={boardHref("youtubeViews")} tone="white" label="Aufrufe" hint="Summe der aktuellen Aufrufe aller CraftAttack-Uploads" unit={bigParts(views)[1]}>{bigParts(views)[0]}</Fig>
        <Fig href="/youtube/creator#yt-einnahmen" tone="white" label="Einnahmen (geschätzt)" hint={`Werbeeinnahmen, geschätzt: ${eurRange(earn)}`}>{eurRough(earn.mid)}</Fig>
        <Fig href={reHref} tone="white" label="Likes" unit={bigParts(likes)[1]}>{bigParts(likes)[0]}</Fig>
        <Fig href={reHref} tone="white" label="Kommentare" unit={bigParts(comments)[1]}>{bigParts(comments)[0]}</Fig>
        <Fig href="/youtube/streams#yt-live" tone="white" label="Live auf YouTube" hint="Live-Zeit der CraftAttack-Livestreams auf YouTube" unit="h">{dec(liveS / 3600, 0)}</Fig>
        <Fig href="/youtube/creator#yt-abos" tone="white" label="Abos" hint="Abonnenten der Kanäle mit CraftAttack-Uploads (doppelte Zuschauer zählen mehrfach)" unit={bigParts(subs)[1]}>{bigParts(subs)[0]}</Fig>
        {player && me ? (
          <Fig href={boardHref("youtubeViews")} tone="white" label="Platz" hint="Platz nach Aufrufen unter allen Creators mit CraftAttack-Uploads" unit={`von ${per.length}`}>{num(rank)}</Fig>
        ) : (
          <Fig href="/youtube/creator" tone="white" label="Creator">{num(creators.length)}</Fig>
        )}
      </dl>
    </Section>
  );
}

/** Kanäle des gewählten Spielers */
export function Kanaele({ v }: { v: YoutubeView }) {
  const { player, me, data, all, name, per } = v;
  return (
    player && me && (
      <Section id="yt-kanaele" title="Kanäle" tone="paper">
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
                    {c.handle ?? ""} · {c.subs !== null ? `${bigNum(c.subs)} Abos` : "Abos verborgen"} · {num(n)} CraftAttack-Uploads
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
          <Link href={playerHref(player)}>Profil von {name(player)}</Link>
        </p>
      </Section>
    )
  );
}

/** Uploads je Tag */
export function Verlauf({ v }: { v: YoutubeView }) {
  const { perDay, peak, player, data, chartDays, span, twitchKnown, insightDay } = v;
  return (
    <Section id="yt-verlauf" title="Uploads je Tag" tone="paper">
      <p className="yt-lead">
        Ø <strong>{dec(perDay(SEASON_DAY, DEATH_DAY))}</strong> Uploads am Tag bis 31.10., danach <strong>{dec(perDay(DEATH_DAY, "9999"))}</strong>{" "}
        <Explain label="Was das Diagramm zeigt">
          Ab dem Todestag (31.10.) gilt der zweite Schnitt{peak && peak.n > 0 ? `; am meisten am ${long(peak.d)} (${num(peak.n)})` : ""}. Daneben {player ? "seine" : "alle"}{" "}
          Stunden live auf Twitch, auch vor der Staffel
          {data.twitchFirst ? ` (ab ${long(data.twitchFirst)}; ältere VODs hat Twitch schon gelöscht)` : ""}
          {player ? "" : ", und die meisten Spieler gleichzeitig online"}.
        </Explain>
      </p>
      <FormatDays
        data={chartDays}
        label="CraftAttack-Uploads auf YouTube pro Tag neben Twitch-Stream-Zeit"
        barUnit={(v) => `${num(v)} Uploads`}
        lines={[
          { cls: "yt-chart__viewers", label: "Stunden live auf Twitch", values: span.map(twitchKnown), unit: (v) => `${dec(v, 0)} h` },
          ...(player ? [] : [{ cls: "yt-chart__online", label: "Spieler online, Tageshöchstwert", values: span.map((d) => insightDay.get(d)?.onlineMax ?? null), unit: (v: number) => num(v) }]),
        ]}
      />
    </Section>
  );
}

/** Aufrufe nach Upload-Tag */
export function AufrufeJeTag({ v }: { v: YoutubeView }) {
  const { viewDays } = v;
  return (
    <Section id="yt-aufrufe" title="Aufrufe nach Veröffentlichungstag" tone="paper">
      <p className="yt-lead">
        Heutige Aufrufe nach Erscheinungstag <Explain label="Hinweis">Ältere Videos hatten mehr Zeit, Aufrufe zu sammeln.</Explain>
      </p>
      <FormatDays data={viewDays} label="Aufrufe der CraftAttack-Uploads nach Veröffentlichungstag" barUnit={(v) => `${bigNum(v)} Aufrufe`} />
    </Section>
  );
}

/** Meistgesehene Uploads */
/** So viele Uploads je Seite im Reiter „Videos“ */
// 25 statt 100: eine Seite der vollen Liste war fast 6.000 px lang; Blättern gibt es oben und unten
export const PAGE_SIZE = 25;

export function TopVideos({ v, art, page = 1 }: { v: YoutubeView; art?: YtFormat | "alle"; page?: number }) {
  const { player, top: all, who, base } = v;
  // Reiter „Videos“: alle Uploads, nach Art filterbar; Überblick: die 50 meistgesehenen
  const full = art !== undefined;
  const top = full && art !== "alle" ? all.filter((x) => x.format === art) : all;
  const pages = Math.max(1, Math.ceil(top.length / PAGE_SIZE));
  const cur = Math.min(Math.max(1, page), pages);
  const sp = (k: string, p = 1) => {
    const q = new URLSearchParams();
    if (player) q.set("spieler", player);
    if (k !== "alle") q.set("art", k);
    if (p > 1) q.set("seite", String(p));
    const s = q.toString();
    return `${base}${s ? `?${s}` : ""}#yt-top`;
  };
  // Reiter „Videos“: je Seite PAGE_SIZE Uploads, ohne Kürzen; Überblick: die 50 meistgesehenen
  const shown = full ? top.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE) : player ? top : top.slice(0, 50);
  const pager = full && pages > 1 && (
    <div className="yt-filter">
      <SegLinks
        label="Seite"
        caption="Seite"
        value={String(cur)}
        href={(k) => sp(art ?? "alle", Number(k))}
        scroll={false}
        items={Array.from({ length: pages }, (_, i) => ({ key: String(i + 1), label: `${i * PAGE_SIZE + 1}–${Math.min(top.length, (i + 1) * PAGE_SIZE)}` }))}
      />
    </div>
  );
  return (
    <Section id="yt-top" title={full || player ? "Alle Uploads" : "Meistgesehen"} tone="paper">
      {full ? (
        <div className="yt-filter">
          <SegLinks label="Art" caption="Art" value={art} href={sp} scroll={false} items={[{ key: "alle", label: "Alle" }, ...FORMATS.map((f) => ({ key: f.key, label: f.plural }))]} />
        </div>
      ) : (
        !player && (
          <p className="yt-lead">
            Die 50 meistgesehenen CraftAttack-Uploads. <Link href="/youtube/videos">Alle Uploads, nach Art gefiltert →</Link>
          </p>
        )
      )}
      {pager}
      {full ? (
        <DataTable
          head={[
            { label: "#", num: true },
            "Titel",
            !player && "Creator",
            "Art",
            { label: "Erschienen", num: true },
            { label: "Länge", num: true },
            { label: "Aufrufe", num: true },
            { label: "Likes", num: true },
            { label: "Kommentare", num: true },
          ]}
        >
          {shown.map((v, i) => (
            <tr key={v.id}>
              <td className="yt-num">{(full ? (cur - 1) * PAGE_SIZE : 0) + i + 1}</td>
              <td className="yt-title">
                <Link href={videoHref(v.id)} prefetch={false}>
                  {v.title}
                </Link>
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
        </DataTable>
      ) : (
        <ShowMore height={620} label="Uploads">
        <DataTable
          head={[
            { label: "#", num: true },
            "Titel",
            !player && "Creator",
            "Art",
            { label: "Erschienen", num: true },
            { label: "Länge", num: true },
            { label: "Aufrufe", num: true },
            { label: "Likes", num: true },
            { label: "Kommentare", num: true },
          ]}
        >
          {shown.map((v, i) => (
            <tr key={v.id}>
              <td className="yt-num">{(full ? (cur - 1) * PAGE_SIZE : 0) + i + 1}</td>
              <td className="yt-title">
                <Link href={videoHref(v.id)} prefetch={false}>
                  {v.title}
                </Link>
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
        </DataTable>
        </ShowMore>
      )}
      {pager}
    </Section>
  );
}

/** Links auf die Twitch-VODs eines Uploads; mit `days` steht dort der Tag des Streams, auch wenn das VOD gelöscht ist */
function TwitchLinks({ twitch, days = false }: { twitch: YtVideo["twitch"]; days?: boolean }) {
  const shown = days ? twitch : twitch.filter((t) => !t.gone);
  if (!shown.length) return "gelöscht";
  return shown.map((t, i) => {
    const label = days ? dmTimeFmt.format(new Date(t.at)) : i > 0 ? i + 1 : "VOD";
    return (
      <span key={t.id}>
        {i > 0 && (days ? " + " : ", ")}
        {t.gone ? (
          label
        ) : (
          <a href={`https://www.twitch.tv/videos/${t.id}`} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        )}
      </span>
    );
  });
}

/** Geschnittene Videos und die Streams, aus denen sie stammen (über den Ton erkannt) */
export function VideoStreams({ v }: { v: YoutubeView }) {
  const { player, mine, who } = v;
  const rows = mine.filter((x) => x.format === "video" && x.twitch.length).sort((a, b) => b.at - a.at);
  if (!rows.length) return null;
  const several = rows.filter((x) => x.twitch.length > 1).length;
  return (
    <Section id="yt-quellen" title="Aus welchem Stream ist das Video?">
      <p className="yt-lead">
        <strong>{num(rows.length)}</strong> {rows.length === 1 ? "Video" : "Videos"} mit passendem Stream{" "}
        <Explain label="Wie zugeordnet wird">
          Viele Videos sind aus Streams geschnitten. Hier passt der Ton eindeutig zu einem Twitch-Stream
          {several > 0 && <>, {num(several)} davon {several === 1 ? "besteht" : "bestehen"} aus mehreren Streams</>}. Stark geschnittene Videos und reine Aufnahmen fehlen.
        </Explain>
      </p>
      <ShowMore height={620} label="Videos">
        <DataTable head={[{ label: "Erschienen", num: true }, !player && "Creator", "Video", { label: "Länge", num: true }, { label: "Aufrufe", num: true }, "Stream vom"]}>
          {rows.map((x) => (
            <tr key={x.id}>
              <td className="yt-num">{dmTimeFmt.format(new Date(x.at))}</td>
              {!player && <td>{who(x.player)}</td>}
              <td className="yt-title">
                <Link href={videoHref(x.id)} prefetch={false}>
                  {x.title}
                </Link>
              </td>
              <td className="yt-num">{len(x.dur)}</td>
              <td className="yt-num">{num(x.views)}</td>
              <td>
                <TwitchLinks twitch={x.twitch} days />
              </td>
            </tr>
          ))}
        </DataTable>
      </ShowMore>
    </Section>
  );
}

/** Hochgeladene Streams und die Twitch-VODs dazu */
export function StreamVods({ v }: { v: YoutubeView }) {
  const { player, mine, who } = v;
  const vods = mine.filter((x) => x.format === "vod");
  const rows = vods.filter((x) => x.twitch.length).sort((a, b) => b.twitch[0].at - a.twitch[0].at || a.at - b.at);
  if (!vods.length) return null;
  return (
    <Section id="yt-vods" title="Streams zum Nachschauen" tone="paper">
      <p className="yt-lead">
        <strong>{num(vods.length)}</strong> hochgeladene Streams, <strong>{num(rows.length)}</strong> einem Twitch-Stream zugeordnet{" "}
        <Explain label="Warum das wichtig ist">CraftAttack-Streams oder Teile davon auf YouTube. Twitch löscht VODs nach spätestens 60 Tagen, auf YouTube bleiben sie.</Explain>
      </p>
      {rows.length > 0 && (
        <ShowMore height={620} label="Streams">
          <DataTable head={[{ label: "Stream vom", num: true }, !player && "Creator", "YouTube", { label: "Länge", num: true }, { label: "Aufrufe", num: true }, "Twitch"]}>
            {rows.map((x) => (
              <tr key={x.id}>
                <td className="yt-num">{dmTimeFmt.format(new Date(x.twitch[0].at))}</td>
                {!player && <td>{who(x.player)}</td>}
                <td className="yt-title">
                  <Link href={videoHref(x.id)} prefetch={false}>
                    {x.title}
                  </Link>
                </td>
                <td className="yt-num">{len(x.dur)}</td>
                <td className="yt-num">{num(x.views)}</td>
                <td>
                  <TwitchLinks twitch={x.twitch} />
                </td>
              </tr>
            ))}
          </DataTable>
        </ShowMore>
      )}
    </Section>
  );
}

/** Alle Creator nach Aufrufen */
export function CreatorTabelle({ v }: { v: YoutubeView }) {
  const { player, per, who, maxCreatorViews } = v;
  return (
    !player && (
      <Section id="yt-creator" title="Creator" tone="paper">
        <p className="yt-lead">
          Nach Aufrufen{" "}
          <Explain label="Spalten">„Anteil CA“ = wie viele ihrer Uploads seit Staffelstart CraftAttack waren. Name anklicken für die Einzelansicht.</Explain>
        </p>
        <ShowMore height={720} label="Creator">
          <DataTable
            head={[
              { label: "#", num: true },
              "Creator",
              { label: "Uploads", num: true },
              { label: "V / A / S / L", num: true, hint: "Videos / Stream-VODs (Aufzeichnungen) / Shorts / Livestreams" },
              { label: "Aufrufe", num: true },
              "",
              { label: "Einnahmen", num: true, hint: "Werbeeinnahmen, geschätzt aus Aufrufen, Länge und Jahreszeit" },
              { label: "Ø je Upload", num: true },
              { label: "Likes ‰", num: true, hint: "Likes je 1.000 Aufrufe" },
              { label: "Komm. ‰", num: true, hint: "Kommentare je 1.000 Aufrufe" },
              { label: "Anteil CA", num: true },
              { label: "Abos", num: true },
            ]}
          >
            {per.map((r, i) => (
              <tr key={r.p}>
                <td className="yt-num">{i + 1}</td>
                <td>{who(r.p)}</td>
                <td className="yt-num">{num(r.n)}</td>
                <td className="yt-num">
                  <small>
                    {r.video} / {r.vod} / {r.short} / {r.live}
                  </small>
                </td>
                <td className="yt-num">
                  <strong>{bigNum(r.views)}</strong>
                </td>
                <td className="yt-barcell">
                  <Bar v={r.views} max={maxCreatorViews} />
                </td>
                <td className="yt-num" title={eurRange(r.earn)}>{r.earn.mid ? `≈ ${eurRough(r.earn.mid)}` : "–"}</td>
                <td className="yt-num">{bigNum(r.avg)}</td>
                <td className="yt-num">{dec(r.likeRate)}</td>
                <td className="yt-num">{dec(r.views ? (r.comments / r.views) * 1000 : 0)}</td>
                <td className="yt-num">{r.share !== null ? `${Math.round(r.share * 100)} %` : "–"}</td>
                <td className="yt-num">{r.subs ? bigNum(r.subs) : "–"}</td>
              </tr>
            ))}
          </DataTable>
        </ShowMore>
      </Section>
    )
  );
}

/** Geschätzte Werbeeinnahmen je Format mit Spanne und Rechenweg */
export function Einnahmen({ v }: { v: YoutubeView }) {
  const { player, name, earn, formats } = v;
  return (
    <Section id="yt-einnahmen" title="Geschätzte Einnahmen" tone="paper">
      <p className="yt-lead">
        <strong>{eurRange(earn)}</strong>, am ehesten etwa <strong>{eurRough(earn.mid)}</strong>{" "}
        <Explain label="Wie geschätzt wird">
          Werbeeinnahmen der CraftAttack-Uploads{player ? ` von ${name(player)}` : ""}: Anteil der Creator nach Abzug von YouTube, vor Steuern. Grundlage sind die echten
          Zahlen, die Trymacs in{" "}
          <a href={watch("x7rSVUSdzCo")} target="_blank" rel="noopener noreferrer">
            „Ich LEAKE alle YT EINNAHMEN“
          </a>{" "}
          für drei seiner Kanäle zeigt: rund 20 bis 23 € je 1.000 Stunden Wiedergabezeit. Wie lange zugeschaut wird, ist aus der Länge der Uploads geschätzt, dazu kommt
          ein Aufschlag für die höheren Werbepreise vor Weihnachten. Andere Creator können deutlich abweichen. Shorts sind mit allgemeinen Richtwerten gerechnet. Kanäle
          unter {num(YT_MIN_SUBS)} Abos zählen nicht, sie bekommen keine Werbeeinnahmen. Nicht enthalten: Sponsoren, Kanalmitglieder, Super Chats und Merchandise.
        </Explain>
      </p>
      <DataTable
        head={[
          "Art",
          { label: "Aufrufe", num: true },
          { label: "Je 1.000 Aufrufe", num: true, hint: "Mittlerer Wert geteilt durch die Aufrufe" },
          { label: "Spanne", num: true },
          { label: "Mittlerer Wert", num: true },
        ]}
      >
        {formats.map((f) => (
          <tr key={f.key}>
            <td>
              <i className={`yt-key yt-key--${f.key}`} /> {f.plural}
            </td>
            <td className="yt-num">{bigNum(f.views)}</td>
            <td className="yt-num">{f.earn.mid ? `${((f.earn.mid / f.views) * 1000).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : "–"}</td>
            <td className="yt-num">{f.earn.high ? eurRange(f.earn) : "–"}</td>
            <td className="yt-num">
              <strong>{f.earn.mid ? `≈ ${eurRough(f.earn.mid)}` : "–"}</strong>
            </td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}

/** Videos, Stream-VODs, Shorts und Livestreams im Vergleich */
export function Formate({ v }: { v: YoutubeView }) {
  const { formats, maxFmtViews, mine } = v;
  return (
    <Section labelledBy="yt-formate" tone="paper" wrap="yt-two">
      <div>
        <h2 className="t-2" id="yt-formate">
          Formate
        </h2>
        <DataTable
          head={[
            "Art",
            { label: "Anzahl", num: true },
            { label: "Aufrufe", num: true },
            "",
            { label: "Median", num: true, hint: "Typische Aufrufe je Upload" },
          ]}
        >
        {formats.map((f) => (
          <tr key={f.key}>
            <td>
              <i className={`yt-key yt-key--${f.key}`} /> {f.plural}
            </td>
            <td className="yt-num">{num(f.n)}</td>
            <td className="yt-num">{bigNum(f.views)}</td>
            <td className="yt-barcell">
              <Bar v={f.views} max={maxFmtViews} cls={`yt-bar--${f.key}`} />
            </td>
            <td className="yt-num">{f.n ? bigNum(f.med) : "–"}</td>
          </tr>
        ))}
      </DataTable>
      </div>
      <div>
        <h2 className="t-2">Wann hochgeladen wird</h2>
        <WeekHeatmap
          points={mine.map((v) => [v.at, 1])}
          label="Uploads nach Wochentag und Uhrzeit"
          unit={(v) => `${num(v)} Uploads`}
          min={1}
          note={(when, value) => `Am häufigsten: ${when} (${value}). Uhrzeit in deutscher Zeit, Veröffentlichung laut YouTube.`}
        />
      </div>
    </Section>
  );
}

/** Wer wen im Titel nennt */
export function Namen({ v }: { v: YoutubeView }) {
  const { player, name, named, who, maxNamed, namedBy, maxNamedBy } = v;
  return (
    <Section labelledBy="yt-namen" tone="paper" wrap="yt-two">
      <div>
        <h2 className="t-2" id="yt-namen">
          {player ? `Wen ${name(player)} im Titel nennt` : "Wer in Titeln genannt wird"}
        </h2>
        <p className="yt-lead" title="Name oder Twitch-Name eines anderen Teilnehmers im Titel eines CraftAttack-Uploads, auch als @Erwähnung">Andere Teilnehmer im Titel</p>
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
    </Section>
  );
}

/** CraftAttack gegen andere Videos desselben Kanals */
export function Bonus({ v }: { v: YoutubeView }) {
  const { medianBonus, bonusUp, data, bonus, who, bonusSkipped, uuidOf } = v;
  return (
    <Section id="yt-bonus" title="Hat sich CraftAttack auf YouTube gelohnt?" tone="paper">
      <p className="yt-lead">
        {medianBonus !== null && (
          <>
            Auf <strong>{num(bonusUp)}</strong> von {num(data.insights.bonus.length)} Kanälen lief CraftAttack besser, im Mittel <strong>{factor(medianBonus)}</strong>{" "}
          </>
        )}
        <Explain label="Wie verglichen wird">
          Verglichen wird je Kanal: CraftAttack-14-Videos gegen die Videos ohne CraftAttack auf demselben Kanal, seit Staffelbeginn. Ein Zweitkanal hat andere
          Zuschauerzahlen als der Hauptkanal, darum stehen Creator mit mehreren Kanälen mehrfach da. Nur normale Videos (keine Stream-VODs, Shorts und Livestreams),
          mindestens drei Tage alt (frische Videos sammeln noch Aufrufe), mindestens fünf je Seite. Videos zu alten Staffeln wie Rundtouren durch CraftAttack 13 zählen
          nicht. „Typisch“ ist der Median: Ein einzelnes Video mit sehr vielen Aufrufen verschiebt ihn kaum, anders als den Durchschnitt. „Darüber“ zeigt, wie viele
          CraftAttack-Videos mehr Aufrufe hatten als das typische andere Video.
        </Explain>
      </p>
      {bonus.length ? (
        <DataTable
          head={[
            "Creator",
            "Kanal",
            { label: "CraftAttack", num: true },
            { label: "Andere", num: true },
            { label: "Darüber", num: true, hint: "CraftAttack-Videos mit mehr Aufrufen als das typische andere Video" },
            { label: "Faktor", num: true },
            "",
          ]}
        >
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
        </DataTable>
      ) : (
        <p className="muted">Zu wenige Videos für einen Vergleich (mindestens fünf CraftAttack- und fünf andere Videos auf einem Kanal seit Staffelbeginn).</p>
      )}
      {bonusSkipped.length > 0 && (
        <p className="yt-lead muted">
          Nicht vergleichbar{" "}
          <Explain label="Warum">
            Auf dem Kanal liegen zu wenige Videos der einen oder anderen Art (Zahlen: CraftAttack / andere). Kanäle mit fast nur CraftAttack (VOD- und Uncut-Kanäle)
            lassen sich so nicht bewerten.
          </Explain>{" "}
          <span className="head-row">
            {bonusSkipped.map((r) => (
              <span key={r.channelTitle + r.player} title={`${r.channelTitle}: ${r.ca} CraftAttack / ${r.other} andere Videos`}>
                <Head id={r.player} uuid={uuidOf(r.player)} name={`${r.channelTitle}: ${r.ca} CraftAttack / ${r.other} andere`} size={24} />
              </span>
            ))}
          </span>
        </p>
      )}
    </Section>
  );
}

/** Live-Zeit auf Twitch und YouTube */
export function LiveVergleich({ v }: { v: YoutubeView }) {
  const { liveRows, who, maxLive } = v;
  return (
    <Section id="yt-live" title="Live-Zeit auf beiden Plattformen" tone="paper">
      <p className="yt-lead">
        YouTube-Livestreams neben der Twitch-Zeit{" "}
        <Explain label="Was zählt">
          Alle Livestreams seit Staffelbeginn, die auf YouTube als Video geblieben sind (nicht nur CraftAttack), neben der Twitch-Zeit laut Tracker. „Nur YouTube“ = kein
          gleichzeitiger Twitch-Stream.
        </Explain>
      </p>
      {liveRows.length ? (
        <DataTable
          head={[
            "Spieler",
            { label: "Twitch", num: true },
            { label: "YouTube", num: true },
            { label: "nur YouTube", num: true },
            { label: "Gesamt", num: true },
            "",
          ]}
        >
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
        </DataTable>
      ) : (
        <p className="muted">Keine YouTube-Livestreams seit Staffelbeginn.</p>
      )}
      <p className="yt-lead">
        <i className="yt-key yt-key--tw" /> Twitch <i className="yt-key yt-key--livestream" /> nur YouTube
      </p>
    </Section>
  );
}
