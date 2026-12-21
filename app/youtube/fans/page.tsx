import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DataTable } from "@/components/DataTable";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { Bar } from "@/components/HubCharts";
import { Section } from "@/components/Section";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { dayRange } from "@/lib/core/dayRange";
import { dmTimeFmt, isoDayFmt, utcDayFmt } from "@/lib/ui/dateFormats";
import { bigNum, bigParts, dec, num } from "@/lib/ui/format";
import { getFanStats, type FanUpload } from "@/lib/youtube/youtubeFanStats";
import { median } from "@/lib/youtube/youtubeFormat";
import { FormatDays, Kopf, loadYoutube, type ChartDay, type YoutubeView } from "../teile";

export const metadata: Metadata = {
  title: "CraftAttack-Fans auf YouTube",
  description: "Was Fan-Kanäle aus CraftAttack 14 machen: Fan-Uploads je Teilnehmer und Tag, die meistkopierten Stream-Momente und wie schnell sie auf YouTube landen.",
};

const CHART_FROM = "2026-10-01";
const long = (d: string) => utcDayFmt.format(new Date(`${d}T12:00:00Z`));
const dayOf = (ms: number) => isoDayFmt.format(new Date(ms));
const LAG = [
  { max: 6, label: "unter 6 Std" },
  { max: 24, label: "6–24 Std" },
  { max: 72, label: "1–3 Tage" },
  { max: Infinity, label: "länger" },
];
const hours = (h: number) => (h < 48 ? `${dec(h, h < 10 ? 1 : 0)} Std` : `${dec(h / 24, 1)} Tage`);

async function Fans({ searchParams }: PageProps<"/youtube/fans">) {
  // erst loadYoutube (ruft connection()), sonst liest der Cache Date.now() beim Vorab-Rendern
  const v = await loadYoutube(searchParams, "/youtube/fans");
  const f = await getFanStats();
  const { player, name } = v;
  const mine = player ? f.uploads.filter((u) => u.players.includes(player)) : f.uploads;
  return (
    <>
      <Kopf
        v={v}
        title="Fans"
        lead={
          <>
            Was Fan-Kanäle aus CraftAttack 14 machen, nur als Summen.{" "}
            <Explain label="Was gezählt wird">
              Zusammenschnitte, Clips als Shorts, Reaktionen. Gezählt werden Uploads mit „Craft Attack“ im Titel von Kanälen, die keinem Teilnehmer gehören, gefunden über
              die YouTube-Suche und die Upload-Listen bekannter Fan-Kanäle; das ist nur ein Teil von allem. Einzelne Fan-Kanäle nennt diese Seite nicht, nur Summen.
            </Explain>
          </>
        }
      />
      <Zahlen v={v} mine={mine} channels={f.channels} />
      <JeTeilnehmer v={v} uploads={f.uploads} />
      <JeTag v={v} mine={mine} />
      <Momente v={v} uploads={mine} moments={f.moments} made={f.pairsMade} />
      {mine.length === 0 && player && (
        <Section tone="paper">
          <p className="yt-lead">Keine Fan-Uploads, die {name(player)} im Titel nennen oder aus seinen Streams stammen.</p>
        </Section>
      )}
    </>
  );
}

function Zahlen({ v, mine, channels }: { v: YoutubeView; mine: FanUpload[]; channels: number }) {
  const { player, views } = v;
  const fanViews = mine.reduce((s, u) => s + u.views, 0);
  const shorts = mine.filter((u) => u.format === "short").length;
  const detail = player ? "#yt-fans-tage" : "#yt-fans-spieler";
  return (
    <Section tone="ink" tight>
      <dl className="grid st-figs">
        <Fig href={detail} tone="youtube" label="Fan-Uploads">{num(mine.length)}</Fig>
        <Fig href={detail} tone="white" label="Aufrufe" hint="Summe der aktuellen Aufrufe aller gefundenen Fan-Uploads" unit={bigParts(fanViews)[1]}>
          {bigParts(fanViews)[0]}
        </Fig>
        <Fig href={detail} tone="white" label="davon Shorts" unit="%">{num(mine.length ? Math.round((shorts / mine.length) * 100) : 0)}</Fig>
        {!player && <Fig tone="white" label="Fan-Kanäle">{num(channels)}</Fig>}
        <Fig href={player ? `/youtube?spieler=${encodeURIComponent(player)}` : "/youtube"} tone="white" label={player ? "Eigene Aufrufe" : "Aufrufe der Teilnehmer"} hint="Aufrufe der eigenen CraftAttack-Uploads zum Vergleich" unit={bigParts(views)[1]}>
          {bigParts(views)[0]}
        </Fig>
      </dl>
    </Section>
  );
}

