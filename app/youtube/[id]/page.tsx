import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ClipGrid } from "@/components/ClipGrid";
import { DataTable } from "@/components/DataTable";
import { Fig } from "@/components/Fig";
import { Head } from "@/components/Head";
import { DayChart } from "@/components/HubCharts";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { EVENT_META, eventDetailHref } from "@/lib/events/events";
import { dmTimeFmt, isoDayFmt, utcDayFmt } from "@/lib/ui/dateFormats";
import { bigNum, dec, num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import { vodLink } from "@/lib/twitch/twitch";
import { mentionPatterns } from "@/lib/youtube/titleMentions";
import { uploadEarnings } from "@/lib/youtube/youtubeEarnings";
import { clock, eurRange, eurRough, FORMATS, len, median, originOf, topicOf, videoHref, watch } from "@/lib/youtube/youtubeFormat";
import { getYoutubePage, type YtVideo } from "@/lib/youtube/youtubePage";
import { getVideoDetail, type VideoDetail, type VideoStream } from "@/lib/youtube/youtubeVideo";
import "../youtube.css";
import { Explain } from "@/components/Explain";

const findVideo = async (props: PageProps<"/youtube/[id]">) => {
  await connection();
  const { id } = await props.params;
  const data = await getYoutubePage();
  return { data, v: data.videos.find((x) => x.id === id) };
};

export async function generateMetadata(props: PageProps<"/youtube/[id]">): Promise<Metadata> {
  const { v } = await findVideo(props);
  if (!v) return { title: "Video", robots: { index: false } };
  return { title: v.title, description: `Aufrufe, Vergleich und passende Twitch-Streams zum Craft-Attack-14-Upload „${v.title}“.` };
}

export default function Page(props: PageProps<"/youtube/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="YouTube" title="Video" />}>
      <Video {...props} />
    </Suspense>
  );
}

const HOW: Record<string, string> = {
  live: "Der YouTube-Livestream lief gleichzeitig.",
  laenge: "Die Aufzeichnung ist genau so lang wie dieser Stream.",
  teile: "Alle Teile zusammen sind genau so lang wie dieser Stream.",
  link: "Der Stream ist in der Beschreibung verlinkt.",
  datum: "Titel oder Beschreibung nennen das Datum des Streams.",
  ton: "Am Ton erkannt.",
};
const days = (n: number) => (n <= 0 ? "am selben Tag" : n === 1 ? "am nächsten Tag" : `${n} Tage danach`);
const dayNo = (ms: number) => Date.parse(isoDayFmt.format(new Date(ms))) / 86_400_000;

