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
        head={[
          { label: "#", num: true },
          "Clipper",
          { label: "Clips", num: true },
          { label: "Aufrufe", num: true },
          { label: "Streamer", num: true },
          "",
          "clippt vor allem",
          "meistgesehener Clip",
        ]}
      >
        {rows.map((r, i) => (
          <tr key={r.name}>
            <td className="yt-num">{i + 1}</td>
            <td>
              <strong>{r.name}</strong>
            </td>
            <td className="yt-num">{num(r.clips)}</td>
            <td className="yt-num">{num(r.views)}</td>
            <td className="yt-num">{num(r.streamers.length)}</td>
            <td className="yt-barcell">
              <Bar v={main === "clips" ? r.clips : main === "views" ? r.views : r.streamers.length} max={max} />
            </td>
            <td>
              {r.streamers.slice(0, 3).map(([id, n], k) => (
                <span key={id}>
                  {k > 0 && ", "}
                  <Link href={`/twitch/clips?spieler=${encodeURIComponent(id)}`} scroll={false}>
                    {name(id)}
                  </Link>{" "}
                  <small className="muted">{num(n)}</small>
                </span>
              ))}
            </td>
            <td>
              <a href={r.best.url} target="_blank" rel="noopener">
                {r.best.title}
              </a>{" "}
              <small className="muted">{num(r.best.views)}</small>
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
          <Fig href={player ? "#cl-clipper" : "#cl-streamer"} tone="twitch" label="Clips">{num(data.clips)}</Fig>
          <Fig href="#cl-clipper" tone="twitch" label="Clipper">{num(data.clippers)}</Fig>
          <Fig href={player ? "#cl-clipper" : "#cl-streamer"} tone="twitch" label="Aufrufe der Clips" unit={bigParts(data.views)[1]}>{bigParts(data.views)[0]}</Fig>
          <Fig href="#cl-momente" tone="twitch" label="Große Momente" hint="Momente, die mindestens 5 verschiedene Leute geclippt haben" unit={`von ${num(data.moments)}`}>{num(data.bigMoments)}</Fig>
          {!player && (
            <Fig href="#cl-gemeinsam" tone="twitch" label="Gemeinsame Momente" hint="Momente, die auf mindestens 3 Streams gleichzeitig geclippt wurden">{num(data.shared.length)}</Fig>
          )}
        </dl>
      </Section>

      <Section id="cl-momente" title="Meistgeclippte Momente" tone="paper">
        <p className="yt-lead">
          Nach Zahl der verschiedenen Clipper <Explain label="Bild">Das Bild zeigt den meistgesehenen Clip des Moments, ein Klick öffnet ihn auf Twitch.</Explain>
        </p>
        {data.topMoments.length ? (
          <ShowMore height={900} label="Momente">
            <ul className="clips">{data.topMoments.map((m) => moment(m, !player))}</ul>
          </ShowMore>
        ) : (
          <p className="muted">Noch keine Clips.</p>
        )}
      </Section>

      {data.shared.length > 0 && (
        <Section id="cl-gemeinsam" title="Gemeinsame Momente" tone="paper">
          <p className="yt-lead">
            Ein Ereignis aus jedem Blickwinkel{" "}
            <Explain label="Wann ein Moment gemeinsam ist">
              Wurde auf mindestens drei Streams innerhalb weniger Minuten geclippt (je mindestens 3 Clipper), war es vermutlich ein Ereignis, das mehrere gemeinsam erlebt
              haben.
            </Explain>
          </p>
          <ol className="cl-shared">
            {data.shared.map((s) => (
              <li key={s.at} className="box" data-tone="white">
                <p className="cl-shared__head">
                  <strong>{dayDmTimeFmt.format(new Date(s.at))}</strong> · {num(s.parts.length)} Streams · {num(s.clippers)} Clipper ·{" "}
                  <Link href={`/zeitstrahl?tag=${isoDayFmt.format(new Date(s.at))}`}>Zeitstrahl</Link>
                </p>
                <ul className="cl-shared__parts">
                  {s.parts.map((p) => (
                    <li key={p.player}>
                      {who(p.player, 18)} <small className="muted">{num(p.clippers)} Clipper</small>{" "}
                      <a href={p.top.url} target="_blank" rel="noopener">
                        {p.top.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {!player && (
        <Section id="cl-streamer" title="Streamer" tone="paper">
          <p className="yt-lead">
            Nach Zahl der verschiedenen Clipper{" "}
            <Explain label="Spalte „Top 5“">„Top 5“ = Anteil der Clips von den fünf fleißigsten Clippern: hoch heißt, eine kleine Stammgruppe clippt fast alles.</Explain>
          </p>
          <ShowMore height={720} label="Streamer">
            <DataTable
              head={[
                { label: "#", num: true },
                "Streamer",
                { label: "Clipper", num: true },
                "",
                { label: "Clips", num: true },
                { label: "Aufrufe", num: true },
                { label: "Große Momente", num: true, hint: "Momente mit mindestens 5 Clippern" },
                { label: "Top 5", num: true, hint: "Anteil der Clips von den fünf fleißigsten Clippern" },
                { label: "Bot-Clips", num: true },
              ]}
            >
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
                    <td className="yt-num">{num(s.bigMoments)}</td>
                    <td className="yt-num">{Math.round(s.top5Share * 100)} %</td>
                    <td className="yt-num">{s.bots ? num(s.bots) : "–"}</td>
                  </tr>
                ))}
            </DataTable>
          </ShowMore>
        </Section>
      )}

      <Section id="cl-clipper" title="Clipper" tone="paper">
        <p className="yt-lead">
          Twitch-Konten, die {player ? `bei ${pname}` : "auf dem Server"} am meisten geclippt haben (ohne Bots{data.botClips ? `, die ${num(data.botClips)} Clips gemacht haben` : ""}).
        </p>
        <h3 className="t-3">Die meisten Clips</h3>
        <ShowMore height={560} label="Clipper">
          {clipperTable(data.byClips, "clips")}
        </ShowMore>
        <h3 className="t-3">Die meistgesehenen Clips</h3>
        <ShowMore height={560} label="Clipper">
          {clipperTable(data.byViews, "views")}
        </ShowMore>
        {!player && (
          <>
            <h3 className="t-3">Bei den meisten Streamern</h3>
            <ShowMore height={560} label="Clipper">
              {clipperTable(data.allround, "streamers")}
            </ShowMore>
          </>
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
