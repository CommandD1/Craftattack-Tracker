import { playerHref } from "@/lib/ui/playerHref";
import { SinceVisit } from "@/components/SinceVisit";
import { Fig } from "@/components/Fig";
import { Section } from "@/components/Section";
import { connection } from "next/server";
import { trackedSecondsOf } from "@/lib/players/playtime";
import { Fold } from "@/components/Fold";
import { Explain } from "@/components/Explain";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import { craftFilter, loadTracker } from "@/lib/core/data";
import { getTwitchSubscriptionBoard } from "@/lib/twitch/supportStore";
import { BOARD_KEYS, type BoardKey } from "@/lib/core/types";
import { num } from "@/lib/ui/format";
import { StatusLine } from "@/app/_start/StatusLine";
import { EventFeed } from "@/components/EventFeed";
import { BOARD_ICON, Icon } from "@/components/Icons";
import { HeadWall, type WallPlayer } from "@/app/_start/HeadWall";
import "@/app/_start/start.css";
import { getFeedFilter } from "@/lib/events/feedThresholds";
import { getTopClips } from "@/lib/twitch/clips";
import { getBoardRows, type BoardRow } from "@/lib/stats/boardRows";
import { boardHref } from "@/lib/stats/leaderboards";
import { ClipGrid } from "@/components/ClipGrid";
import { BOARD_STYLE } from "@/lib/stats/boards";
import { BOARD_TONE, METRIC_TONE } from "@/lib/ui/statTone";
import { Head } from "@/components/Head";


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
  const [subscriptionBoard, boardRows] = await Promise.all([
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
  // Von hinten suchen, bis 8 gefunden sind (nicht alle Ereignisse der Staffel filtern)
  const recent: typeof events = [];
  for (let i = events.length - 1; i >= 0 && recent.length < 8; i--) if (isShown(events[i]) && inCa(events[i])) recent.push(events[i]);
  // Vom Tracker selbst gemessene Online-Zeit – für alle Spieler, nicht nur die Top 10 der API
  const trackedTime = Object.values(state.players)
    .map((p) => ({
      ...p,
      seconds: trackedSecondsOf(p, now),
    }))
    .filter((p) => p.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 10);

  // Alle Spieler als Köpfe: online zuerst, sonst nach Spielzeit
  const wall: WallPlayer[] = Object.values(state.players)
    .map((p) => ({ p, t: trackedSecondsOf(p, now) }))
    .sort((a, b) => Number(b.p.online) - Number(a.p.online) || b.t - a.t)
    .map(({ p }) => ({ id: p.id, name: p.name, uuid: p.uuid, online: p.online, alias: p.twitchLogin ?? null }));
  return { state, s, liveList, viewers, now, recent, isShown, boardRows, subscriptionBoard, trackedTime, wall };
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

      <AlleSpieler v={v} />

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
    <section className="block page-head st-head" data-tone="diamond">
      <div className="wrap st-head__wrap">
        <h1 className="st-head__logo">
          <img src="/img/ca14-wordmark-480.webp" alt="CraftAttack 14" width={480} height={322} fetchPriority="high" decoding="async" />
        </h1>
        <div className="st-head__text">
          <p className="eyebrow">Inoffizieller Tracker</p>
          <p className="st-head__lead">
            Wer ist drauf, wer streamt, wer stirbt.{" "}
            <Explain label="Wie das funktioniert">Der Tracker merkt sich jede Änderung der offiziellen Stats und macht daraus eine Chronik.</Explain>
          </p>
          <p>
            <Link className="btn btn--small" data-tone="white" href="/rueckblick">
              Staffel-Rückblick →
            </Link>
          </p>
          <StatusLine state={state} />
          <SinceVisit />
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
        <Fig href="/ereignisse?t=death" tone={BOARD_TONE.deaths} label="Tode">{s ? num(s.totals.deaths) : "–"}</Fig>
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

/** Alle Spieler als Köpfe mit Suche */
function AlleSpieler({ v }: { v: DashboardView }) {
  return (
    <Section labelledBy="wall-h" tone="white" tight>
      <h2 className="t-2" id="wall-h">
        Spieler <span className="num muted">{v.wall.length}</span>
      </h2>
      <HeadWall players={v.wall} />
    </Section>
  );
}

/** Die letzten Ereignisse */
function ZuletztPassiert({ v }: { v: DashboardView }) {
  const { recent, isShown } = v;
  return (
    <Section labelledBy="feed-h" tone="paper">
      <Fold
        id="start.feed"
        titleId="feed-h"
        title="Zuletzt passiert"
        aside={
          <Link className="btn btn--small" data-tone="white" href="/ereignisse">
            Alle
          </Link>
        }
      >
        <EventFeed events={recent} isShown={isShown} />
      </Fold>
    </Section>
  );
}

/** Kurzer Wert für die Top 3: Stunden, km, sonst Tausender als „k“ */
function short(k: string, v: number) {
  if (k === "playtimeSeconds") return `${num(Math.round(v / 3600))} h`;
  if (k === "distance") return `${num(Math.round(v / 1000))} km`;
  if (k === "damageDealt") v = v / 2;
  return v >= 10_000 ? `${num(Math.round(v / 1000))}k` : num(Math.round(v));
}

/** Top 3 aller Listen, je Liste eine Zeile */
function Listen({ v }: { v: DashboardView }) {
  const { boardRows, subscriptionBoard, trackedTime } = v;
  type Row = { key: string; tone?: string; icon: keyof typeof Icon; title: string; href: string; top: { id: string; name: string; uuid?: string; value: React.ReactNode }[] };
  const rows: Row[] = [
    ...BOARD_KEYS.map((k) => ({
      key: k,
      tone: BOARD_STYLE[k].tone,
      icon: BOARD_ICON[k],
      title: BOARD_STYLE[k].title,
      href: boardHref(k),
      top: (boardRows[k] ?? []).slice(0, 3).map((e) => ({ id: e.id, name: e.name, uuid: e.uuid, value: short(k, e.value) })),
    })),
    { key: "subs", tone: METRIC_TONE.twitchSubs, icon: "gift", title: "Sub-Stars", href: boardHref("twitchSubs"), top: subscriptionBoard.slice(0, 3).map((e) => ({ id: e.id, name: e.name, uuid: e.uuid, value: short("", e.value) })) },
    { key: "tracked", tone: METRIC_TONE.tracked, icon: "users", title: "Dauergäste", href: boardHref("tracked"), top: trackedTime.slice(0, 3).map((p) => ({ id: p.id, name: p.name, uuid: p.uuid, value: short("playtimeSeconds", p.seconds) })) },
  ];
  return (
    <Section labelledBy="boards-h" tone="paper" style={{ paddingTop: 0 }}>
      <Fold
        id="start.boards"
        titleId="boards-h"
        title="Bestenlisten"
        aside={
          <Link className="btn btn--small" data-tone="white" href="/bestenlisten">
            Alle
          </Link>
        }
      >
        <ul className="st-pod">
          {rows.map((r) => {
            const I = Icon[r.icon];
            return (
              <li key={r.key} className="st-pod__row" data-tone={r.tone}>
                <Link href={r.href} className="st-pod__title">
                  <I aria-hidden="true" /> {r.title}
                </Link>
                <ol className="st-pod__top">
                  {r.top.map((p, i) => (
                    <li key={p.id}>
                      <Link href={playerHref(p.id)} prefetch={false}>
                        <span className="st-pod__rank num">{i + 1}</span>
                        <Head id={p.id} uuid={p.uuid} name={p.name} size={24} />
                        <span className="num">{p.value}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </li>
            );
          })}
        </ul>
      </Fold>
    </Section>
  );
}

/** Meistgesehene Clips der letzten 24 Stunden (fehlen welche, die der letzten Woche) */
async function TopClips() {
  await connection();
  let clips = await getTopClips({ hours: 24, limit: 4, perPlayer: 1 });
  let range = "der letzten 24 Stunden";
  if (clips.length < 4) {
    clips = await getTopClips({ hours: 7 * 24, limit: 4, perPlayer: 1 });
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
            Top-Clips <Explain>Die meistgesehenen Clips {range}, höchstens einer je Kanal.</Explain>
          </>
        }
        aside={
          <Link className="btn btn--small" data-tone="white" href="/ereignisse?t=clip">
            Alle
          </Link>
        }
      >
        <ClipGrid clips={clips} />
      </Fold>
    </Section>
  );
}
