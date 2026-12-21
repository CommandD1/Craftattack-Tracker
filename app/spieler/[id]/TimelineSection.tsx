import { playerHref } from "@/lib/ui/playerHref";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Fold } from "@/components/Fold";
import { ShowMore } from "@/components/ShowMore";
import { craftFilter } from "@/lib/core/data";
import { EVENT_GROUPS, eventTopic, eventsOfPlayer } from "@/lib/events/events";
import { getFeedFilter } from "@/lib/events/feedThresholds";
import { thinHistory } from "@/lib/players/thinHistory";
import { type TrackerEvent } from "@/lib/core/types";
import { dateTime, duration, num } from "@/lib/ui/format";
import { EventFeed } from "@/components/EventFeed";
import { StatSpark } from "@/app/spieler/[id]/StatSpark";
import { sparkSeries } from "@/lib/players/sparkSeries";
import { getYoutubeLives } from "@/lib/youtube/youtubeLive";
import { EstimatePlayer } from "@/components/Estimates";
import { getAllSessions } from "@/lib/players/sessions";
import { getPlayerHistory } from "@/lib/players/playerHistory";
import { companionsOf, overlapsFor } from "@/lib/community/overlap";
import { getPlayerAfkSpans, spanSeconds } from "@/lib/players/afk";
import { trackedSecondsOf } from "@/lib/players/playtime";
import { getPlayerEventTimeState } from "@/lib/events/playerEventStatus";
import { METRIC_TONE } from "@/lib/ui/statTone";
import { Head } from "@/components/Head";
import { PresenceLegend } from "@/components/HowLink";
import { ScopeToggle } from "@/app/spieler/[id]/ScopeToggle";
import { TopicLabel } from "@/components/TopicLabel";
import { type Params, type Session, getCtx, getMine, graphHrefFor, scopeFrom, sessions } from "./context";

/** Ein Eintrag der gemeinsamen Liste: Server-Session, Twitch-Stream oder Stream nur auf YouTube */
interface Phase extends Session {
  kind: "server" | "stream" | "youtube";
  /** YouTube: Video des Livestreams */
  videoId?: string;
  /** Stream: höchste Zuschauerzahl */
  peak?: number;
  /** Überschneidung mit der jeweils anderen Art (Sekunden) */
  overlap: number;
}

/** Baut aus Stream-an/aus-Ereignissen eine Stream-Liste (laufender Stream: end = null). */
function streams(events: TrackerEvent[], live: boolean, liveSince: string | null, now: number, liveLogin?: string): (Session & { peak?: number; login?: string })[] {
  const out: (Session & { peak?: number; login?: string })[] = [];
  let open: string | null = null;
  let openEvent: TrackerEvent | null = null;
  for (const e of events) {
    if (e.type === "stream_start") {
      open = e.at;
      openEvent = e;
    }
    if (e.type === "stream_end") {
      const secs = Number(e.meta?.streamSeconds ?? 0);
      const start = (typeof e.meta?.startedAt === "string" && e.meta.startedAt) || openEvent?.at || open || new Date(Date.parse(e.at) - secs * 1000).toISOString();
      const login = (typeof e.meta?.login === "string" && e.meta.login) || (typeof openEvent?.meta?.login === "string" ? openEvent.meta.login : undefined);
      out.push({ start, end: e.at, seconds: secs || (Date.parse(e.at) - Date.parse(start)) / 1000, peak: Number(e.meta?.peakViewers ?? 0) || undefined, login });
      open = null;
      openEvent = null;
    }
  }
  if (live && liveSince) out.push({ start: liveSince, end: null, seconds: (now - Date.parse(liveSince)) / 1000, login: liveLogin });
  return out.reverse();
}

/** Sekunden, die sich eine Phase mit einer Liste anderer Phasen überschneidet */
function overlapSeconds(a: Session, others: Session[], now: number): number {
  const a0 = Date.parse(a.start);
  const a1 = a.end ? Date.parse(a.end) : now;
  let sum = 0;
  for (const o of others) {
    const b0 = Date.parse(o.start);
    const b1 = o.end ? Date.parse(o.end) : now;
    sum += Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  }
  return sum / 1000;
}