async function Video(props: PageProps<"/youtube/[id]">) {
  const [{ data, v }, { state, now }] = await Promise.all([findVideo(props), loadTracker()]);
  if (!v) notFound();
  const d = await getVideoDetail(v.id);
  const creator = state.players[v.player];
  const name = creator?.name ?? v.player;
  const channel = data.channels.find((c) => c.id === v.channel);
  const format = FORMATS.find((f) => f.key === v.format)!;
  const mine = data.videos.filter((x) => x.player === v.player).sort((a, b) => a.at - b.at);
  const i = mine.indexOf(v);
  const named = [...mentionPatterns(Object.values(state.players))].flatMap(([id, re]) => (id !== v.player && re.test(v.title) ? [state.players[id]] : []));
  const topic = topicOf(v.title);
  const facts = [format.label, originOf(v), topic].filter((x) => x !== null);
  const earn = uploadEarnings(v, channel?.subs, now);
  const age = Math.max(1, (now - v.at) / 86_400_000);
  return (
    <>
      <PageHead
        eyebrow={
          <>
            <Link href="/youtube">YouTube</Link> · <Link href={`/youtube?spieler=${encodeURIComponent(v.player)}`}>{name}</Link>
          </>
        }
        title={<span className="ytv-title">{v.title}</span>}
      >
        <div className="ytv-head">
          <a className="ytv-thumb" href={watch(v.id)} target="_blank" rel="noopener noreferrer">
            <img src={`/api/yt-thumb/${v.id}`} alt={`Vorschaubild: ${v.title}`} width={320} height={180} />
          </a>
          <div className="ytv-info">
            <p>
              <Link className="yt-who" href={playerHref(v.player)}>
                <Head id={v.player} uuid={creator?.uuid ?? ""} name={name} size={28} src={32} decorative /> <span>{name}</span>
              </Link>
              {channel && (
                <>
                  {" "}
                  auf{" "}
                  <a href={`https://www.youtube.com/channel/${encodeURIComponent(channel.id)}`} target="_blank" rel="noopener noreferrer">
                    {channel.title}
                  </a>
                  {channel.subs !== null && ` (${bigNum(channel.subs)} Abos)`}
                </>
              )}
            </p>
            <p>
              {dmTimeFmt.format(new Date(v.at))} Uhr · {len(v.format === "livestream" && v.liveS ? v.liveS : v.dur)}
            </p>
            <ul className="ytv-tags">
              {facts.map((f) => (
                <li key={f} className="tag">
                  {f}
                </li>
              ))}
            </ul>
            {named.length > 0 && (
              <p>
                Im Titel:{" "}
                {named.map((p, k) => (
                  <span key={p.id}>
                    {k > 0 && ", "}
                    <Link href={playerHref(p.id)}>{p.name}</Link>
                  </span>
                ))}
              </p>
            )}
            <a className="tag" data-tone="youtube" href={watch(v.id)} target="_blank" rel="noopener noreferrer">
              ▶ Auf YouTube ansehen
            </a>
          </div>
        </div>
      </PageHead>

      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig href={`/youtube/videos?spieler=${encodeURIComponent(v.player)}`} tone="youtube" label="Aufrufe">{num(v.views)}</Fig>
          <Fig href={d.days.length >= 2 ? "#ytv-verlauf" : undefined} tone="white" label="Aufrufe je Tag" hint="Aufrufe geteilt durch die Tage seit der Veröffentlichung">{num(Math.round(v.views / age))}</Fig>
          <Fig href={`/youtube/reaktionen?spieler=${encodeURIComponent(v.player)}`} tone="white" label="Likes">{v.likes === null ? "–" : num(v.likes)}</Fig>
          <Fig href={`/youtube/reaktionen?spieler=${encodeURIComponent(v.player)}#yt-interaktion`} tone="white" label="Likes je 1.000 Aufrufe">{v.likes === null || !v.views ? "–" : dec((v.likes / v.views) * 1000)}</Fig>
          <Fig href={`/youtube/reaktionen?spieler=${encodeURIComponent(v.player)}`} tone="white" label="Kommentare">{v.comments === null ? "–" : num(v.comments)}</Fig>
          <Fig href={`/youtube/creator?spieler=${encodeURIComponent(v.player)}#yt-einnahmen`} tone="white" label="Einnahmen (geschätzt)" hint={`Werbeeinnahmen, geschätzt: ${eurRange(earn)}`}>{eurRough(earn.mid)}</Fig>
        </dl>
      </Section>

      <Vergleich v={v} all={data.videos} plural={format.plural} name={name} channel={channel?.title ?? "Kanal"} />
      <Verlauf days={d.days} />
      <Streams v={v} d={d} />
      <Momente v={v} d={d} name={name} />
      {d.clips.length > 0 && (
        <Section id="ytv-clips" title={d.streams.length > 1 ? "Beliebteste Clips aus diesen Streams" : "Beliebteste Clips aus diesem Stream"}>
          <ClipGrid clips={d.clips} showPlayer={false} />
        </Section>
      )}
      <Section tone="ink" tight>
        <nav className="ytv-nav" aria-label={`Weitere Uploads von ${name}`}>
          {mine[i - 1] && (
            <Link href={videoHref(mine[i - 1].id)} prefetch={false}>
              ← {mine[i - 1].title}
            </Link>
          )}
          {mine[i + 1] && (
            <Link href={videoHref(mine[i + 1].id)} prefetch={false}>
              {mine[i + 1].title} →
            </Link>
          )}
        </nav>
      </Section>
    </>
  );
}