/** Fan-Uploads, die einen Teilnehmer nennen oder aus seinem Stream stammen, neben seinen eigenen Aufrufen */
function JeTeilnehmer({ v, uploads }: { v: YoutubeView; uploads: FanUpload[] }) {
  const { player, per, who, data } = v;
  if (player) return null;
  const own = new Map(per.map((r) => [r.p, r.views]));
  const by = new Map<string, { n: number; views: number; shorts: number }>();
  for (const u of uploads)
    for (const p of u.players) {
      const x = by.get(p) ?? { n: 0, views: 0, shorts: 0 };
      x.n++;
      x.views += u.views;
      if (u.format === "short") x.shorts++;
      by.set(p, x);
    }
  const known = new Set([...per.map((r) => r.p), ...data.channels.map((c) => c.player)]);
  const rows = [...by].filter(([p]) => known.has(p) || v.name(p) !== p).sort((a, b) => b[1].views - a[1].views);
  const max = Math.max(1, ...rows.map(([, x]) => x.views));
  return (
    <Section id="yt-fans-spieler" title="Wer bei Fans vorkommt" tone="paper">
      <p className="yt-lead">
        Fan-Uploads je Teilnehmer, daneben die eigenen{" "}
        <Explain label="Wann ein Upload zählt">
          Fan-Uploads, die einen Teilnehmer im Titel nennen oder aus seinem Stream geschnitten sind (Ton passt zu einem seiner Clips). Ein Upload kann mehrere Teilnehmer
          betreffen. Daneben die Aufrufe ihrer eigenen CraftAttack-Uploads.
        </Explain>
      </p>
      <ShowMore height={720} label="Spieler">
        <DataTable
          head={[
            { label: "#", num: true },
            "Teilnehmer",
            { label: "Fan-Uploads", num: true },
            { label: "davon Shorts", num: true },
            { label: "Fan-Aufrufe", num: true },
            "",
            { label: "Eigene Aufrufe", num: true, hint: "Eigene CraftAttack-Uploads auf YouTube" },
            { label: "Fans ÷ eigene", num: true, hint: "Fan-Aufrufe geteilt durch eigene Aufrufe" },
          ]}
        >
          {rows.map(([p, x], i) => {
            const o = own.get(p) ?? 0;
            return (
              <tr key={p}>
                <td className="yt-num">{i + 1}</td>
                <td>{who(p)}</td>
                <td className="yt-num">{num(x.n)}</td>
                <td className="yt-num">{num(x.shorts)}</td>
                <td className="yt-num">
                  <strong>{bigNum(x.views)}</strong>
                </td>
                <td className="yt-barcell">
                  <Bar v={x.views} max={max} />
                </td>
                <td className="yt-num">{o ? bigNum(o) : "–"}</td>
                <td className="yt-num">{o ? `×${dec(x.views / o, x.views / o >= 10 ? 0 : 1)}` : "nur Fans"}</td>
              </tr>
            );
          })}
        </DataTable>
      </ShowMore>
    </Section>
  );
}

function JeTag({ v, mine }: { v: YoutubeView; mine: FanUpload[] }) {
  const { player, name, mine: own, data } = v;
  if (!mine.length) return null;
  const span = dayRange(CHART_FROM, dayOf(data.made));
  const by = new Map(span.map((d) => [d, { video: 0, short: 0, livestream: 0, vod: 0, views: 0 }]));
  for (const u of mine) {
    const x = by.get(dayOf(u.at));
    if (!x) continue;
    x[u.format]++;
    x.views += u.views;
  }
  const ownBy = new Map<string, number>();
  for (const u of own) ownBy.set(dayOf(u.at), (ownBy.get(dayOf(u.at)) ?? 0) + 1);
  const days: ChartDay[] = span.map((d) => {
    const x = by.get(d)!;
    return { day: d, video: x.video, vod: x.vod, short: x.short, livestream: x.livestream, tip: `${long(d)}: ${num(x.video + x.short + x.livestream + x.vod)} Fan-Uploads (${num(x.short)} Shorts) · ${num(x.views)} Aufrufe · eigene Uploads: ${num(ownBy.get(d) ?? 0)}` };
  });
  return (
    <Section id="yt-fans-tage" title="Fan-Uploads je Tag" tone="paper">
      <p className="yt-lead">Wann Fans hochladen{player ? `, was ${name(player)} betrifft` : ""}, daneben die eigenen CraftAttack-Uploads der Teilnehmer.</p>
      <FormatDays data={days} label="Fan-Uploads je Tag" barUnit={(n) => `${num(n)} Fan-Uploads`} lines={[{ cls: "yt-chart__viewers", label: "Eigene Uploads der Teilnehmer", values: span.map((d) => ownBy.get(d) ?? 0), unit: (n) => num(n) }]} />
    </Section>
  );
}

