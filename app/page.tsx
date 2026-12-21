import { playerHref } from "@/lib/ui/playerHref";
import { Fig } from "@/components/Fig";
import { Section } from "@/components/Section";
import { connection } from "next/server";
import { trackedSecondsOf } from "@/lib/players/playtime";
import { Fold } from "@/components/Fold";
import { Explain } from "@/components/Explain";
import { ShowMore } from "@/components/ShowMore";
import Link from "next/link";
import { Board, BoardPlace } from "@/components/Board";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import { craftFilter, loadTracker } from "@/lib/core/data";
import { getHistoryAll } from "@/lib/stats/totals";
import { getTwitchSubscriptionBoard } from "@/lib/twitch/supportStore";
import { BOARD_KEYS, type BoardKey } from "@/lib/core/types";
import { boardValue, num, duration, dateTime } from "@/lib/ui/format";
import { StatusLine } from "@/app/_start/StatusLine";
import { EventFeed } from "@/components/EventFeed";
import { Sparkline } from "@/components/Sparkline";
import { BOARD_ICON } from "@/components/Icons";
import { TrendChart } from "@/app/_start/TrendChart";
import { getBoardRanksBefore } from "@/lib/stats/ranksBefore";
import { getHistoryRange } from "@/lib/stats/statsExtras";
import { EVENT_GROUPS } from "@/lib/events/events";
import { getFeedFilter } from "@/lib/events/feedThresholds";
import { getTopClips } from "@/lib/twitch/clips";
import { getBoardRows, passedPlayers, type BoardRow } from "@/lib/stats/boardRows";
import { BoardMove } from "@/components/BoardMove";
import { boardHref } from "@/lib/stats/leaderboards";
import { ClipGrid } from "@/components/ClipGrid";
import { BOARD_STYLE } from "@/lib/stats/boards";
import { BoardValue } from "@/components/BoardValue";
import { BOARD_TONE, METRIC_TONE } from "@/lib/ui/statTone";
import { Head } from "@/components/Head";
import { HowLink } from "@/components/HowLink";
import { graphHref } from "@/lib/stats/graphQuery";


/** Öffnet sofort mit Überschrift und Platzhaltern; die Daten werden nachgestreamt. */
export default function Home() {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Live vom Server · inoffizieller Tracker" title="Übersicht" tone="diamond" />}>
      <Dashboard />
    </Suspense>
  );
}

/** Alle Daten der Startseite */
async function loadDashboard() {
  const { state, events, now } = await loadTracker();
  const [histAll, trend, ranksBefore, subscriptionBoard, boardRows] = await Promise.all([
    getHistoryAll(),
    getHistoryRange(72),
    getBoardRanksBefore(24),
    getTwitchSubscriptionBoard(),
    // Dieselben Listen wie auf /bestenlisten (alle Spieler), hier die ersten zehn
    Promise.all(BOARD_KEYS.map((k) => getBoardRows(k, state, now))).then((lists) => Object.fromEntries(BOARD_KEYS.map((k, i) => [k, lists[i]])) as Record<BoardKey, BoardRow[]>),
  ]);
  const s = state.latest;
  const liveList = s ? [...(s.live ?? [])].sort((a, b) => b.viewers - a.viewers) : [];
  // Globale Zuschauer: nur Streams von Spielern, die gerade auf dem Server sind
  const viewers = liveList.filter((l) => l.onServer !== false).reduce((a, l) => a + l.viewers, 0);
  const isShown = await getFeedFilter();
  // Nur CraftAttack: Twitch-Ereignisse aus Streams ohne Server-Zeit bleiben auf /ereignisse?wo=alles
  const inCa = await craftFilter(events, state, now);
  // Von hinten suchen, bis 25 gefunden sind (nicht alle Ereignisse der Staffel filtern)
  const recent: typeof events = [];
  for (let i = events.length - 1; i >= 0 && recent.length < 25; i--) if (isShown(events[i]) && inCa(events[i])) recent.push(events[i]);
  // Gesamte Laufzeit (gebündelt), nicht nur die letzten Stunden
  const hist = histAll.points.length >= 2 ? histAll.points : state.history;
  const trackedPlayers = Object.keys(state.players).length;
  // Vom Tracker selbst gemessene Online-Zeit – für alle Spieler, nicht nur die Top 10 der API
  const trackedTime = Object.values(state.players)
    .map((p) => ({
      ...p,
      seconds: trackedSecondsOf(p, now),
    }))
    .filter((p) => p.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 10);

  return { state, s, liveList, viewers, trend, now, recent, isShown, hist, trackedPlayers, boardRows, ranksBefore, subscriptionBoard, trackedTime };
}
type DashboardView = Awaited<ReturnType<typeof loadDashboard>>;

