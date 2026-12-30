import { Bar } from "@/components/HubCharts";
import { Fig } from "@/components/Fig";
import { Explain } from "@/components/Explain";
import { DataTable } from "@/components/DataTable";
import { PageHead } from "@/components/PageHead";
import { PickBand } from "@/components/PickBand";
import { Section } from "@/components/Section";
import { dayDmTimeFmt, isoDayFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { Head } from "@/components/Head";
import { ShowMore } from "@/components/ShowMore";
import { Fold } from "@/components/Fold";
import "./clips.css";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { loadTracker } from "@/lib/core/data";
import { getClipStats, type ClipMoment, type Clipper } from "@/lib/twitch/clipStats";
import { num, bigParts } from "@/lib/ui/format";
import "../../youtube/youtube.css";
import "../twitch.css";

export const metadata: Metadata = {
  title: "Twitch-Clips",
  description: "Wer CraftAttack 14 auf Twitch clippt, welche Momente die Zuschauer am meisten geclippt haben und was auf mehreren Streams gleichzeitig passierte.",
};


async function Clips(props: PageProps<"/twitch/clips">) {
  const sp = await props.searchParams;
  const [{ state }, all] = await Promise.all([loadTracker(), getClipStats(null)]);
  const streamers = all.streamers.map((s) => s.id).filter((id) => state.players[id]);
  const player = typeof sp.spieler === "string" && streamers.includes(sp.spieler) ? sp.spieler : null;
  const data = player ? await getClipStats(player) : all;
  const name = (id: string) => state.players[id]?.name ?? id;
  const P = player ? encodeURIComponent(player) : "";
  const pname = player ? name(player) : "";
  const pick = streamers.map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid, alias: state.players[id]?.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const who = (id: string, size = 20) => (
    <Link className="yt-who" href={`/twitch/clips?spieler=${encodeURIComponent(id)}`} scroll={false}>
      <Head id={id} uuid={state.players[id]?.uuid} name={name(id)} size={size} decorative /> <span>{name(id)}</span>
    </Link>
  );

  const moment = (m: ClipMoment, showPlayer: boolean) => (
    <li key={`${m.player}-${m.at}`} className="box clip" data-tone="white">
      <a className="clip__thumb" href={m.top.url} target="_blank" rel="noopener" title={`„${m.top.title}“ auf Twitch ansehen`}>
        {m.top.thumb ? <img src={m.top.thumb} alt="" width={480} height={272} loading="lazy" decoding="async" /> : <span className="clip__nothumb" />}
        <span className="clip__len num">{num(m.clippers)} Clipper</span>
        <span className="clip__views num">{num(m.views)} Aufrufe</span>
      </a>
      <div className="clip__body">
        <a className="clip__title" href={m.top.url} target="_blank" rel="noopener">
          {m.top.title}
        </a>
        <p className="muted clip__meta">
          {showPlayer && <>{who(m.player, 18)} · </>}
          {dayDmTimeFmt.format(new Date(m.at))} · {num(m.clips)} Clips
        </p>
      </div>
    </li>
  );

  const clipperTable = (rows: Clipper[], main: "clips" | "views" | "streamers") => {
    const max = Math.max(1, ...rows.map((r) => (main === "clips" ? r.clips : main === "views" ? r.views : r.streamers.length)));
    return (
      <DataTable
        head={[{ label: "#", num: true }, "Clipper", { label: main === "streamers" ? "Streamer" : main === "views" ? "Aufrufe" : "Clips", num: true }, "", "clippt vor allem", "bester Clip"]}
      >
        {rows.map((r, i) => (
          <tr key={r.name}>
            <td className="yt-num">{i + 1}</td>
            <td>
              <strong>{r.name}</strong>
            </td>
            <td className="yt-num">{num(main === "clips" ? r.clips : main === "views" ? r.views : r.streamers.length)}</td>
            <td className="yt-barcell">
              <Bar v={main === "clips" ? r.clips : main === "views" ? r.views : r.streamers.length} max={max} />
            </td>
            <td className="cl-heads">
              {r.streamers.slice(0, 4).map(([id, n]) => (
                <Link key={id} href={`/twitch/clips?spieler=${encodeURIComponent(id)}`} scroll={false} title={`${name(id)}: ${num(n)} Clips`}>
                  <Head id={id} uuid={state.players[id]?.uuid} name={name(id)} size={20} decorative />
                </Link>
              ))}
            </td>
            <td className="cl-best">
              <a href={r.best.url} target="_blank" rel="noopener" title={r.best.title}>
                {r.best.title}
              </a>
            </td>
          </tr>
        ))}
      </DataTable>
    );
  };

  const maxClippers = Math.max(1, ...all.streamers.map((s) => s.clippers));

  return (
    <div className="tw-page">
      <PageHead eyebrow={<><Link href={`/twitch${player ? `?spieler=${P}` : ""}`}>Twitch</Link> · Clips</>} title={player ? `Clips von ${pname}` : "Twitch-Clips"}>
        <p className="lead">
          Was die Zuschauer festhalten wollten.{" "}
          <Explain label="Was gezählt wird">
            Gezählt werden Clips aus Streams auf dem Server. Ein Moment = Clips desselben Streams im Abstand von höchstens 90 Sekunden; entscheidend ist, wie viele{" "}
            <em>verschiedene</em> Leute ihn geclippt haben. Bots wie Fossabot zählen nicht als Clipper.
          </Explain>
        </p>
      </PageHead>
      <PickBand>
        <PlayerPickNav players={pick} value={player} base="/twitch/clips" label="Streamer" />
        <PlayerMemory value={player} known={streamers} />
      </PickBand>

      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig href="#cl-momente" tone="twitch" label="Clips">{num(data.clips)}</Fig>
          <Fig href="#cl-clipper" tone="twitch" label="Clipper">{num(data.clippers)}</Fig>
          <Fig href="#cl-momente" tone="twitch" label="Aufrufe" unit={bigParts(data.views)[1]}>{bigParts(data.views)[0]}</Fig>
        </dl>
      </Section>

      <Section id="cl-momente" title={<>Meistgeclippte Momente <Explain label="Was zählt">Nach Zahl der verschiedenen Clipper. Das Bild ist der meistgesehene Clip des Moments.</Explain></>} tone="paper">
        {data.topMoments.length ? (
          <ShowMore height={640} label="Momente">
            <ul className="clips">{data.topMoments.map((m) => moment(m, !player))}</ul>
          </ShowMore>
        ) : (
          <p className="muted">Noch keine Clips.</p>
        )}
      </Section>

      {data.shared.length > 0 && (
        <Section
          id="cl-gemeinsam"
          title={
            <>
              Gemeinsame Momente{" "}
              <Explain label="Wann ein Moment gemeinsam ist">Auf mindestens drei Streams innerhalb weniger Minuten geclippt (je mindestens 3 Clipper).</Explain>
            </>
          }
          tone="paper"
        >
          <ShowMore height={560} label="Momente">
            <ol className="cl-shared">
              {data.shared.map((s) => (
                <li key={s.at}>
                  <p className="cl-shared__head">
                    <Link href={`/zeitstrahl?tag=${isoDayFmt.format(new Date(s.at))}`} title="Im Zeitstrahl">
                      {dayDmTimeFmt.format(new Date(s.at))}
                    </Link>{" "}
                    <span className="muted">
                      · {num(s.parts.length)} Streams · {num(s.clippers)} Clipper
                    </span>
                  </p>
                  <ul className="cl-shared__row">
                    {s.parts.map((p) => (
                      <li key={p.player}>
                        <a href={p.top.url} target="_blank" rel="noopener" title={`${name(p.player)}: „${p.top.title}“`}>
                          {p.top.thumb ? <img src={p.top.thumb} alt="" width={160} height={90} loading="lazy" decoding="async" /> : <span className="clip__nothumb" />}
                          <span className="cl-shared__who">
                            <Head id={p.player} uuid={state.players[p.player]?.uuid} name={name(p.player)} size={20} decorative />
                            <span className="num">{num(p.clippers)}</span>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </ShowMore>
        </Section>
      )}

      {!player && (
        <Section id="cl-streamer" title="Streamer" tone="paper">
          <ShowMore height={520} label="Streamer">
            <DataTable head={[{ label: "#", num: true }, "Streamer", { label: "Clipper", num: true }, "", { label: "Clips", num: true }, { label: "Aufrufe", num: true }]}>
              {all.streamers
                .filter((s) => state.players[s.id])
                .map((s, i) => (
                  <tr key={s.id}>
                    <td className="yt-num">{i + 1}</td>
                    <td>{who(s.id)}</td>
                    <td className="yt-num">
                      <strong>{num(s.clippers)}</strong>
                    </td>
                    <td className="yt-barcell">
                      <Bar v={s.clippers} max={maxClippers} />
                    </td>
                    <td className="yt-num">{num(s.clips)}</td>
                    <td className="yt-num">{num(s.views)}</td>
                  </tr>
                ))}
            </DataTable>
          </ShowMore>
        </Section>
      )}

      <Section id="cl-clipper" title={<>Clipper <Explain label="Wer zählt">Twitch-Konten, die {player ? `bei ${pname}` : "auf dem Server"} am meisten geclippt haben, ohne Bots.</Explain></>} tone="paper">
        <ShowMore height={480} label="Clipper">
          {clipperTable(data.byClips, "clips")}
        </ShowMore>
        <Fold id="clips.views" level={3} className="t-3" title="Meistgesehene Clips" startClosed>
          <ShowMore height={480} label="Clipper">
            {clipperTable(data.byViews, "views")}
          </ShowMore>
        </Fold>
        {!player && (
          <Fold id="clips.allround" level={3} className="t-3" title="Bei den meisten Streamern" startClosed>
            <ShowMore height={480} label="Clipper">
              {clipperTable(data.allround, "streamers")}
            </ShowMore>
          </Fold>
        )}
      </Section>
    </div>
  );
}

export default function Page(props: PageProps<"/twitch/clips">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Twitch" title="Twitch-Clips" />}>
      <Clips {...props} />
    </Suspense>
  );
}
