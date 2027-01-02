import { PageHead } from "@/components/PageHead";
import { getTrackerGaps } from "@/lib/players/sessions";
import { gapMinutesByDay } from "@/components/GapMark";
import { Section } from "@/components/Section";
import Link from "next/link";
import { trackedSecondsOf } from "@/lib/players/playtime";
import { Fold } from "@/components/Fold";
import { pageTab, PageTabs, tabHref } from "@/components/PageTabs";
import { CalendarRange, ChartLine, Trophy } from "lucide-react";
import { Explain } from "@/components/Explain";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import type { Metadata } from "next";
import { loadTracker } from "@/lib/core/data";
import { getBiggestEvents, getBoardTotalsOverTime, getHistoryAll } from "@/lib/stats/totals";
import { getSeries, type SeriesMetric } from "@/lib/stats/series";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PickBand } from "@/components/PickBand";
import type { PlayerState, TrackerState } from "@/lib/core/types";
import { boardValue, dateTime, duration, num } from "@/lib/ui/format";
import { type SparkPoint } from "@/lib/players/sparkSeries";
import { Chart, Record } from "@/components/StatCards";
import { dayKey } from "@/lib/core/days";
import { getAfkSeries } from "@/lib/players/afk";
import { getStatsExtras } from "@/lib/stats/statsExtras";
import { StatsExtras } from "@/app/statistik/StatsExtras";
import { BOARD_TONE, METRIC_TONE } from "@/lib/ui/statTone";
import { HowLink } from "@/components/HowLink";
import { graphHref } from "@/lib/stats/graphQuery";


export const metadata: Metadata = {
  title: "Statistik",
  description: "Craft Attack 14 in Zahlen: Spielzeit, Tode, Blöcke und Streams des ganzen Servers.",
};

const TABS = [
  { key: "rekorde", label: "Rekorde", icon: Trophy, hint: "Höchstwerte von Server und Spielern", anchors: ["rec-h", "rec-server", "rec-afk", "rec-stats"] },
  { key: "staffel", label: "Staffel", icon: CalendarRange, hint: "Die Staffel in Zahlen: Gewohnheiten, Gefahren, Treue", anchors: ["season-h", "treue", "verfuegbarkeit"] },
  { key: "verlaeufe", label: "Verläufe", icon: ChartLine, hint: "Kurven des Servers und aller Spieler zusammen", anchors: ["server-h", "counter-h"] },
] as const;

/** Graph-Einstellung der „pro Tag“-Charts: Zuwachs je Tag */
const DAILY = { modus: "zuwachs", raster: "1440" } as const;