async function Dashboard() {
  const v = await loadDashboard();
  const { s } = v;
  return (
    <div className="st" data-state={s ? (s.serverOnline ? "ok" : "offline") : "loading"}>
      <Kopf v={v} />

      <Kennzahlen v={v} />

      <GeradeOnline v={v} />

      <ZuletztPassiert v={v} />

      <Listen v={v} />

      <Suspense fallback={null}>
        <TopClips />
      </Suspense>
    </div>
  );
}

/** Logo, Status und Störungshinweise */
function Kopf({ v }: { v: DashboardView }) {
  const { state, s } = v;
  return (
    <section className="block page-head" data-tone="diamond">
      <div className="wrap">
        <p className="eyebrow">Live vom Server · inoffizieller Tracker</p>
        <h1 className="hero__logo">
          <img
            src="/img/ca14-wordmark.webp"
            srcSet="/img/ca14-wordmark-480.webp 480w, /img/ca14-wordmark.webp 880w"
            sizes="(max-width: 560px) 70vw, 360px"
            alt="CraftAttack 14"
            width={880}
            height={591}
            fetchPriority="high"
            decoding="async"
          />
        </h1>
        <p>
          Wer ist drauf, wer streamt, wer stirbt – und <strong>wann</strong> genau.{" "}
          <Explain label="Wie das funktioniert">Der Tracker merkt sich jede Änderung der offiziellen Stats und macht daraus eine Chronik.</Explain>
        </p>
        <p>
          <Link className="btn btn--small" data-tone="white" href="/rueckblick">
            Staffel-Rückblick: CraftAttack 14 in Zahlen →
          </Link>
        </p>
        <StatusLine state={state} />
        {s && !s.serverOnline && (
          <div className="box st-banner" data-tone="redstone" role="status">
            <p className="t-3 st-banner__title">Der Server ist gerade offline.</p>
            <p>Neustart, Wartung oder Feierabend. Die Zahlen unten sind der letzte Stand.</p>
          </div>
        )}
        {!s && state.lastError && (
          <div className="box st-banner" data-tone="gold" role="status">
            <p className="t-3 st-banner__title">Keine Verbindung zur API.</p>
            <p>{state.lastError} – der Tracker versucht es automatisch erneut und pausiert Anfragen bei einer Cloudflare-Sperre.</p>
          </div>
        )}
      </div>
    </section>
  );
}

/** Kacheln mit den aktuellen Zahlen */
function Kennzahlen({ v }: { v: DashboardView }) {
  const { s, liveList, viewers } = v;
  return (
    <Section labelledBy="fig-h" tone="ink" tight>
      <h2 className="sr-only" id="fig-h">
        Auf einen Blick
      </h2>
      <dl className="grid st-figs st-figs--5">
        <Fig href="/spieler?filter=online" tone={METRIC_TONE.onlineCount} label="Online">{s ? num(s.onlineCount) : "–"}</Fig>
        <Fig href="/twitch" tone={METRIC_TONE.liveCount} label="Live auf Twitch">{s ? num(liveList.length) : "–"}</Fig>
        <Fig href="/twitch" tone={METRIC_TONE.viewers} label="Zuschauer">{s ? num(viewers) : "–"}</Fig>
        <Fig href={boardHref("playtimeSeconds")} tone={BOARD_TONE.playtimeSeconds} label="Stunden gespielt">{s ? num(s.totals.playtimeSeconds / 3600) : "–"}</Fig>
        <Fig href="/ereignisse?g=death" tone={BOARD_TONE.deaths} label="Tode">{s ? num(s.totals.deaths) : "–"}</Fig>
      </dl>
    </Section>
  );
}

/** Wer gerade auf dem Server ist */
function GeradeOnline({ v }: { v: DashboardView }) {
  const { s } = v;
  return (
    <Section labelledBy="online-h" tone="white" tight>
      <h2 className="t-2 st-online__h" id="online-h">
        <span className="dot" aria-hidden="true" /> Gerade online{" "}
        {s && s.online.length > 0 && <span className="num">({s.online.length})</span>}
      </h2>
      {s && s.online.length > 0 ? (
        <ul className="st-chips">
          {[...s.online]
            .sort((a, b) => (b.live?.viewers ?? -1) - (a.live?.viewers ?? -1))
            .map((p) => (
              <li key={p.id}>
                <Link
                  className="st-chip-in"
                  data-live={p.live ? "true" : undefined}
                  href={playerHref(p.id)}
                  title={p.live?.title}
                >
                  <Head id={p.id} uuid={p.uuid} name={p.name} size={32} decorative />
                  <span>{p.name}</span>
                  {p.live && (
                    <span className="st-livetag">
                      <span className="dot dot--live" /> {num(p.live.viewers)}
                    </span>
                  )}
                </Link>
              </li>
            ))}
        </ul>
      ) : (
        <p className="st-online__empty">
          {s
            ? s.serverOnline
              ? "Gerade ist keiner drauf. Alle am Schlafen?"
              : "Der Server ist offline, also ist auch keiner drauf."
            : "Sobald die erste Abfrage durch ist, siehst du hier, wer drauf ist."}
        </p>
      )}
    </Section>
  );
}