/** Daten für Verlauf, Gesellschaft und Sessions */
async function loadTimeline({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const { id: raw } = await params;
  const [{ id, state, now, p, events }, { scope, keep }] = await Promise.all([getCtx(raw), scopeFrom(searchParams)]);
  if (!p) return null;
  const [history, allSessions, afkSpans, mine, lives] = await Promise.all([getPlayerHistory(id), getAllSessions(), getPlayerAfkSpans(id), getMine(raw), getYoutubeLives()]);
  const sparkHistory = thinHistory(history);
  const graphHref = graphHrefFor(id);
  const overlaps = overlapsFor(id, allSessions, now);
  const nameOf = (pid: string) => state.players[pid]?.name ?? pid;
  const onlineSeconds = trackedSecondsOf(p, now);
  const streamSeconds = (p.streamOnServerSeconds ?? 0) + (p.streamOffServerSeconds ?? 0);
  // AFK-Zeit aus dem Spielerverlauf (rückwirkend, gleiche Quelle wie Zeitstrahl und Statistik)
  const afkSeconds = afkSpans.reduce((s, [a, b]) => s + (b - a) / 1000, 0);
  const afkFarm = { mobs: spanSeconds(afkSpans, "mobs"), blocks: spanSeconds(afkSpans, "blocks") };
  const activeSeconds = Math.max(0, onlineSeconds - afkSeconds);
  const sess = sessions(mine, p.online, p.sessionStart, now);
  const serverSessions = allSessions.filter((session) => session.player === id);
  const strm = streams(mine, Boolean(p.live), p.liveSince, now, p.live?.login);
  // Sessions und Streams gemeinsam, neueste zuerst; die Überschneidung mit der anderen Art steht dabei
  // Livestreams nur auf YouTube (kein Twitch-Stream zur selben Zeit)
  const ytOnly: Session[] = lives
    .filter((l) => l.player === id && !strm.some((s) => l.start < (s.end ? Date.parse(s.end) : now) && l.end > Date.parse(s.start)))
    .map((l) => ({ start: new Date(l.start).toISOString(), end: new Date(l.end).toISOString(), seconds: (l.end - l.start) / 1000, videoId: l.id }));
  const phases: Phase[] = [
    ...sess.map((s) => ({ ...s, kind: "server" as const, overlap: overlapSeconds(s, [...strm, ...ytOnly], now) })),
    ...strm.map((s) => ({ ...s, kind: "stream" as const, overlap: overlapSeconds(s, sess, now) })),
    // Überschneidung mit allen gespeicherten Sessions (die Join/Leave-Liste im Speicher reicht nicht weit zurück)
    ...ytOnly.map((s) => ({ ...s, kind: "youtube" as const, overlap: overlapSeconds(s, serverSessions.map((x) => ({ start: x.start, end: x.end, seconds: 0 })), now) })),
  ].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  // Verlauf: alles, woran der Spieler beteiligt ist – auch als Täter, Raid-Ziel, Schenker oder Kanal
  const isShown = await getFeedFilter();
  const inCa = scope === "ca" ? await craftFilter(events, state, now) : null;
  const shown = eventsOfPlayer(events, id).filter((e) => isShown(e) && (!inCa || inCa(e)));
  // Sichtbar sind ohnehin nur die ersten (ShowMore); der Rest steht unter „Alle …“ in /ereignisse. Jeder weitere
  // Eintrag kostet Rechenzeit und Seitengröße, auch wenn ihn kaum jemand aufklappt.
  const recent = [...shown].reverse().slice(0, 25);
  const getTimeState = await getPlayerEventTimeState({
    playerEvents: mine.filter((event) => event.player === id),
    displayEvents: recent,
    serverSessions,
    liveSince: p.liveSince,
    liveLogin: p.live?.login ?? p.twitchLogin,
    now,
  });
  const deaths = mine.filter((e) => e.type === "death").reduce((s, e) => s + (e.delta ?? 0), 0);

  return { id, scope, keep, shown, recent, p, getTimeState, isShown, onlineSeconds, activeSeconds, deaths, afkSeconds, afkFarm, streamSeconds, mine, history, sparkHistory, graphHref, overlaps, nameOf, state, phases, allSessions, now };
}
type TimelineView = NonNullable<Awaited<ReturnType<typeof loadTimeline>>>;

export async function TimelineSection({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const v = await loadTimeline({ params, searchParams });
  if (!v) return null;
  const { id } = v;
  return (
    <EstimatePlayer id={id}>
    <Section tone="paper">
      <div className="tl-grid">
        <VerlaufSpalte v={v} />
        <aside className="stack" style={{ "--stack": "16px" } as React.CSSProperties}>
          <GemesseneZeit v={v} />
          <Gesellschaft v={v} />
          <SessionListe v={v} />
        </aside>
      </div>
    </Section>
    </EstimatePlayer>
  );
}

/** Letzte Ereignisse des Spielers */
function VerlaufSpalte({ v }: { v: TimelineView }) {
  const { id, scope, keep, shown, recent, p, getTimeState, isShown } = v;
  return (
    <div>
      <Fold
        id="profil.verlauf"
        titleId="verlauf-h"
        title="Verlauf"
        aside={
          <>
            <ScopeToggle path={playerHref(id)} scope={scope} keep={keep} hash="verlauf-h" />
            <Link className="btn btn--small" data-tone="white" href={`/ereignisse?spieler=${encodeURIComponent(id)}${scope === "alles" ? "&wo=alles" : ""}`}>
              Alle {num(shown.length)}
            </Link>
          </>
        }
      >
        {/* Rubriken wie auf /ereignisse und der Startseite: Klick zeigt dort nur diese Rubrik für den Spieler */}
        <ul className="filters" aria-label="Nach Rubrik in den Ereignissen" style={{ marginBottom: 12 }}>
          {EVENT_GROUPS.map((g) => ({ g, n: shown.filter((e) => eventTopic(e.type) === g.key).length }))
            .filter((x) => x.n > 0)
            .map(({ g, n }) => (
              <li key={g.key}>
                <Link className="tag" data-tone="white" href={`/ereignisse?g=${g.key}&spieler=${encodeURIComponent(id)}${scope === "alles" ? "&wo=alles" : ""}`}>
                  <TopicLabel t={g}>
                    <span className="num">({num(n)})</span>
                  </TopicLabel>
                </Link>
              </li>
            ))}
        </ul>
        <ShowMore height={1400} label="Ereignisse">
          <EventFeed events={recent} focus={id} empty={`Für ${p.name} wurde noch nichts aufgezeichnet.`} getTimeState={getTimeState} isShown={isShown} />
        </ShowMore>
        <PresenceLegend />
      </Fold>
    </div>
  );
}

/** Online-, AFK- und Stream-Zeit laut Tracker */
function GemesseneZeit({ v }: { v: TimelineView }) {
  const { p, onlineSeconds, activeSeconds, deaths, afkSeconds, afkFarm, streamSeconds, mine, history, sparkHistory, graphHref } = v;
  return (
    <div className="box" data-tone="white">
      <p className="eyebrow" style={{ marginBottom: 10 }}>
        Vom Tracker gemessen
      </p>
      <dl className="player-card__stats" style={{ borderTop: 0, paddingTop: 0 }}>
        <dt>Sessions</dt>
        <dd className="num">{num(p.sessions)}</dd>
        <dt>Online-Zeit</dt>
        <dd className="num">{duration(onlineSeconds)}</dd>
        <dt title="Online-Zeit abzüglich AFK-Phasen">Aktiv (ohne AFK)</dt>
        <dd className="num">{duration(activeSeconds)}</dd>
        <dt>Tode gesehen</dt>
        <dd className="num">{num(deaths)}</dd>
        <dt>Längste Session</dt>
        <dd className="num">{p.longestSession > 0 ? duration(p.longestSession) : "–"}</dd>
        <dt title="Laut Server: online, aber mindestens 5 Minuten keine Bewegung. Zählt zur Online-Zeit dazu.">AFK-Zeit</dt>
        <dd className="num">
          {afkSeconds > 0 ? duration(afkSeconds) : "–"}
          {afkSeconds > 0 && onlineSeconds > 0 && <small className="muted"> {Math.round((afkSeconds / onlineSeconds) * 100)} %</small>}
        </dd>
        <dt title="AFK-Zeit, in der trotzdem mindestens zehn Mobs bzw. zehn Blöcke pro Minute fielen">AFK-Farmen</dt>
        <dd className="num">
          {afkFarm.mobs > 0 || afkFarm.blocks > 0 ? [afkFarm.mobs > 0 ? `Mobs ${duration(afkFarm.mobs)}` : null, afkFarm.blocks > 0 ? `Blöcke ${duration(afkFarm.blocks)}` : null].filter(Boolean).join(" · ") : "–"}
        </dd>
        <dt>Peak-Zuschauer</dt>
        <dd className="num">{num(p.peakViewers)}</dd>
        <dt title="Höchste Zuschauerzahl, während der Spieler gleichzeitig auf dem Server war">Peak auf dem Server</dt>
        <dd className="num">{num(p.peakViewersOnServer ?? 0)}</dd>
        {streamSeconds > 0 && (
          <>
            <dt title="Stream-Zeit, während der Spieler gleichzeitig auf dem Server war">Stream auf dem Server</dt>
            <dd className="num">{duration(p.streamOnServerSeconds ?? 0)}</dd>
            <dt title="Stream-Zeit, während der Spieler nicht auf dem Server war">Stream ohne Server</dt>
            <dd className="num">{duration(p.streamOffServerSeconds ?? 0)}</dd>
          </>
        )}
        <dt>Ereignisse</dt>
        <dd className="num">{num(mine.length)}</dd>
      </dl>
      {history.some((h) => h.viewers !== null) && (
        <div style={{ marginTop: 12 }}>
          <p className="eyebrow" style={{ marginBottom: 6 }}>
            Zuschauer
          </p>
          <StatSpark data={sparkSeries(sparkHistory, "viewers")} k="viewers" label="Zuschauer" height={48} href={graphHref("viewers")} />
        </div>
      )}
    </div>
  );
}

/** Mit wem der Spieler am meisten online war */
function Gesellschaft({ v }: { v: TimelineView }) {
  const { overlaps, nameOf, state } = v;
  return (
    <section className="box st-board st-board--plain" data-tone="white" aria-labelledby="b-with">
      <header className="pbox__head">
        <h3 className="eyebrow" id="b-with">
          Mitspieler
        </h3>
        <p className="muted">Meiste gemeinsame Online-Zeit</p>
      </header>
      <ol className="st-board__list">
        {overlaps.length === 0 ? (
          <li className="st-board__note">Noch keine Überschneidung gesehen.</li>
        ) : (
          overlaps.slice(0, 10).map((o, i) => (
            <li key={o.player}>
              <Link
                className="st-board__row"
                href={playerHref(o.player)}
                title={`${nameOf(o.player)}: ${duration(o.seconds)} gemeinsam online in ${num(o.sessions)} Sessions`}
              >
                <span className="st-board__rank num">{i + 1}</span>
                <Head id={o.player} uuid={state.players[o.player]?.uuid} name={nameOf(o.player)} decorative />
                <span className="st-board__name">
                  {nameOf(o.player)}
                  {o.now && <span className="dot" style={{ marginLeft: 8 }} title="gerade gemeinsam online" />}
                </span>
                <span className="st-board__val num">{duration(o.seconds)}</span>
              </Link>
            </li>
          ))
        )}
      </ol>

    </section>
  );
}

/** Server-Sessions und Streams */
function SessionListe({ v }: { v: TimelineView }) {
  const { phases, id, allSessions, now, state, nameOf } = v;
  return (
    <div className="box" data-tone="white">
      <p className="eyebrow" style={{ marginBottom: 10 }}>
        Sessions &amp; Streams
      </p>
      {phases.length === 0 ? (
        <p className="muted">Noch keine komplette Session gesehen.</p>
      ) : (
        <ShowMore height={640} label="Sessions">
        <ul className="sessions">
          {phases.slice(0, 20).map((s) => {
            const with_ = s.kind === "server" ? companionsOf(id, s.start, s.end, allSessions, now) : [];
            const shown = with_.slice(0, 8);
            const extra =
              s.kind !== "server"
                ? [s.peak ? `Peak ${num(s.peak)} Zuschauer` : null, s.overlap > 0 ? `davon ${duration(s.overlap)} auf dem Server` : "nicht auf dem Server"].filter(Boolean).join(" · ")
                : s.overlap > 0
                  ? `davon ${duration(s.overlap)} live`
                  : null;
            return (
              <li key={`${s.kind}${s.start}`} className={`sessions__${s.kind}`}>
                <span>
                  {s.kind === "youtube" ? (
                    <a className="sessions__kind tag" data-tone="youtube" href={`https://www.youtube.com/watch?v=${encodeURIComponent(s.videoId ?? "")}`} target="_blank" rel="noopener" title="Livestream auf YouTube ansehen">
                      YouTube-Live
                    </a>
                  ) : (
                    <span className="sessions__kind tag" data-tone={s.kind === "stream" ? METRIC_TONE.liveCount : METRIC_TONE.onlineCount}>
                      {s.kind === "stream" ? "Stream" : "Server"}
                    </span>
                  )}{" "}
                  {dateTime(s.start)}
                  {s.end ? ` – ${dateTime(s.end).split(", ").pop()}` : " – jetzt"}
                  {extra && <span className="muted session-with">{extra}</span>}
                  {with_.length > 0 && (
                    <span className="muted session-with session-with--heads">
                      mit
                      {shown.map((w) => (
                        <Head key={w.player} id={w.player} uuid={state.players[w.player]?.uuid} name={`${nameOf(w.player)} · ${duration(w.seconds)}`} size={20} src={32} />
                      ))}
                      {with_.length > shown.length ? ` +${with_.length - shown.length}` : ""}
                    </span>
                  )}
                </span>
                <span className="num">{duration(s.seconds)}</span>
              </li>
            );
          })}
        </ul>
        </ShowMore>
      )}
    </div>
  );
}