/** Stream-Momente, die als Fan-Short wieder auftauchen */
function Momente({ v, uploads, moments, made }: { v: YoutubeView; uploads: FanUpload[]; moments: { player: string; at: number; clip: { url: string; title: string } }[]; made: string | null }) {
  const { player, who } = v;
  const withMoment = uploads.filter((u) => u.moment !== null);
  if (withMoment.length < 5) return null;
  const by = new Map<number, { n: number; views: number; first: number }>();
  for (const u of withMoment) {
    const x = by.get(u.moment!) ?? { n: 0, views: 0, first: Infinity };
    x.n++;
    x.views += u.views;
    x.first = Math.min(x.first, u.at);
    by.set(u.moment!, x);
  }
  const top = [...by].sort((a, b) => b[1].n - a[1].n || b[1].views - a[1].views).slice(0, 25);
  const lags = withMoment.map((u) => u.lagH).filter((h): h is number => h !== null);
  const buckets = LAG.map((b, i) => ({ ...b, n: lags.filter((h) => h < b.max && (i === 0 || h >= LAG[i - 1].max)).length }));
  const maxB = Math.max(1, ...buckets.map((b) => b.n));
  const shorts = uploads.filter((u) => u.format === "short").length;
  return (
    <Section id="yt-fans-momente" title="Meistkopierte Stream-Momente" tone="paper">
      <p className="yt-lead">
        <strong>{num(withMoment.length)}</strong> von {num(shorts)} Fan-Shorts einem Clip zugeordnet
        {lags.length > 0 && (
          <>
            , Ø <strong>{hours(median(lags))}</strong> nach dem Clip
          </>
        )}{" "}
        <Explain label="Wie zugeordnet wird">
          Eindeutig einem Twitch-Clip zugeordnet, meist über den Ton{made ? ` (Stand ${long(made.slice(0, 10))})` : ""}. Clips derselben Stelle im Stream zählen als ein
          Moment. Die Zeit bis zum Fan-Short ist der Median.
        </Explain>
      </p>
      <div className="yt-two">
        <ShowMore height={720} label="Momente">
          <DataTable head={[{ label: "#", num: true }, !player && "Streamer", { label: "Wann", num: true }, "Clip", { label: "Fan-Shorts", num: true }, { label: "Aufrufe", num: true }]}>
            {top.map(([m, x], i) => (
              <tr key={m}>
                <td className="yt-num">{i + 1}</td>
                {!player && <td>{who(moments[m].player)}</td>}
                <td className="yt-num">{dmTimeFmt.format(new Date(moments[m].at))}</td>
                <td className="yt-title">
                  <a href={moments[m].clip.url} target="_blank" rel="noopener noreferrer">
                    {moments[m].clip.title || "Clip"}
                  </a>
                </td>
                <td className="yt-num">
                  <strong>{num(x.n)}</strong>
                </td>
                <td className="yt-num">{bigNum(x.views)}</td>
              </tr>
            ))}
          </DataTable>
        </ShowMore>
        <div>
          <h3 className="t-3">Vom Clip zum Fan-Short</h3>
          <DataTable head={["Abstand", { label: "Shorts", num: true }, ""]}>
            {buckets.map((b) => (
              <tr key={b.label}>
                <td>{b.label}</td>
                <td className="yt-num">{num(b.n)}</td>
                <td className="yt-barcell">
                  <Bar v={b.n} max={maxB} cls="yt-bar--short" />
                </td>
              </tr>
            ))}
          </DataTable>
          <p className="muted" style={{ fontSize: ".875rem", marginTop: 8 }}>
            Mehr zu den Clips selbst: <Link href={player ? `/twitch/clips?spieler=${encodeURIComponent(player)}` : "/twitch/clips"}>Twitch-Clips</Link>
          </p>
        </div>
      </div>
    </Section>
  );
}

export default function Page(props: PageProps<"/youtube/fans">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="YouTube" title="Fans" />}>
      <Fans {...props} />
    </Suspense>
  );
}