/** Verlauf, letzte Ereignisse und Randspalte */
function ZuletztPassiert({ v }: { v: DashboardView }) {
  const { trend, now, recent, isShown } = v;
  return (
    <Section labelledBy="feed-h" tone="paper">
      <Fold
        id="start.feed"
        titleId="feed-h"
        title="Zuletzt passiert"
        aside={
          <Link className="btn btn--small" data-tone="white" href="/ereignisse">
            Alle Ereignisse
          </Link>
        }
      >
      <div className="box trend-card" data-tone="white" style={{ marginBottom: 24 }}>
        <div className="spark-card__head">
          <span className="eyebrow">Verlauf</span>
        </div>
        <TrendChart
          points={trend}
          now={now}
          hrefs={{
            6: graphHref(["onlineCount", "liveCount", "viewers"], [], "6h"),
            24: graphHref(["onlineCount", "liveCount", "viewers"], [], "24h"),
            72: graphHref(["onlineCount", "liveCount", "viewers"], [], "3d"),
          }}
        />
      </div>
      <div className="tl-grid">
        <div className="feed-col">
          <ul className="filters" style={{ marginBottom: 12 }} aria-label="Nur eine Kategorie zeigen">
            {EVENT_GROUPS.map((grp) => (
              <li key={grp.key}>
                <Link className="tag" data-tone="white" href={`/ereignisse?g=${grp.key}`}>
                  <span className="swatch" data-tone={grp.tone} aria-hidden="true" />
                  {grp.label}
                </Link>
              </li>
            ))}
          </ul>
          <ShowMore height={1300} label="Ereignisse">
            <EventFeed events={recent} isShown={isShown} />
          </ShowMore>
        </div>
        <Randspalte v={v} />
      </div>
      </Fold>
    </Section>
  );
}