const dayLabel = (day: string) => new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Berlin" }).format(new Date(`${day}T12:00:00+02:00`));
async function Stats(props: PageProps<"/statistik">) {
  const sp = await props.searchParams;
  // Alte Links auf den Graphen (/statistik?metric=…#graph) führen jetzt auf die eigene Graph-Seite
  if (typeof sp.metric === "string") {
    const q = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string"));
    redirect(`/graph?${q}`);
  }
  const { state, now } = await loadTracker();
  // Spieleransicht (?spieler=): Verläufe und Rekorde eines Spielers statt aller
  const known = Object.values(state.players).filter((p) => p.trackedSeconds > 0 || p.online);
  const pick = known.map((p) => ({ id: p.id, name: p.name, uuid: p.uuid, alias: p.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const chosen = typeof sp.spieler === "string" ? state.players[sp.spieler] : undefined;
  const pickNav = (
    <>
      <PlayerPickNav players={pick} value={chosen?.id ?? null} base={tabHref("/statistik", TABS, pageTab(TABS, sp.ansicht))} label="Spieler" />
      <PlayerMemory value={chosen?.id ?? null} known={known.map((p) => p.id)} />
    </>
  );
  if (chosen) return <PlayerStats p={chosen} now={now} picker={<PickBand>{pickNav}</PickBand>} />;
  const tab = pageTab(TABS, sp.ansicht);
  const first = await getHistoryAll().then((h) => h.points[0]?.at ?? state.startedAt);

  return (
    <>
      <PageHead eyebrow="Alles, was der Tracker je gemessen hat" title="Statistik">
        <p>
          Verläufe und Rekorde seit {dateTime(first)}.{" "}
          <Explain label="Was hier steht">
            Alles vom Server. Streams, Zuschauer, Subs und Einnahmen stehen auf der Seite <Link href="/twitch">Twitch</Link>. Einen Spieler wählen für seine Verläufe
            und Rekorde.
          </Explain>
        </p>
      </PageHead>
      <PickBand>
        {pickNav}
        <PageTabs path="/statistik" tabs={TABS} value={tab} />
      </PickBand>
      {tab === "rekorde" ? <Records state={state} now={now} /> : tab === "staffel" ? <Season since={first} /> : <Trends />}
    </>
  );
}

/** Reiter „Staffel“: Gewohnheiten, Gefahren und Treue */
async function Season({ since }: { since: string }) {
  const [extras, gapDays] = await Promise.all([getStatsExtras(), getTrackerGaps().then(gapMinutesByDay)]);
  // Tag-Nummer der Staffel: Tag 1 = erster Tag mit Daten
  const firstDay = extras.days[0]?.day ?? dayKey(Date.parse(since));
  const tagNr = (day: string) => Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${firstDay}T12:00:00Z`)) / 86400_000) + 1;
  return (
    <Section labelledBy="season-h" tone="paper">
      <Fold
        id="statistik.season-h"
        titleId="season-h"
        title={
          <>
            Die Staffel in Zahlen <Explain>Gewohnheiten, Gefahren und Treue – über alle Tage, die der Tracker gesehen hat.</Explain>
          </>
        }
      >
      <StatsExtras d={extras} tag={tagNr} gapDays={gapDays} />
      </Fold>
    </Section>
  );
}

/** Reiter „Rekorde“ */
async function Records({ state, now }: { state: TrackerState; now: number }) {
  const [extras, bigDiamonds, bigDistance, bigBlocks, bigMobs, bigDamage, bigTotems, bigFood] = await Promise.all([
    getStatsExtras(),
    getBiggestEvents("diamonds"),
    getBiggestEvents("distance"),
    getBiggestEvents("blocksBroken"),
    getBiggestEvents("mobsKilled"),
    getBiggestEvents("damageDealt"),
    getBiggestEvents("totemsUsed"),
    getBiggestEvents("foodEaten"),
  ]);
  const players = Object.values(state.players);
  const tracked = (p: (typeof players)[number]) => trackedSecondsOf(p, now);
  const top = <T,>(arr: T[], score: (x: T) => number) => arr.reduce<T | null>((best, x) => (best === null || score(x) > score(best) ? x : best), null);

  const longest = top(players.filter((p) => p.longestSession > 0), (p) => p.longestSession);
  const mostTracked = top(players, tracked);
  const mostSessions = top(players, (p) => p.sessions);
  const mostDeaths = top(players.filter((p) => p.stats.deaths !== undefined), (p) => p.stats.deaths ?? 0);
  const busiestDay = top(extras.days, (d) => d.playerHours);
  const mostAfk = extras.afk.perPlayer[0] ?? null;

  const who = (p: { id: string; name: string } | null) => (p ? { id: p.id, name: p.name } : null);
  return (
      <Section labelledBy="rec-h" tone="ink" tight>
        <h2 className="t-2" id="rec-h" style={{ marginBottom: 16 }}>
          Rekorde
        </h2>
        {/* Nach Art der Kennzahl gruppiert: jede Gruppe hat ihre Farbe (lib/ui/statTone.ts) */}
        <div className="records-groups">
          <section className="records-group" aria-labelledby="rec-server">
            <h3 className="eyebrow records-group__h" id="rec-server">
              Server & Spielzeit
            </h3>
            <dl className="grid records-grid">
              <Record label="Gleichzeitig online" tone={METRIC_TONE.onlineCount} value={state.records.peakOnline ? num(state.records.peakOnline.value) : "–"} when={state.records.peakOnline?.at} />
              <Record label="Aktivster Tag" tone={METRIC_TONE.tracked} value={busiestDay ? `${num(busiestDay.playerHours)} Spielerstunden` : "–"} whenLabel={busiestDay ? dayLabel(busiestDay.day) : null} />
              <Record label="Meiste Online-Zeit" tone={METRIC_TONE.tracked} value={mostTracked ? duration(tracked(mostTracked)) : "–"} who={who(mostTracked)} uuid={mostTracked?.uuid} />
              <Record label="Längste Session" tone={METRIC_TONE.tracked} value={longest ? duration(longest.longestSession) : "–"} who={who(longest)} uuid={longest?.uuid} />
              <Record label="Meiste Sessions" tone={METRIC_TONE.sessions} value={mostSessions ? num(mostSessions.sessions) : "–"} who={who(mostSessions)} uuid={mostSessions?.uuid} />
            </dl>
          </section>
          <section className="records-group" aria-labelledby="rec-afk">
            <h3 className="eyebrow records-group__h" id="rec-afk">
              AFK
            </h3>
            <dl className="grid records-grid">
              <Record label="Meiste AFK-Zeit" tone={METRIC_TONE.afkSeconds} value={mostAfk ? duration(mostAfk.seconds) : "–"} who={mostAfk ? { id: mostAfk.id, name: mostAfk.name } : null} uuid={mostAfk?.uuid} />
              <Record label="Längste AFK-Phase" tone={METRIC_TONE.afkSeconds} value={extras.afk.longest ? duration(extras.afk.longest.seconds) : "–"} who={extras.afk.longest ? { id: extras.afk.longest.id, name: extras.afk.longest.name } : null} uuid={extras.afk.longest?.uuid} when={extras.afk.longest?.from} />
            </dl>
          </section>
          <section className="records-group" aria-labelledby="rec-stats">
            <h3 className="eyebrow records-group__h" id="rec-stats">
              Spielstatistik
            </h3>
            <dl className="grid records-grid">
              <Record label="Größte Diabank-Einzahlung" tone={BOARD_TONE.diamonds} value={bigDiamonds[0]?.delta ? num(bigDiamonds[0].delta) : "–"} who={bigDiamonds[0]?.player ? { id: bigDiamonds[0].player, name: bigDiamonds[0].playerName ?? bigDiamonds[0].player } : null} uuid={bigDiamonds[0]?.uuid} when={bigDiamonds[0]?.at} />
              <Record label="Meiste Tode" tone={BOARD_TONE.deaths} value={mostDeaths ? num(mostDeaths.stats.deaths ?? 0) : "–"} who={who(mostDeaths)} uuid={mostDeaths?.uuid} />
              <Record label="Größter Abriss am Stück" tone={BOARD_TONE.blocksBroken} value={bigBlocks[0]?.delta ? `${num(bigBlocks[0].delta)} Blöcke` : "–"} who={bigBlocks[0]?.player ? { id: bigBlocks[0].player, name: bigBlocks[0].playerName ?? bigBlocks[0].player } : null} uuid={bigBlocks[0]?.uuid} when={bigBlocks[0]?.at} />
              <Record label="Größte Mob-Schlacht am Stück" tone={BOARD_TONE.mobsKilled} value={bigMobs[0]?.delta ? `${num(bigMobs[0].delta)} Mobs` : "–"} who={bigMobs[0]?.player ? { id: bigMobs[0].player, name: bigMobs[0].playerName ?? bigMobs[0].player } : null} uuid={bigMobs[0]?.uuid} when={bigMobs[0]?.at} />
              <Record label="Weitester Marsch am Stück" tone={BOARD_TONE.distance} value={bigDistance[0]?.delta ? boardValue("distance", bigDistance[0].delta) : "–"} who={bigDistance[0]?.player ? { id: bigDistance[0].player, name: bigDistance[0].playerName ?? bigDistance[0].player } : null} uuid={bigDistance[0]?.uuid} when={bigDistance[0]?.at} />
              <Record label="Meiste Totems am Stück" tone={BOARD_TONE.totemsUsed} value={bigTotems[0]?.delta ? `${num(bigTotems[0].delta)} Totems` : "–"} who={bigTotems[0]?.player ? { id: bigTotems[0].player, name: bigTotems[0].playerName ?? bigTotems[0].player } : null} uuid={bigTotems[0]?.uuid} when={bigTotems[0]?.at} />
              <Record label="Größter Schaden am Stück" tone={BOARD_TONE.damageDealt} value={bigDamage[0]?.delta ? boardValue("damageDealt", bigDamage[0].delta) : "–"} who={bigDamage[0]?.player ? { id: bigDamage[0].player, name: bigDamage[0].playerName ?? bigDamage[0].player } : null} uuid={bigDamage[0]?.uuid} when={bigDamage[0]?.at} />
              <Record label="Meistes Essen am Stück" tone={BOARD_TONE.foodEaten} value={bigFood[0]?.delta ? `${num(bigFood[0].delta)} Essen` : "–"} who={bigFood[0]?.player ? { id: bigFood[0].player, name: bigFood[0].playerName ?? bigFood[0].player } : null} uuid={bigFood[0]?.uuid} when={bigFood[0]?.at} />
            </dl>
          </section>
        </div>
        <HowLink section="zeitstrahl">Wie Rekorde entstehen</HowLink>
      </Section>
  );
}

/** Reiter „Verläufe“: der Server und alle Spieler zusammen */
async function Trends() {
  const [extras, hist, totals] = await Promise.all([getStatsExtras(), getHistoryAll(), getBoardTotalsOverTime()]);
  const h = hist.points;
  const series = (k: keyof (typeof h)[number]) => h.map((p) => ({ at: p.at, v: Number(p[k]) }));
  const t = totals.points;
  const tseries = (k: Exclude<keyof (typeof t)[number], "at">) => t.map((p) => ({ at: p.at, v: p[k] }));
  const playPoints: SparkPoint[] = extras.days.map((d) => ({ at: `${d.day}T12:00:00+02:00`, v: Math.round(d.playerHours * 3600) }));
  const afkPoints: SparkPoint[] = extras.days.map((d) => ({ at: `${d.day}T12:00:00+02:00`, v: Math.round(d.afkHours * 3600) }));

  return (
    <>
      <Section labelledBy="server-h" tone="paper">
        <Fold id="statistik.server-h" titleId="server-h" title="Server" aside={<p className="muted num">{num(h.length)} Punkte · {hist.bucketMinutes} Min je Punkt</p>}>
        <div className="grid charts__grid" style={{ "--min": "320px" } as React.CSSProperties}>
          <Chart label="Spieler online" href={graphHref("onlineCount")} tone={METRIC_TONE.onlineCount} points={series("onlineCount")} />
          <Chart label="Spielzeit gesamt" href={graphHref("playtimeSeconds")} tone={BOARD_TONE.playtimeSeconds} points={series("playtimeSeconds")} kind="playtimeSeconds" step sub="Top 10 der API" />
          <Chart label="Spielzeit pro Tag" href={graphHref("playtimeSeconds", [], "alle", DAILY)} tone={METRIC_TONE.tracked} points={playPoints} kind="playtimeSeconds" step sub="alle Spieler, laut Tracker" tracked={false} />
          <Chart label="AFK pro Tag" href={graphHref("afkSeconds", [], "alle", DAILY)} tone={METRIC_TONE.afkSeconds} points={afkPoints} kind="playtimeSeconds" step sub="Teil der Spielzeit" tracked={false} />
          <Chart label="Tode gesamt" href={graphHref("deaths")} tone={BOARD_TONE.deaths} points={series("deaths")} step />
        </div>
        </Fold>
      </Section>

      <Section labelledBy="counter-h" tone="paper" style={{ paddingTop: 0 }}>
        <Fold id="statistik.counter-h" titleId="counter-h" title="Alle Spieler zusammen" aside={<p className="muted num">{num(t.length)} Punkte · {totals.bucketMinutes} Min je Punkt</p>}>
        <div className="grid charts__grid" style={{ "--min": "320px" } as React.CSSProperties}>
          <Chart label="Diabank" href={graphHref("diamonds")} tone={BOARD_TONE.diamonds} points={tseries("diamonds")} step />
          <Chart label="Abgebaute Blöcke" href={graphHref("blocksBroken")} tone={BOARD_TONE.blocksBroken} points={tseries("blocksBroken")} step />
          <Chart label="Erledigte Mobs" href={graphHref("mobsKilled")} tone={BOARD_TONE.mobsKilled} points={tseries("mobsKilled")} step />
          <Chart label="Gelaufene Strecke" href={graphHref("distance")} tone={BOARD_TONE.distance} points={tseries("distance")} kind="distance" step />
          <Chart label="Schaden" href={graphHref("damageDealt")} tone={BOARD_TONE.damageDealt} points={tseries("damageDealt")} kind="damageDealt" step sub="Ausgeteilter Schaden in Herzen" />
          <Chart label="Totems benutzt" href={graphHref("totemsUsed")} tone={BOARD_TONE.totemsUsed} points={tseries("totemsUsed")} step />
          <Chart label="Essen gegessen" href={graphHref("foodEaten")} tone={BOARD_TONE.foodEaten} points={tseries("foodEaten")} step />
        </div>
        <HowLink section="zeitstrahl" />
        </Fold>
      </Section>
    </>
  );
}

/** Kennzahlen je Spieler in der Spieleransicht: Graph-Kennzahl, Titel, Format */
const PLAYER_CHARTS: { k: SeriesMetric; label: string; kind?: "playtimeSeconds" | "distance" | "damageDealt"; tone: string }[] = [
  { k: "playtimeSeconds", label: "Spielzeit", kind: "playtimeSeconds", tone: BOARD_TONE.playtimeSeconds },
  { k: "afkSeconds", label: "AFK-Zeit", kind: "playtimeSeconds", tone: METRIC_TONE.afkSeconds },
  { k: "deaths", label: "Tode", tone: BOARD_TONE.deaths },
  { k: "diamonds", label: "Diabank", tone: BOARD_TONE.diamonds },
  { k: "blocksBroken", label: "Abgebaute Blöcke", tone: BOARD_TONE.blocksBroken },
  { k: "mobsKilled", label: "Erledigte Mobs", tone: BOARD_TONE.mobsKilled },
  { k: "distance", label: "Gelaufene Strecke", kind: "distance", tone: BOARD_TONE.distance },
  { k: "damageDealt", label: "Schaden", kind: "damageDealt", tone: BOARD_TONE.damageDealt },
  { k: "totemsUsed", label: "Totems benutzt", tone: BOARD_TONE.totemsUsed },
  { k: "foodEaten", label: "Essen gegessen", tone: BOARD_TONE.foodEaten },
];
const BIGGEST: { type: "diamonds" | "blocksBroken" | "mobsKilled" | "distance" | "totemsUsed" | "damageDealt" | "foodEaten"; label: string; unit: (v: number) => string; tone: string }[] = [
  { type: "diamonds", label: "Größte Diabank-Einzahlung", unit: (v) => num(v), tone: BOARD_TONE.diamonds },
  { type: "blocksBroken", label: "Größter Abriss am Stück", unit: (v) => `${num(v)} Blöcke`, tone: BOARD_TONE.blocksBroken },
  { type: "mobsKilled", label: "Größte Mob-Schlacht am Stück", unit: (v) => `${num(v)} Mobs`, tone: BOARD_TONE.mobsKilled },
  { type: "distance", label: "Weitester Marsch am Stück", unit: (v) => boardValue("distance", v), tone: BOARD_TONE.distance },
  { type: "totemsUsed", label: "Meiste Totems am Stück", unit: (v) => `${num(v)} Totems`, tone: BOARD_TONE.totemsUsed },
  { type: "damageDealt", label: "Größter Schaden am Stück", unit: (v) => boardValue("damageDealt", v), tone: BOARD_TONE.damageDealt },
  { type: "foodEaten", label: "Meistes Essen am Stück", unit: (v) => `${num(v)} Essen`, tone: BOARD_TONE.foodEaten },
];

/** Spieleransicht: dieselben Verläufe und Rekorde wie für alle, nur für einen Spieler */
async function PlayerStats({ p, now, picker }: { p: PlayerState; now: number; picker: React.ReactNode }) {
  const ids = [p.id];
  const [lines, bigs] = await Promise.all([
    Promise.all(
      PLAYER_CHARTS.map((c) =>
        // AFK kommt aus den AFK-Phasen, nicht aus einer Spalte
        c.k === "afkSeconds"
          ? getAfkSeries({ players: ids, from: null, to: now, bucketMinutes: null, mode: "wert" })
          : getSeries({ metric: c.k, players: ids, from: null, to: now, bucketMinutes: null, mode: "wert" }),
      ),
    ),
    Promise.all(BIGGEST.map((b) => getBiggestEvents(b.type, 1, p.id))),
  ]);
  const tracked = trackedSecondsOf(p, now);
  const me = { id: p.id, name: p.name };
  const q = encodeURIComponent(p.id);
  return (
    <>
      <PageHead eyebrow={<><Link href="/statistik?spieler=">Statistik</Link> · Spieler</>} title={<>{p.name} auf dem Server</>}>
        <p>
          Verläufe und Rekorde · <Link href={`/spieler/${q}?teil=server`}>Profil</Link> · <Link href="/bestenlisten">Bestenlisten</Link> ·{" "}
          <Link href={`/zeitstrahl?spieler=${q}`}>Zeitstrahl</Link>
        </p>
      </PageHead>
      {picker}

      <Section labelledBy="prec-h" tone="ink" tight>
        <h2 className="t-2" id="prec-h" style={{ marginBottom: 16 }}>
          Rekorde von {p.name}
        </h2>
        <dl className="grid records-grid">
          <Record label="Online-Zeit" tone={METRIC_TONE.tracked} value={tracked > 0 ? duration(tracked) : "–"} who={me} uuid={p.uuid} />
          <Record label="Längste Session" tone={METRIC_TONE.tracked} value={p.longestSession > 0 ? duration(p.longestSession) : "–"} who={me} uuid={p.uuid} />
          <Record label="Sessions" tone={METRIC_TONE.sessions} value={num(p.sessions)} who={me} uuid={p.uuid} />
          <Record label="Tode" tone={BOARD_TONE.deaths} value={p.stats.deaths !== undefined ? num(p.stats.deaths) : "–"} who={me} uuid={p.uuid} />
          {BIGGEST.map((b, i) => {
            const e = bigs[i][0];
            return <Record key={b.type} label={b.label} tone={b.tone} value={e?.delta ? b.unit(e.delta) : "–"} who={e ? me : null} uuid={p.uuid} when={e?.at} />;
          })}
        </dl>
      </Section>

      <Section id="pchart-h" title="Verläufe" tone="paper">
        <div className="grid charts__grid" style={{ "--min": "320px", marginTop: 16 } as React.CSSProperties}>
          {PLAYER_CHARTS.map((c, i) => (
            <Chart key={c.k} label={c.label} href={graphHref(c.k, ids)} tone={c.tone} points={lines[i].series[0]?.points ?? []} kind={c.kind} step />
          ))}
        </div>
      </Section>
    </>
  );
}

/** Öffnet sofort mit Überschrift und Platzhaltern; die Daten werden nachgestreamt. */
export default function Page(props: PageProps<"/statistik">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Alles, was der Tracker je gemessen hat" title="Statistik" />}>
      <Stats {...props} />
    </Suspense>
  );
}
