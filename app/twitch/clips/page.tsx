import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { FigValue } from "@/components/FigValue";
import { Head } from "@/components/Head";
import { ShowMore } from "@/components/ShowMore";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { loadTracker } from "@/lib/data";
import { getClipStats, type ClipMoment, type Clipper } from "@/lib/clipStats";
import { num } from "@/lib/format";
import "../../youtube/youtube.css";
import "../twitch.css";

export const metadata: Metadata = {
  title: "Twitch-Clips",
  description: "Wer CraftAttack 14 auf Twitch clippt, welche Momente die Zuschauer am meisten geclippt haben und was auf mehreren Streams gleichzeitig passierte.",
};

const when = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const berlinDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
const dec = (v: number, d = 1) => v.toLocaleString("de-DE", { maximumFractionDigits: d });
const fig = (n: number): [string, string | undefined] => (n >= 1e6 ? [dec(n / 1e6), "Mio."] : n >= 10_000 ? [dec(n / 1000, 0), "Tsd."] : [num(Math.round(n)), undefined]);

function Bar({ v, max }: { v: number; max: number }) {
  return (
    <span className="yt-bar">
      <i style={{ width: `${max > 0 ? Math.max(0.5, (v / max) * 100) : 0}%` }} />
    </span>
  );
}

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
          {when.format(new Date(m.at))} · {num(m.clips)} Clips
        </p>
      </div>
    </li>
  );

  const clipperTable = (rows: Clipper[], main: "clips" | "views" | "streamers") => {
    const max = Math.max(1, ...rows.map((r) => (main === "clips" ? r.clips : main === "views" ? r.views : r.streamers.length)));
    return (
      <div className="yt-scroll">
        <table className="yt-table">
          <thead>
            <tr>
              <th className="yt-num">#</th>
              <th>Clipper</th>
              <th className="yt-num">Clips</th>
              <th className="yt-num">Aufrufe</th>
              <th className="yt-num">Streamer</th>
              <th aria-hidden="true" />
              <th>clippt vor allem</th>
              <th>meistgesehener Clip</th>
            </tr>
          </thead>
          <tbody>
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
          </tbody>
        </table>
      </div>
    );
  };

  const maxClippers = Math.max(1, ...all.streamers.map((s) => s.clippers));

  return (
    <div className="tw-page">
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">
            <Link href={`/twitch${player ? `?spieler=${P}` : ""}`}>Twitch</Link> · Clips
          </p>
          <h1 className="t-1">{player ? `Clips von ${pname}` : "Twitch-Clips"}</h1>
          <p className="lead">
            Clips sind das, was die Zuschauer festhalten wollten. Gezählt werden Clips aus Streams auf dem Server. Ein Moment = Clips desselben Streams im Abstand von
            höchstens 90 Sekunden; entscheidend ist, wie viele <em>verschiedene</em> Leute ihn geclippt haben. Bots wie Fossabot zählen nicht als Clipper.
          </p>
          <div className="yt-pick">
            <PlayerPickNav players={pick} value={player} base="/twitch/clips" label="Streamer" />
          </div>
          <PlayerMemory value={player} known={streamers} />
        </div>
      </section>

      <section className="block block--tight" data-tone="ink">
        <div className="wrap">
          <dl className="grid st-figs">
            <div className="box st-fig" data-tone="twitch">
              <dt>Clips</dt>
              <FigValue>{num(data.clips)}</FigValue>
            </div>
            <Link href="#cl-clipper" className="box st-fig" data-tone="twitch">
              <dt>Clipper</dt>
              <FigValue>{num(data.clippers)}</FigValue>
            </Link>
            <div className="box st-fig" data-tone="twitch">
              <dt>Aufrufe der Clips</dt>
              <FigValue unit={fig(data.views)[1]}>{fig(data.views)[0]}</FigValue>
            </div>
            <Link href="#cl-momente" className="box st-fig" data-tone="twitch">
              <dt title="Momente, die mindestens 5 verschiedene Leute geclippt haben">Große Momente</dt>
              <FigValue unit={`von ${num(data.moments)}`}>{num(data.bigMoments)}</FigValue>
            </Link>
            {!player && (
              <Link href="#cl-gemeinsam" className="box st-fig" data-tone="twitch">
                <dt title="Momente, die auf mindestens 3 Streams gleichzeitig geclippt wurden">Gemeinsame Momente</dt>
                <FigValue>{num(data.shared.length)}</FigValue>
              </Link>
            )}
          </dl>
        </div>
      </section>

      <section className="block" data-tone="paper" aria-labelledby="cl-momente">
        <div className="wrap">
          <h2 className="t-2" id="cl-momente">
            Meistgeclippte Momente
          </h2>
          <p className="yt-lead">Nach Zahl der verschiedenen Clipper. Das Bild zeigt den meistgesehenen Clip des Moments, ein Klick öffnet ihn auf Twitch.</p>
          {data.topMoments.length ? (
            <ShowMore height={900} label="Momente">
              <ul className="clips">{data.topMoments.map((m) => moment(m, !player))}</ul>
            </ShowMore>
          ) : (
            <p className="muted">Noch keine Clips.</p>
          )}
        </div>
      </section>

      {data.shared.length > 0 && (
        <section className="block" data-tone="paper" aria-labelledby="cl-gemeinsam">
          <div className="wrap">
            <h2 className="t-2" id="cl-gemeinsam">
              Gemeinsame Momente
            </h2>
            <p className="yt-lead">
              Wurde auf mindestens drei Streams innerhalb weniger Minuten geclippt (je mindestens 3 Clipper), war es vermutlich ein Ereignis, das mehrere gemeinsam erlebt
              haben – hier aus jedem Blickwinkel.
            </p>
            <ol className="cl-shared">
              {data.shared.map((s) => (
                <li key={s.at} className="box" data-tone="white">
                  <p className="cl-shared__head">
                    <strong>{when.format(new Date(s.at))}</strong> · {num(s.parts.length)} Streams · {num(s.clippers)} Clipper ·{" "}
                    <Link href={`/zeitstrahl?tag=${berlinDay.format(new Date(s.at))}`}>Zeitstrahl</Link>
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
          </div>
        </section>
      )}

      {!player && (
        <section className="block" data-tone="paper" aria-labelledby="cl-streamer">
          <div className="wrap">
            <h2 className="t-2" id="cl-streamer">
              Streamer
            </h2>
            <p className="yt-lead">
              Nach Zahl der verschiedenen Clipper. „Top 5“ = Anteil der Clips von den fünf fleißigsten Clippern: hoch heißt, eine kleine Stammgruppe clippt fast alles.
            </p>
            <ShowMore height={720} label="Streamer">
              <div className="yt-scroll">
                <table className="yt-table">
                  <thead>
                    <tr>
                      <th className="yt-num">#</th>
                      <th>Streamer</th>
                      <th className="yt-num">Clipper</th>
                      <th aria-hidden="true" />
                      <th className="yt-num">Clips</th>
                      <th className="yt-num">Aufrufe</th>
                      <th className="yt-num" title="Momente mit mindestens 5 Clippern">Große Momente</th>
                      <th className="yt-num" title="Anteil der Clips von den fünf fleißigsten Clippern">Top 5</th>
                      <th className="yt-num">Bot-Clips</th>
                    </tr>
                  </thead>
                  <tbody>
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
                  </tbody>
                </table>
              </div>
            </ShowMore>
          </div>
        </section>
      )}

      <section className="block" data-tone="paper" aria-labelledby="cl-clipper">
        <div className="wrap">
          <h2 className="t-2" id="cl-clipper">
            Clipper
          </h2>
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
        </div>
      </section>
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