/** Kurven, Tracker-Stand und Rekorde */
function Randspalte({ v }: { v: DashboardView }) {
  const { s, hist, viewers, now, state, trackedPlayers } = v;
  return (
    <aside className="stack" style={{ "--stack": "16px" } as React.CSSProperties}>
      <div className="box spark-card" data-tone="white">
        <div className="spark-card__head">
          <span className="eyebrow">Online · seit Start</span>
          <span className="num spark-card__val">{s ? num(s.onlineCount) : "–"}</span>
        </div>
        <Link href={graphHref("onlineCount")} className="chart-link" aria-label="Online im Graph öffnen" title="Im Graph öffnen">
          <Sparkline points={hist.map((h) => ({ at: h.at, v: h.onlineCount }))} label="Online" />
        </Link>
      </div>
      <div className="box spark-card" data-tone="white">
        <div className="spark-card__head">
          <span className="eyebrow">Zuschauer · seit Start</span>
          <span className="num spark-card__val">{num(viewers)}</span>
        </div>
        <Link href={graphHref("viewers")} className="chart-link" aria-label="Zuschauer im Graph öffnen" title="Im Graph öffnen">
          <Sparkline points={hist.map((h) => ({ at: h.at, v: h.viewers }))} label="Zuschauer" />
        </Link>
      </div>
      <div className="box spark-card" data-tone="white">
        <div className="spark-card__head">
          <span className="eyebrow">Tracker</span>
        </div>
        <dl className="player-card__stats" style={{ borderTop: 0, paddingTop: 0 }}>
          <dt>Läuft seit</dt>
          <dd className="num">{duration((now - Date.parse(state.startedAt)) / 1000)}</dd>
          <dt>Spieler erfasst</dt>
          <dd className="num">{num(trackedPlayers)}</dd>
          <dt>Abfragen</dt>
          <dd className="num">{num(state.polls)}</dd>
          <dt>Ereignisse</dt>
          <dd className="num">{num(state.eventCount)}</dd>
        </dl>
      </div>
      <div className="box spark-card" data-tone="white">
        <div className="spark-card__head">
          <span className="eyebrow">Rekorde seit Start</span>
        </div>
        <div className="records">
          {(
            [
              ["peakOnline", "Gleichzeitig online"],
              ["peakLive", "Gleichzeitig live"],
              ["peakViewers", "Zuschauer gesamt"],
            ] as const
          ).map(([k, label]) => {
            const r = state.records[k];
            return (
              <div className="records__row" key={k}>
                <span>{label}</span>
                <span className="num">{r ? num(r.value) : "–"}</span>
                {r && <small>{dateTime(r.at)}</small>}
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

/** Top 10 aller Listen */
function Listen({ v }: { v: DashboardView }) {
  return (
    <Section labelledBy="boards-h" tone="paper" style={{ paddingTop: 0 }}>
      <Fold
        id="start.boards"
        titleId="boards-h"
        title="Bestenlisten"
        aside={
          <Link className="btn btn--small" data-tone="white" href="/bestenlisten">
            Mehr als Top 10
          </Link>
        }
      >
      <div className="grid st-boards">
        <ServerListen v={v} />
        <SubListe v={v} />
        <DauergastListe v={v} />
      </div>
      <HowLink section="bestenlisten" />
      </Fold>
    </Section>
  );
}

/** Listen aus den Server-Statistiken */
function ServerListen({ v }: { v: DashboardView }) {
  const { boardRows, ranksBefore } = v;
  return BOARD_KEYS.map((key) => {
    const b = BOARD_STYLE[key];
    const list = boardRows[key] ?? [];
    return (
      <Board key={key} id={`b-${key}`} tone={b.tone} icon={BOARD_ICON[key]} title={b.title} href={boardHref(key)} sub={b.sub} empty="Noch keiner.">
        {list.slice(0, 10).map((e, i) => {
          const before = ranksBefore[key]?.[e.id];
          return (
            <BoardPlace
              key={e.id}
              rank={i + 1}
              player={e}
              value={<BoardValue k={key} v={e.value} />}
              valueLink={
                <span title={boardValue(key, e.value)}>
                  <BoardValue k={key} v={e.value} />
                </span>
              }
              graph={graphHref(key, [e.id])}
              move={
                <BoardMove
                  diff={before === undefined ? null : before - (i + 1)}
                  title={`Vor 24 Stunden Platz ${before}`}
                  newTitle="Vor 24 Stunden noch nicht erfasst"
                  href={graphHref(key, [e.id, ...passedPlayers(list, i, ranksBefore[key] ?? {})], "24h")}
                />
              }
            />
          );
        })}
      </Board>
    );
  });
}

/** Meiste Twitch-Abos */
function SubListe({ v }: { v: DashboardView }) {
  return (
    <Board id="b-twitch-subs" tone={METRIC_TONE.twitchSubs} icon="gift" title="Sub-Stars" href={boardHref("twitchSubs")} sub="Twitch-Abos, während die Spieler auf dem Server online waren" empty="Noch keine Subs erfasst.">
      {v.subscriptionBoard.slice(0, 10).map((e, i) => (
        <BoardPlace key={e.id} rank={i + 1} player={e} value={num(e.value)} graph={graphHref("twitchSubs", [e.id])} />
      ))}
    </Board>
  );
}

/** Längste Online-Zeit laut Tracker */
function DauergastListe({ v }: { v: DashboardView }) {
  return (
    <Board id="b-tracked" tone={METRIC_TONE.tracked} icon="users" title="Dauergäste" href={boardHref("tracked")} sub="Online-Zeit laut Tracker, alle Spieler" empty="Noch keiner.">
      {v.trackedTime.map((p, i) => (
        <BoardPlace key={p.id} rank={i + 1} player={p} value={duration(p.seconds)} graph={graphHref("trackedSeconds", [p.id])} />
      ))}
    </Board>
  );
}

/** Meistgesehene Clips der letzten 24 Stunden (fehlen welche, die der letzten Woche) */
async function TopClips() {
  await connection();
  let clips = await getTopClips({ hours: 24, limit: 8, perPlayer: 2 });
  let range = "der letzten 24 Stunden";
  if (clips.length < 4) {
    clips = await getTopClips({ hours: 7 * 24, limit: 8, perPlayer: 2 });
    range = "der letzten 7 Tage";
  }
  if (!clips.length) return null;
  return (
    <Section labelledBy="clips-h" tone="paper" tight>
      <Fold
        id="start.clips"
        titleId="clips-h"
        title={
          <>
            Top-Clips <Explain>Die meistgesehenen Clips {range}, höchstens zwei je Kanal.</Explain>
          </>
        }
        aside={
          <Link className="btn btn--small" data-tone="white" href="/ereignisse?t=clip">
            Alle Clips
          </Link>
        }
      >
        <ClipGrid clips={clips} />
      </Fold>
    </Section>
  );
}