/** Platz nach Aufrufen und Vergleich mit dem Median, jeweils unter Uploads derselben Art */
function Vergleich({ v, all, plural, name, channel }: { v: YtVideo; all: YtVideo[]; plural: string; name: string; channel: string }) {
  const same = all.filter((x) => x.format === v.format);
  const rows = [
    { label: `Alle ${plural}`, list: same },
    { label: `${plural} von ${name}`, list: same.filter((x) => x.player === v.player) },
    { label: `${plural} auf ${channel}`, list: same.filter((x) => x.channel === v.channel) },
  ].filter((r, i, a) => r.list.length > 1 && (i < 2 || r.list.length !== a[1].list.length));
  if (!rows.length) return null;
  return (
    <Section id="ytv-vergleich" title="Im Vergleich" tone="paper">
      <DataTable head={["Craft Attack 14", { label: "Platz nach Aufrufen", num: true }, { label: "Aufrufe im Median", num: true }, { label: "Dieser Upload", num: true }]}>
        {rows.map((r) => {
          const m = median(r.list.map((x) => x.views));
          return (
            <tr key={r.label}>
              <td>{r.label}</td>
              <td className="yt-num">
                {num(r.list.filter((x) => x.views > v.views).length + 1)} von {num(r.list.length)}
              </td>
              <td className="yt-num">{num(Math.round(m))}</td>
              <td className="yt-num">{m > 0 ? `×${dec(v.views / m)}` : "–"}</td>
            </tr>
          );
        })}
      </DataTable>
    </Section>
  );
}

/** Aufrufe je Tag aus den gespeicherten Tagesständen */
function Verlauf({ days: list }: { days: VideoDetail["days"] }) {
  if (list.length < 2) return null;
  const long = (d: string) => utcDayFmt.format(new Date(`${d}T12:00:00Z`));
  // Der Stand entsteht kurz nach Mitternacht: der Zuwachs gehört zum Tag davor
  const bars = list.slice(1).map((x, i) => {
    const plus = Math.max(0, x.views - list[i].views);
    return { day: list[i].day, segs: [[plus, "yt-chart__video"]] as [number, string][], tip: `${long(list[i].day)}: ${num(plus)} Aufrufe` };
  });
  return (
    <Section id="ytv-verlauf" title="Aufrufe je Tag">
      <p className="yt-lead">
        Tagesstände gibt es seit {long(list[0].day)} Am letzten vollen Tag kamen {num(bars.at(-1)!.segs[0][0])} Aufrufe dazu.
      </p>
      {bars.length >= 5 && (
        <DayChart days={bars} lines={[]} label="Neue Aufrufe je Tag" barUnit={(n) => num(Math.round(n))}>
          <span>
            <i className="yt-chart__video" /> neue Aufrufe
          </span>
        </DayChart>
      )}
    </Section>
  );
}

/** Wo im Stream das Video gerade ist: jede erkannte Stelle ein Punkt, Sprünge nach oben sind Schnitte */
function CutPlan({ s, dur }: { s: VideoStream; dur: number }) {
  const W = 1000, H = 260, l = 64, r = 12, t = 12, b = 30;
  const X = (x: number) => l + (x / dur) * (W - l - r);
  const Y = (y: number) => t + (1 - y / s.dur) * (H - t - b);
  return (
    <figure className="yt-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Stellen im Video und im Stream">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line className="yt-chart__grid" x1={l} x2={W - r} y1={Y(s.dur * f)} y2={Y(s.dur * f)} />
            <text className="yt-chart__axis" x={l - 6} y={Y(s.dur * f) + 4} textAnchor="end">
              {clock(s.dur * f)}
            </text>
            <text className="yt-chart__axis" x={X(dur * f)} y={H - 8} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}>
              {clock(dur * f)}
            </text>
          </g>
        ))}
        {s.hits.map(([a, y]) => {
          const dot = (
            <circle className="yt-chart__video" cx={X(a)} cy={Y(y)} r={6}>
              <title>{`Video ${clock(a)} = Stream ${clock(y)}`}</title>
            </circle>
          );
          return s.gone ? (
            <g key={a}>{dot}</g>
          ) : (
            <a key={a} href={vodLink(s.id, y)} target="_blank" rel="noopener noreferrer">
              {dot}
            </a>
          );
        })}
      </svg>
      <figcaption className="muted" title={`Steile Abschnitte sind stark geschnitten.${s.gone ? "" : " Ein Klick auf einen Punkt öffnet die Stelle auf Twitch."}`}>
        → Video · ↑ Stream
      </figcaption>
    </figure>
  );
}

