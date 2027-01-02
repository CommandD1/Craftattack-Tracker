import Link from "next/link";
import type { CSSProperties } from "react";
import { DataTable } from "@/components/DataTable";
import { Explain } from "@/components/Explain";
import { Section } from "@/components/Section";
import { ShowMore } from "@/components/ShowMore";
import { Bar } from "@/components/HubCharts";
import { bigNum, dec, num } from "@/lib/ui/format";
import { dmTimeFmt, utcDayFmt, WEEKDAYS } from "@/lib/ui/dateFormats";
import { FORMATS, videoHref } from "@/lib/youtube/youtubeFormat";
import { HOUR_BLOCKS, interaction, streamDelays, uploadTiming, weekView, type SlotStat, type YtWeek } from "@/lib/youtube/youtubeAnalyses";
import type { YoutubeView } from "./teile";

const long = (d: string) => utcDayFmt.format(new Date(`${d}T12:00:00Z`));
const pct = (r: number) => `${r >= 1 ? "+" : "−"}${Math.round(Math.abs(r - 1) * 100)} %`;
const hours = (h: number) => (h < 48 ? `${dec(h, h < 10 ? 1 : 0)} Std` : `${dec(h / 24, 1)} Tage`);

/** Was in den letzten Tagen geschaut wurde: Zuwachs nach Alter der Uploads */
export function GeradeGeschaut({ v, week }: { v: YoutubeView; week: YtWeek }) {
  const { mine, player, name, who } = v;
  const w = week.days.length < 2 ? null : weekView(week, mine);
  if (!w?.total)
    return (
      <Section id="yt-woche" title="Was gerade geschaut wird" tone="paper">
        <p className="muted">Gerade keine neuen Aufrufe erfasst.</p>
      </Section>
    );
  const max = Math.max(1, ...w.days.map((d) => d.neu + d.monat + d.alt));
  const tone = { neu: "video", monat: "short", alt: "vod" } as const;
  return (
    <Section id="yt-woche" title="Was gerade geschaut wird" tone="paper">
      <p className="yt-lead">
        <strong>{Math.round(w.oldShare * 100)} %</strong> der neuen Aufrufe gehen an Uploads, die älter als einen Monat sind{" "}
        <Explain label="Was gezählt wird">
          Neue Aufrufe je Tag seit {long(w.days[0].day)}
          {player ? ` auf den Uploads von ${name(player)}` : ""}, nach Alter der Uploads. Erfasst wird der Stand jeden Tag kurz nach Mitternacht, erst seit dem 6.12.2026.
        </Explain>
      </p>
      <div className="yt-wk" role="img" aria-label="Neue Aufrufe je Tag nach Alter der Uploads">
        {w.days.map((d) => {
          const sum = d.neu + d.monat + d.alt;
          return (
            <div key={d.day} className="yt-wk__row" title={`${long(d.day)}: ${num(sum)} neue Aufrufe (${num(d.neu)} neu, ${num(d.monat)} 8–30 Tage, ${num(d.alt)} älter)`}>
              <span className="yt-wk__day">{long(d.day)}</span>
              <span className="yt-wk__bar" style={{ width: `${(sum / max) * 100}%` } as CSSProperties}>
                {(["neu", "monat", "alt"] as const).map((k) => (d[k] ? <i key={k} className={`yt-key--${tone[k]}`} style={{ flexGrow: d[k] }} /> : null))}
              </span>
              <span className="yt-num">{bigNum(sum)}</span>
            </div>
          );
        })}
      </div>
      <p className="yt-legend">
        {w.ages.map((a) => (
          <span key={a.key}>
            <i className={`yt-key yt-key--${tone[a.key]}`} /> {a.label}
          </span>
        ))}
      </p>
      <h3 className="t-3" style={{ marginTop: 24 }}>
        Meiste neue Aufrufe seit {long(w.days[0].day)}
      </h3>
      <DataTable head={["Upload", !player && "Creator", { label: "Erschienen", num: true }, { label: "Neue Aufrufe", num: true }, { label: "Gesamt", num: true }]}>
        {w.top.slice(0, 10).map(({ v: x, gain }) => (
          <tr key={x.id}>
            <td className="yt-title">
              <Link href={videoHref(x.id)} prefetch={false}>
                {x.title}
              </Link>
            </td>
            {!player && <td>{who(x.player)}</td>}
            <td className="yt-num">{dmTimeFmt.format(new Date(x.at))}</td>
            <td className="yt-num">
              <strong>{num(gain)}</strong>
            </td>
            <td className="yt-num">{num(x.views)}</td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}

function SlotRows({ labels, a, b }: { labels: string[]; a: SlotStat[]; b: SlotStat[] }) {
  const span = Math.max(0.25, ...[...a, ...b].map((s) => (s.ratio === null ? 0 : Math.abs(Math.log2(s.ratio)))));
  const cell = (s: SlotStat, cls: string) =>
    s.ratio === null ? (
      <td className="yt-num muted" colSpan={2}>
        zu wenige ({s.n})
      </td>
    ) : (
      <>
        <td className="yt-barcell">
          <span className={`yt-div ${cls}`} title={`${s.n} Uploads`}>
            <i style={{ left: `${50 + Math.min(0, Math.log2(s.ratio) / span) * 50}%`, width: `${(Math.abs(Math.log2(s.ratio)) / span) * 50}%` }} />
          </span>
        </td>
        <td className="yt-num">
          <strong data-up={s.ratio >= 1 || undefined}>{pct(s.ratio)}</strong> <small>{s.n}</small>
        </td>
      </>
    );
  return labels.map((l, i) => (
    <tr key={l}>
      <td>{l}</td>
      {cell(a[i], "")}
      {cell(b[i], "yt-div--short")}
    </tr>
  ));
}

/** Wochentag und Uhrzeit gegen die Aufrufe, gemessen am Üblichen des Creators */
export function UploadZeit({ v }: { v: YoutubeView }) {
  const { mine, data, player, name } = v;
  const t = uploadTiming(mine, data.made);
  if (t.video.n + t.short.n < 20) return null;
  const head = ["", { label: "Videos", num: false }, { label: "", num: true }, { label: "Shorts", num: false }, { label: "", num: true }];
  return (
    <Section id="yt-zeit" title="Wann ein Upload besser läuft" tone="paper">
      <p className="yt-lead">
        Aufrufe im Vergleich zum Üblichen{" "}
        <Explain label="Wie gelesen wird">
          Jeder Upload im Vergleich zu dem, was {player ? name(player) : "sein Creator"} im selben Format sonst bekommt (Median): +20 % heißt, Uploads zu dieser Zeit
          haben typischerweise ein Fünftel mehr Aufrufe als üblich. Gezählt sind {num(t.video.n)} Videos und {num(t.short.n)} Shorts, die mindestens zwei Wochen alt
          sind. Zeiten deutscher Zeit; die kleine Zahl ist die Anzahl Uploads. Der Vergleich zeigt, was zusammen auftritt, nicht was es verursacht: Wer zu einer Zeit
          hochlädt, macht oft auch andere Videos.
        </Explain>
      </p>
      <div className="yt-two">
        <DataTable head={["Wochentag", ...head.slice(1)]}>
          <SlotRows labels={WEEKDAYS} a={t.video.wd} b={t.short.wd} />
        </DataTable>
        <DataTable head={["Uhrzeit", ...head.slice(1)]}>
          <SlotRows labels={HOUR_BLOCKS.map((b) => b.label)} a={t.video.hours} b={t.short.hours} />
        </DataTable>
      </div>
    </Section>
  );
}

/** Likes und Kommentare je 1.000 Aufrufe, dazu die meistdiskutierten Uploads */
export function Interaktion({ v }: { v: YoutubeView }) {
  const { mine, player, who } = v;
  const x = interaction(mine, FORMATS);
  const maxL = Math.max(1, ...x.byFormat.map((f) => f.likes ?? 0));
  const maxC = Math.max(1, ...x.byFormat.map((f) => f.comments ?? 0));
  return (
    <Section id="yt-interaktion" title="Likes und Kommentare" tone="paper">
      <p className="yt-lead">
        Je 1.000 Aufrufe gibt es <strong>{x.all.likes !== null ? dec(x.all.likes) : "–"} Likes</strong> und{" "}
        <strong>{x.all.comments !== null ? dec(x.all.comments) : "–"} Kommentare</strong> · <Link href="/youtube/creator">je Creator</Link>
      </p>
      <div className="yt-two">
        <DataTable head={["Art", { label: "Likes ‰", num: true }, "", { label: "Kommentare ‰", num: true }, ""]}>
          {x.byFormat
            .filter((f) => f.n)
            .map((f) => (
              <tr key={f.key}>
                <td>
                  <i className={`yt-key yt-key--${f.key}`} /> {f.plural}
                </td>
                <td className="yt-num">{f.likes !== null ? dec(f.likes) : "–"}</td>
                <td className="yt-barcell">
                  <Bar v={f.likes ?? 0} max={maxL} cls={`yt-bar--${f.key}`} />
                </td>
                <td className="yt-num">{f.comments !== null ? dec(f.comments) : "–"}</td>
                <td className="yt-barcell">
                  <Bar v={f.comments ?? 0} max={maxC} cls={`yt-bar--${f.key}`} />
                </td>
              </tr>
            ))}
        </DataTable>
        <div>
          <h3 className="t-3">Meistdiskutiert</h3>
          <p className="muted" style={{ fontSize: ".875rem", margin: "4px 0 8px" }}>
            Kommentare je 1.000 Aufrufe, Uploads ab {num(x.minViews)} Aufrufen
          </p>
          <ol className="yt-talk">
            {x.talked.map(({ v: u, rate }) => (
              <li key={u.id}>
                <Link href={videoHref(u.id)} prefetch={false}>
                  {u.title}
                </Link>
                <span className="muted">
                  {!player && <>{who(u.player, 16)} · </>}
                  <strong>{dec(rate)} ‰</strong> · {num(u.comments ?? 0)} Kommentare
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Section>
  );
}

/** Wie lange es vom Twitch-Stream bis zum Upload dauert */
export function StreamZuVideo({ v }: { v: YoutubeView }) {
  const { mine, player, name, who } = v;
  const vid = streamDelays(mine, "video");
  const vod = streamDelays(mine, "vod");
  if (vid.n + vod.n < 5) return null;
  const maxB = Math.max(1, ...vid.buckets.map((b) => b.n), ...vod.buckets.map((b) => b.n));
  return (
    <Section id="yt-dauer" title="Vom Stream zum Video" tone="paper">
      <p className="yt-lead">
        {vid.med !== null && (
          <>
            Videos nach <strong>{hours(vid.med)}</strong>
          </>
        )}
        {vod.med !== null && (
          <>
            {vid.med !== null ? ", " : ""}Streams nach <strong>{hours(vod.med)}</strong>
          </>
        )}{" "}
        <Explain label="Was gemessen wird">
          Zeit vom Beginn des Twitch-Streams bis zum YouTube-Upload{player ? ` bei ${name(player)}` : ""} (Median), nur für Uploads mit eindeutig erkanntem Stream.
          Der Stream selbst dauert davon meist schon einige Stunden.
        </Explain>
      </p>
      <div className="yt-two">
        <DataTable head={["Abstand", { label: "Videos", num: true }, "", { label: "Stream-VODs", num: true }, ""]}>
          {vid.buckets.map((b, i) => (
            <tr key={b.label}>
              <td>{b.label}</td>
              <td className="yt-num">{num(b.n)}</td>
              <td className="yt-barcell">
                <Bar v={b.n} max={maxB} />
              </td>
              <td className="yt-num">{num(vod.buckets[i].n)}</td>
              <td className="yt-barcell">
                <Bar v={vod.buckets[i].n} max={maxB} cls="yt-bar--vod" />
              </td>
            </tr>
          ))}
        </DataTable>
        {!player && vid.creators.length > 0 && (
          <div>
            <h3 className="t-3">Geschnittene Videos je Creator</h3>
            <ShowMore height={460} label="Creator">
              <DataTable head={["Creator", { label: "Videos", num: true }, { label: "Median", num: true }, { label: "Schnellstes", num: true }]}>
              {vid.creators.map((c) => (
                <tr key={c.player}>
                  <td>{who(c.player)}</td>
                  <td className="yt-num">{num(c.n)}</td>
                  <td className="yt-num">
                    <strong>{hours(c.med)}</strong>
                  </td>
                  <td className="yt-num">{hours(c.fast)}</td>
                </tr>
              ))}
              </DataTable>
            </ShowMore>
          </div>
        )}
      </div>
    </Section>
  );
}