function Streams({ v, d }: { v: YtVideo; d: VideoDetail }) {
  if (!d.streams.length)
    return v.format === "short" || v.format === "livestream" ? null : (
      <Section id="ytv-streams" title="Twitch-Stream" tone="paper">
        <p className="yt-lead">Zu diesem Upload ist kein Twitch-Stream bekannt. Er kann extra aufgenommen, stark geschnitten oder noch nicht geprüft sein.</p>
        {d.maybe.length > 0 && (
          <>
            <p className="yt-lead">Möglich sind die letzten Streams vor dem Upload (nicht bestätigt):</p>
            <ul>
              {d.maybe.map((s) => (
                <li key={s.id}>
                  <a href={vodLink(s.id, 0)} target="_blank" rel="noopener noreferrer">
                    Stream vom {dmTimeFmt.format(new Date(s.at))} Uhr
                  </a>
                  , {len(s.dur)}
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
    );
  return (
    <Section id="ytv-streams" title={d.streams.length > 1 ? `Aus ${d.streams.length} Twitch-Streams` : "Der Twitch-Stream dazu"} tone="paper">
      <p className="yt-lead">{d.how && HOW[d.how]}</p>
      {d.streams.map((s) => (
        <div key={s.id} className="ytv-stream">
          <p>
            <strong>Stream vom {dmTimeFmt.format(new Date(s.at))} Uhr</strong>, {len(s.dur)}
            {s.viewersAvg !== null && `, im Schnitt ${num(s.viewersAvg)} Zuschauer (Spitze ${num(s.viewersMax ?? 0)})`}
            {v.format !== "livestream" && `. Upload ${days(dayNo(v.at) - dayNo(s.at))}`}.{" "}
            {s.gone ? (
              "Das VOD ist bei Twitch gelöscht."
            ) : (
              <a href={vodLink(s.id, s.hits[0]?.[1] ?? 0)} target="_blank" rel="noopener noreferrer">
                VOD auf Twitch ansehen
              </a>
            )}
          </p>
          {s.hits.length >= 4 && v.format !== "short" && v.dur && <CutPlan s={s} dur={v.dur} />}
        </div>
      ))}
    </Section>
  );
}

function Momente({ v, d, name }: { v: YtVideo; d: VideoDetail; name: string }) {
  if (!d.moments.length) return null;
  return (
    <Section id="ytv-momente" title="Das passiert im Video">
      <p className="yt-lead">
        Tode, Fortschritte und Raids von {name}{" "}
        <Explain>
          Die Stellen können um einige Sekunden danebenliegen
          {d.how === "ton" && ". Gezeigt wird nur, was sicher nicht herausgeschnitten ist, es können also Momente fehlen"}.
        </Explain>
      </p>
      <ShowMore height={480} label="Momente">
        <DataTable head={[{ label: "Im Video", num: true }, "Was", { label: "Auf dem Server", num: true }, "Twitch"]}>
          {d.moments.map((m) => {
            const meta = EVENT_META[m.type];
            const e = { id: m.id, type: m.type, meta: m.meta, player: v.player, playerName: name, at: new Date(m.at).toISOString() } as Parameters<typeof meta.text>[0];
            const s = d.streams.find((x) => !x.gone && m.at >= x.at && m.at <= x.at + x.dur * 1000);
            return (
              <tr key={m.id}>
                <td className="yt-num">
                  <a href={watch(v.id, Math.max(0, m.t - 10))} target="_blank" rel="noopener noreferrer">
                    {clock(m.t)}
                  </a>
                </td>
                <td>
                  <Link href={eventDetailHref(m.id)} prefetch={false}>
                    {name} {meta.text(e)}
                  </Link>
                </td>
                <td className="yt-num">{dmTimeFmt.format(new Date(m.at))}</td>
                <td>
                  {s ? (
                    <a href={vodLink(s.id, Math.max(0, (m.at - s.at) / 1000 - 10))} target="_blank" rel="noopener noreferrer">
                      VOD
                    </a>
                  ) : (
                    "–"
                  )}
                </td>
              </tr>
            );
          })}
        </DataTable>
      </ShowMore>
    </Section>
  );
}
