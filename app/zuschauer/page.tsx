import { SegLinks } from "@/components/Seg";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { dayShortFmt, timeFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { PlayerMemory } from "@/components/PlayerMemory";
import { cache, Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { PageSkeleton } from "@/components/Skeletons";
import { Explain } from "@/components/Explain";
import { Filter, MousePointerClick, UserRound } from "lucide-react";
import { DataAge } from "@/components/DataAge";
import { Fold } from "@/components/Fold";
import { ShowMore } from "@/components/ShowMore";
import { PlayerSearch } from "@/components/PlayerSearch";
import { DayPicker } from "@/components/DayPicker";
import { DayStackChart, RetentionChart, SeasonChart, StreamerDayChart, type ViewBand, type ViewMarker } from "@/components/ViewerCharts";
import { FlowList, HourlyChart, MethodNote, PairTable, RampChart, SourceTable, StartTable, pct, type Names } from "@/app/zuschauer/ViewerFlow";
import { loadTracker } from "@/lib/core/data";
import { dayBounds, getDays, getDayStack, getFlows, getPlayerDay, getStreamerSeason, getStreamers, type ChartMarker, type FlowAnalysis } from "@/lib/viewers/viewerMigration";
import { num } from "@/lib/ui/format";
import { getTrackerGaps } from "@/lib/players/sessions";
import { offlineZeros, type DataGap } from "@/lib/ui/dataGaps";
import { CA_DEFAULT, caModeOf, caParam, type CaMode } from "@/lib/players/onlineSpans";
import { CaFilter } from "@/components/CaFilter";

export const metadata: Metadata = {
  title: "Zuschauer",
  description: "Wohin Zuschauer gehen, wenn CraftAttack-Streamer aufhören, einbrechen oder raiden, und ob sie bleiben.",
};

const signed = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0, signDisplay: "exceptZero" });

const VIEWS = [
  { key: "tag", label: "Tag" },
  { key: "staffel", label: "Staffel" },
  { key: "streamer", label: "Streamer" },
] as const;
type View = (typeof VIEWS)[number]["key"];

/** Kleine Ereignisse erst auf Wunsch */
const MIN_POOL_SHOWN = 150;

export default function Page(props: PageProps<"/zuschauer">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Twitch" title="Zuschauer" tone="ender" />}>
      <Viewers searchParams={props.searchParams} />
    </Suspense>
  );
}

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Auswahl „nur CraftAttack“ dieser Anfrage, damit jeder Link auf der Seite sie behält */
const caOfRequest = cache((): { mode: CaMode } => ({ mode: CA_DEFAULT }));

function href(params: Record<string, string | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const ca = caOfRequest().mode;
  if (caParam(ca)) q.set("ca", caParam(ca));
  const s = q.toString();
  return s ? `/zuschauer?${s}` : "/zuschauer";
}

async function Viewers({ searchParams }: { searchParams: PageProps<"/zuschauer">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const view: View = VIEWS.some((v) => v.key === sp.ansicht) ? (sp.ansicht as View) : "tag";
  const ca = caModeOf(sp);
  caOfRequest().mode = ca;
  const [{ state }, flows] = await Promise.all([loadTracker(), getFlows(ca)]);
  const names: Names = Object.fromEntries(Object.values(state.players).map((p) => [p.id, { name: p.name, uuid: p.uuid }]));
  const streamerHref = (id: string) => href({ ansicht: "streamer", spieler: id });

  return (
    <>
      <PageHead eyebrow="Twitch" title="Zuschauer">
        <p>
          Wohin Zuschauer nach Ende, Einbruch oder Raid gehen <MethodNote />{" "}
          <DataAge at={flows.computedAt} prefix="Auswertung" hint="wird alle 10 Minuten im Hintergrund neu berechnet" />
        </p>
        <CaFilter path="/zuschauer" sp={sp} mode={ca} />
        {ca !== "alle" && (
          <p className="muted">
            <Filter size={14} aria-hidden style={{ verticalAlign: -2 }} /> Filter aktiv{" "}
            <Explain label="Was der Filter ändert">
              Mit Filter zeigt der Tagesgraph nur Streamer, die an dem Tag auf CraftAttack online waren, und die Streamer-Ansicht nur Tage, an denen der Streamer
              auf CraftAttack live war (live und gleichzeitig online). „Einer“ und „Beide“ unterscheiden sich nur bei den Wanderungen.
            </Explain>
          </p>
        )}
      </PageHead>

      <Section tone="paper" className="mig" wrap="stack">
        <SegLinks label="Ansicht" caption="Ansicht" items={VIEWS} value={view} href={(k) => href({ ansicht: k === "tag" ? undefined : k })} />
        {view === "tag" && <DayView flows={flows} names={names} day={str(sp.tag)} all={sp.alle === "1"} />}
        {view === "staffel" && <SeasonView flows={flows} names={names} streamerHref={streamerHref} />}
        {view === "streamer" && <StreamerView flows={flows} names={names} id={str(sp.spieler)} day={str(sp.tag)} streamerHref={streamerHref} />}
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ Tag */

/** Tagesauswahl: `days` wie von getDays (neuester zuerst) */
function DayNav({ days, current, mk }: { days: string[]; current: string; mk: (d: string) => string }) {
  return (
    <div className="vf__daypick">
      <DayPicker hrefs={Object.fromEntries(days.map((d) => [d, mk(d)]))} day={current} />
    </div>
  );
}

async function DayView({ flows, names, day: wanted, all }: { flows: FlowAnalysis; names: Names; day?: string; all: boolean }) {
  const days = await getDays();
  const d = wanted && days.includes(wanted) ? wanted : days[0];
  if (!d) return <p className="muted">Keine Zuschauerdaten.</p>;
  const [a, b] = dayBounds(d);
  const stack = await getDayStack(d, caOfRequest().mode !== "alle");
  const series = stack.series.map((s) => ({ id: s.id, name: s.id ? (names[s.id]?.name ?? s.id) : "Andere", values: s.values }));
  const events = flows.events.filter((e) => e.at >= a && e.at < b);
  const free = events.filter((e) => e.kind === "ende" || e.kind === "einbruch");
  const pool = free.reduce((s, e) => s + e.pool, 0);
  const found = free.reduce((s, e) => s + e.found, 0);
  const starts = events.filter((e) => e.kind === "start");
  const startIn = starts.reduce((s, e) => s + e.pool, 0);
  const startFrom = starts.reduce((s, e) => s + e.found, 0);
  const raids = events.filter((e) => e.kind === "raid");
  const raidArrived = raids.reduce((s, e) => s + (e.shares.find((x) => x.to === e.raidTo)?.viewers ?? 0), 0);
  const shown = all ? events : events.filter((e) => e.pool >= MIN_POOL_SHOWN);
  const mk = (day: string) => href({ tag: day === days[0] ? undefined : day });
  return (
    <>
      <DayNav days={days} current={d} mk={mk} />
      <dl className="grid st-figs st-figs--6">
        <Fig href="#vf-tag" tone="white" label="Frei geworden" hint="Zuschauer, die durch Stream-Enden und Einbrüche frei wurden (ohne Raids)">{num(pool)}</Fig>
        <Fig href="#vf-tag" tone="white" label="Wiedergefunden" hint="Davon bei anderen erfassten CraftAttack-Streams wieder aufgetaucht">{pool ? pct(found / pool) : "–"}</Fig>
        <Fig href="#vf-tag" tone="white" label="Raids">{num(raids.length)}</Fig>
        <Fig href="#vf-tag" tone="white" label="Per Raid angekommen" hint="Laut Zuschauerzahl beim Ziel angekommen">{num(raidArrived)}</Fig>
        <Fig href="#vf-tag" tone="white" label="Starts">{num(starts.length)}</Fig>
        <Fig href={`${href({ ansicht: "staffel" })}#vf-starts`} tone="white" label="Start-Zuschauer von CA" hint="Anteil des Anlaufs (Zuschauer nach 30 Min), der laufenden CraftAttack-Streams über das Übliche hinaus fehlte">{startIn ? pct(startFrom / startIn) : "–"}</Fig>
      </dl>
      <div className="box" data-tone="white">
        <DayStackChart times={stack.times} covered={stack.covered} series={series} />
      </div>
      <Fold
        id="zuschauer.tag"
        titleId="vf-tag"
        title="Was passiert ist"
        aside={
          events.length > shown.length || all ? (
            <Link className="btn btn--small" data-tone="white" href={href({ tag: d === days[0] ? undefined : d, alle: all ? undefined : "1" })} scroll={false}>
              {all ? `Nur ab ${MIN_POOL_SHOWN} Zuschauern` : `Alle ${events.length} zeigen`}
            </Link>
          ) : undefined
        }
      >
        {shown.length ? (
          <ShowMore height={1400}>
            <FlowList events={shown} names={names} />
          </ShowMore>
        ) : (
          <p className="muted">An diesem Tag ist nichts Größeres passiert.</p>
        )}
      </Fold>
    </>
  );
}

/* ------------------------------------------------------------------ Staffel */

function SeasonView({ flows, names, streamerHref }: { flows: FlowAnalysis; names: Names; streamerHref: (id: string) => string }) {
  const free = flows.events.filter((e) => e.kind === "ende" || e.kind === "einbruch");
  const starts = flows.events.filter((e) => e.kind === "start");
  const startShare = starts.reduce((s, e) => s + e.found, 0) / Math.max(1, starts.reduce((s, e) => s + e.pool, 0));
  const pool = free.reduce((s, e) => s + e.pool, 0);
  const found = free.reduce((s, e) => s + e.found, 0);
  const rr = flows.raidRetention;
  const at = (m: number) => rr.curve[m]?.median ?? 0;
  const day = (h: (typeof flows.hourly)[number][]) => {
    const p = h.reduce((s, x) => s + x.pool, 0);
    return p ? h.reduce((s, x) => s + x.found, 0) / p : 0;
  };
  return (
    <>
      <dl className="grid st-figs st-figs--6">
        <Fig href="#vf-quellen" tone="white" label="Stream-Enden">{num(flows.events.filter((e) => e.kind === "ende").length)}</Fig>
        <Fig href="#vf-quellen" tone="white" label="Einbrüche" hint="Deutlich mehr verloren als üblich, ohne gleich wieder zurückzukommen">{num(flows.events.filter((e) => e.kind === "einbruch").length)}</Fig>
        <Fig href="#vf-raids" tone="white" label="Raids">{num(flows.events.filter((e) => e.kind === "raid").length)}</Fig>
        <Fig href="#vf-quellen" tone="white" label="Wiedergefunden" hint="Anteil der frei gewordenen Zuschauer (ohne Raids), der bei anderen erfassten Streams auftaucht">{pool ? pct(found / pool) : "–"}</Fig>
        <Fig href="#vf-raids" tone="white" label="Raid bleibt 30 Min" hint="Median der Raids: nach 30 Min noch beim Ziel">{pct(at(30))}</Fig>
        <Fig href="#vf-starts" tone="white" label="Start von CA" hint="Anteil des Anlaufs neuer Streams, der laufenden CraftAttack-Streams fehlte">{pct(startShare)}</Fig>
        <Fig tone="white" label="Chat-Wechsel" hint="Wechsel von Chat-Schreibern zwischen erfassten Kanälen (live seit 3. Nov., davor aus den VOD-Chats nachgetragen, soweit VODs vorhanden)">{num(flows.chatMovesTotal)}</Fig>
      </dl>

      <div className="vf__two">
        <div className="box" data-tone="white">
          <h2 className="t-3">
            Wiedergefunden nach Uhrzeit{" "}
            <Explain>
              Wer abends um 21 Uhr frei wird, schaut oft weiter ({pct(day(flows.hourly.slice(18, 23)))} tauchen bei anderen CraftAttack-Streams auf), nachts
              gehen die meisten schlafen ({pct(day(flows.hourly.slice(1, 6)))} zwischen 1 und 6 Uhr). Der Rest ist offline oder bei Streams, die hier nicht
              erfasst sind. Diese Werte sind das „Übliche“, mit dem jedes einzelne Ende verglichen wird.
            </Explain>
          </h2>
          <HourlyChart hourly={flows.hourly} />
        </div>
        <div className="box" data-tone="white">
          <h2 className="t-3">
            Anlauf nach dem Start{" "}
            <Explain>
              Ohne besonderes Ereignis wächst jeder Stream nach dem Start: nach 15 Min ist er im Median bei {pct(flows.rampUp.find((p) => p.age === 15)?.median ?? 0)} des
              Stands nach 2 Std, nach 1 Std bei {pct(flows.rampUp.find((p) => p.age === 60)?.median ?? 0)}. Dieser Anstieg zählt nicht als Wanderung.
            </Explain>
          </h2>
          <RampChart all={flows.rampUp} compact />
        </div>
      </div>

      <Fold id="zuschauer.quellen" titleId="vf-quellen" title="Wer Zuschauer abgibt und wohin">
        <div className="box" data-tone="white">
          <ShowMore height={900}>
            <SourceTable rows={flows.sources.filter((s) => s.pool >= 1000)} names={names} streamerHref={streamerHref} />
          </ShowMore>
        </div>
      </Fold>

      <Fold id="zuschauer.starts" titleId="vf-starts" title="Wer beim Start anderen Zuschauer abzieht">
        <div className="vf__two">
          <div className="box" data-tone="white">
            <h3 className="t-3">
              Von CraftAttack-Streams, nach Uhrzeit{" "}
              <Explain>
                Geht ein Stream live, wächst er zuerst von selbst (Anlauf). Fehlt laufenden Streams in den 30 Minuten danach mehr als sonst um diese Zeit,
                ist das der Teil, der zum neuen Stream ging. Abends ist das deutlich mehr als morgens, wenn kaum andere laufen.
              </Explain>
            </h3>
            <HourlyChart hourly={flows.hourlyStart} tone="mig__c3" />
          </div>
          <div className="box" data-tone="white">
            <ShowMore height={520}>
              <StartTable rows={flows.starts.filter((x) => x.inflow >= 1000)} names={names} streamerHref={streamerHref} />
            </ShowMore>
          </div>
        </div>
      </Fold>

      <Fold id="zuschauer.raids" titleId="vf-raids" title="Wie viele Raid-Zuschauer bleiben">
        <div className="box" data-tone="white">
          <dl className="grid st-figs">
            <Fig href="/raids" tone="white" label="Raids" hint="Raids ab 50 Zuschauern">{num(rr.raids.length)}</Fig>
            <Fig tone="white" label="kommen an" hint="Anteil der Raid-Zuschauer, die beim Ziel ankommen (Median)">{pct(rr.arrived)}</Fig>
            <Fig tone="white" label="nach 10 Min" hint="Noch beim Ziel nach 10 Minuten">{pct(at(10))}</Fig>
            <Fig tone="white" label="nach 60 Min" hint="Noch beim Ziel nach 60 Minuten">{pct(at(60))}</Fig>
          </dl>
          <p className="muted">
            <Explain label="Wie gemessen">
              Gemessen am Ziel: Stand vorher gegen den Stand je Minute danach, abzüglich des Trends, den das Ziel vorher hatte. Nur Raids, bei denen das Ziel
              durchgehend live war und keinen weiteren Raid in dieser Stunde bekam.
            </Explain>
          </p>
          <RetentionChart curve={rr.curve} />
        </div>
      </Fold>
    </>
  );
}

/* ------------------------------------------------------------------ Streamer */

const ICON: Record<ChartMarker["kind"], string> = {
  own_start: "▶",
  own_end: "■",
  own_drop: "↓",
  title: "T",
  raid_in: "R",
  raid_out: "R",
  shared_start: "≡",
  shared_end: "≡",
  server_event: "★",
  flow_in: "↘",
  start_loss: "▶",
};

/**
 * Bedeutung eines Ereignisses für die Analyse des Verlaufs (0–1). Eigener Start und Ende gliedern den Tag; Raids,
 * Zuwanderung, Abwanderung an Starts anderer und Einbrüche zählen nach ihrer Größe im Verhältnis zum Stand; Server-
 * Events mittel, geteilter Chat und Titel wenig. Was einen Hype oder Absturz erklärt, zählt mehr.
 */
function importanceOf(mk: ChartMarker, level: number, explains: boolean): number {
  const rel = Math.abs(mk.viewers ?? 0) / Math.max(50, level);
  let v: number;
  switch (mk.kind) {
    case "own_start":
    case "own_end":
      v = 0.9;
      break;
    case "raid_in":
    case "raid_out":
      v = 0.5 + Math.min(0.45, rel);
      break;
    case "flow_in":
    case "start_loss":
    case "own_drop":
      v = 0.2 + Math.min(0.7, rel * 3);
      break;
    case "server_event":
      v = 0.55;
      break;
    case "shared_start":
      v = 0.4;
      break;
    case "shared_end":
      v = 0.25;
      break;
    case "title":
      v = 0.15;
      break;
    default:
      v = 0.3;
  }
  return Math.min(1, v + (explains ? 0.25 : 0));
}

function markerView(mk: ChartMarker, names: Names, day: string, importance = 0.5): ViewMarker {
  const other = mk.other ? (names[mk.other]?.name ?? mk.other) : "";
  const v = mk.viewers ?? 0;
  const icon = ICON[mk.kind];
  const o = mk.other ? { id: mk.other, name: other, uuid: names[mk.other]?.uuid, href: href({ ansicht: "streamer", spieler: mk.other, tag: day }) } : undefined;
  const base = { at: mk.at, icon, other: o, importance };
  switch (mk.kind) {
    case "own_start":
      return { ...base, tone: "own", label: "Stream startet" };
    case "own_end":
      return { ...base, tone: "own", label: "Stream endet" };
    case "own_drop":
      return { ...base, tone: "loss", label: `Einbruch: ${signed.format(v)} Zuschauer gegenüber üblich` };
    case "title":
      return { ...base, tone: "own", label: `Neuer Titel: ${(mk.text ?? "").slice(0, 80)}` };
    case "raid_in":
      return { ...base, tone: "gain", label: `Raid von ${other} (${num(v)} Zuschauer)` };
    case "raid_out":
      return { ...base, tone: "loss", label: `Raidet ${other} (${num(v)} Zuschauer)` };
    case "shared_start":
      return { ...base, tone: "own", label: `Geteilter Chat beginnt${mk.text ? ` (${mk.text})` : ""}` };
    case "shared_end":
      return { ...base, tone: "own", label: "Geteilter Chat endet" };
    case "server_event":
      return { ...base, tone: "own", label: `Server-Event: ${mk.text ?? ""}` };
    case "start_loss":
      return { ...base, tone: "loss", label: `${signed.format(v)} Zuschauer an ${other} (geht live)` };
    case "flow_in":
      return { ...base, tone: "gain", label: `${signed.format(v)} Zuschauer von ${other} (${mk.text === "ende" ? "Stream-Ende" : "Einbruch"})` };
  }
}

type Reason = Awaited<ReturnType<typeof getPlayerDay>> extends infer P ? (P extends { anomalies: (infer A)[] } ? (A extends { reasons: (infer R)[] } ? R : never) : never) : never;

function reasonText(r: Reason, names: Names): string {
  const other = r.other ? (names[r.other]?.name ?? r.other) : "";
  const v = r.viewers ?? 0;
  switch (r.kind) {
    case "competition":
      return v > 0 ? `${v} weitere CraftAttack-Streams gingen live` : `${-v} andere CraftAttack-Streams gingen offline`;
    case "raid_in":
      return `Raid von ${other}`;
    case "raid_out":
      return `raidet ${other}`;
    case "flow_in":
      return `Zuschauer von ${other}`;
    case "start_loss":
      return `${other} ging live`;
    case "title":
      return `neuer Titel „${(r.text ?? "").slice(0, 50)}“`;
    case "shared_start":
      return "geteilter Chat beginnt";
    case "shared_end":
      return "geteilter Chat endet";
    case "server_event":
      return `Server-Event: ${r.text ?? ""}`;
    case "own_end":
      return "Stream endet";
    default:
      return "";
  }
}

async function StreamerView({
  flows,
  names,
  id: wanted,
  day: wantedDay,
  streamerHref,
}: {
  flows: FlowAnalysis;
  names: Names;
  id?: string;
  day?: string;
  streamerHref: (id: string) => string;
}) {
  const streamers = await getStreamers();
  const id = wanted && streamers.includes(wanted) ? wanted : streamers[0];
  if (!id) return <p className="muted">Keine Zuschauerdaten.</p>;
  const [pd, season, gaps] = await Promise.all([getPlayerDay(id, wantedDay, caOfRequest().mode), getStreamerSeason(id, caOfRequest().mode !== "alle"), getTrackerGaps()]);
  const sorted = [...streamers].sort((a, b) => (names[a]?.name ?? a).localeCompare(names[b]?.name ?? b, "de"));
  const name = names[id]?.name ?? id;
  const src = flows.sources.find((s) => s.id === id);
  const st = flows.starts.find((s) => s.id === id);
  const out = flows.pairs.filter((p) => p.from === id && p.viewers > 0).slice(0, 10);
  const inn = flows.pairs.filter((p) => p.to === id && p.viewers > 0).slice(0, 10);
  const usual = flows.usual.get(id);
  const dayHref = (d: string) => href({ ansicht: "streamer", spieler: id, tag: d });

  return (
    <>
      <PlayerMemory value={wanted && streamers.includes(wanted) ? wanted : null} known={streamers} />
      <form className="mig__pick" method="get" action="/zuschauer">
        <input type="hidden" name="ansicht" value="streamer" />
        {caParam(caOfRequest().mode) && <input type="hidden" name="ca" value={caParam(caOfRequest().mode)} />}
        <PlayerSearch name="spieler" defaultValue={id} label="Streamer" submitOnPick players={sorted.map((s) => ({ id: s, name: names[s]?.name ?? s, uuid: names[s]?.uuid }))} />
        <noscript>
          <button type="submit" className="tag">
            Anzeigen
          </button>
        </noscript>
      </form>

      {src && (
        <dl className="grid st-figs st-figs--6">
          <Fig href="#vf-wohin" tone="white" label="Enden · Einbrüche · Raids">{`${src.ends} · ${src.drops} · ${src.raids}`}</Fig>
          <Fig href="#vf-wohin" tone="white" label="Frei geworden">{num(src.pool)}</Fig>
          <Fig href="#vf-wohin" tone="white" label="Wiedergefunden" hint="Bei anderen erfassten Streams wieder aufgetaucht">{pct(src.found / Math.max(1, src.pool))}</Fig>
          <Fig href="#vf-wohin" tone="white" label="Bleiben dort" hint="Anteil des Zuwachses beim Ziel, der nach 60 Min noch da ist">{src.stay === null ? "–" : pct(src.stay)}</Fig>
          {st && (
            <Fig href={usual ? "#vf-normal" : undefined} tone="white" label="Ø nach Start" hint="Zuschauer 30 Min nach dem Start, Durchschnitt">{num(st.avg)}</Fig>
          )}
          {st && (
            <Fig href={`${href({ ansicht: "staffel" })}#vf-starts`} tone="white" label="Start von CA" hint="Anteil des Anlaufs, der laufenden CraftAttack-Streams fehlte">{pct(st.pulled / Math.max(1, st.inflow))}</Fig>
          )}
        </dl>
      )}

      {pd && <StreamerDay pd={pd} names={names} name={name} dayHref={dayHref} gaps={gaps} />}
      {!pd && caOfRequest().mode !== "alle" && <p className="muted">{name} war an keinem Tag gleichzeitig live und auf CraftAttack online.</p>}

      {season && season.days.length >= 2 && (
        <Fold id="zuschauer.staffel-streamer" title={`${name} über die Staffel`}>
          <div className="box" data-tone="white">
            <p className="muted">
              {season.marketChange !== null && season.ownChange !== null && (
                <>
                  Seit den ersten Tagen: {name} {signed.format(season.ownChange * 100)} %, das ganze CraftAttack {signed.format(season.marketChange * 100)} % (die
                  ersten Tage waren für alle außergewöhnlich).{" "}
                </>
              )}
              {season.lessCompetition !== null && season.lessCompetition >= 0.05 && (
                <>
                  An Tagen mit halb so vielen anderen Streams live: {signed.format(season.lessCompetition * 100)} % Zuschauer.{" "}
                </>
              )}
              <Explain label="Wie gemessen">
                Ausreißer-Tage werden am Anteil am gesamten CraftAttack-Publikum gemessen, solange {name} live war, und mit den Tagen davor und danach
                verglichen. So zählt der allgemeine Rückgang seit Staffelstart nicht als Schwäche. Konkurrenz: Vergleich der Tage, an denen mehr oder
                weniger andere CraftAttack-Streams gleichzeitig liefen (wer online kommt, wählt unter denen, die gerade da sind). Hinweise, keine Beweise.
              </Explain>
            </p>
            <SeasonChart days={season.days} label={name} hrefPrefix={`/zuschauer?ansicht=streamer&spieler=${encodeURIComponent(id)}&tag=`} />
            {season.days.some((d) => d.outlier) && (
              <ul className="vf__outliers">
                {season.days
                  .filter((d) => d.outlier)
                  .map((d) => (
                    <li key={d.day}>
                      <Link href={dayHref(d.day)} className={d.outlier === "hype" ? "vf__up" : "vf__down"}>
                        {d.outlier === "hype" ? "▲" : "▼"} {dayShortFmt.format(dayBounds(d.day)[0] + 3_600_000)}
                      </Link>{" "}
                      Ø {num(d.avg)} · {pct(d.share)} des Publikums{d.reasons.length ? ` · ${d.reasons.join(" · ")}` : " · ungeklärt"}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </Fold>
      )}

      <div className="vf__two">
        <div className="box" data-tone="white">
          <h2 className="t-3" id="vf-wohin">Wohin Zuschauer von {name} gehen</h2>
          <PairTable rows={out} names={names} dir="von" streamerHref={streamerHref} />
        </div>
        <div className="box" data-tone="white">
          <h2 className="t-3">Woher Zuschauer zu {name} kommen</h2>
          <PairTable rows={inn} names={names} dir="zu" streamerHref={streamerHref} />
        </div>
      </div>

      {usual && (
        <Fold id="zuschauer.normal" titleId="vf-normal" title={`Normaler Verlauf bei ${name}`}>
          <div className="box" data-tone="white">
            <RampChart all={flows.rampUp} own={usual.ramp} ownLabel={name} />
          </div>
        </Fold>
      )}

    </>
  );
}

function StreamerDay({ pd, names, name, dayHref, gaps }: { pd: NonNullable<Awaited<ReturnType<typeof getPlayerDay>>>; names: Names; name: string; dayHref: (d: string) => string; gaps: DataGap[] }) {
  const [dayStart] = dayBounds(pd.day);
  // Ein Stream nach Mitternacht läuft bis zu seinem Ende weiter (pd.end), nicht nur bis 24 Uhr
  const dayEnd = pd.end;
  const first = pd.points[0]?.[0] ?? dayStart;
  const last = pd.points.at(-1)?.[0] ?? dayEnd;
  const from = Math.max(dayStart, first - 30 * 60_000);
  const to = Math.min(dayEnd, Math.max(last + 30 * 60_000, from + 2 * 3_600_000));
  // Offline = 0 Zuschauer, auch vor und nach dem Stream; Datenlücken bleiben ohne Punkt (gestrichelt)
  const line: [number, number][] = [];
  const pause = (a: number, b: number) => {
    if (b - a > 15 * 60_000) for (const z of offlineZeros(a, b, gaps)) line.push([z, 0]);
  };
  pause(Math.max(from, pd.before ?? 0), first);
  pd.points.forEach((p, i) => {
    if (i) pause(pd.points[i - 1][0], p[0]);
    line.push(p);
  });
  pause(last, Math.min(to, pd.until));
  // Stand zum Zeitpunkt eines Ereignisses (Trend, sonst Messwert) und ob es in einem Hype/Absturz liegt
  const levelAt = (t: number) => {
    let best = -1;
    for (let i = 0; i < pd.points.length; i++) if (best < 0 || Math.abs(pd.points[i][0] - t) < Math.abs(pd.points[best][0] - t)) best = i;
    return best < 0 ? 0 : (pd.trend[best] ?? pd.points[best][1]);
  };
  const explains = (t: number) => pd.anomalies.some((a) => t >= a.from - 10 * 60_000 && t <= a.to);
  const markers = pd.markers.map((mk) => markerView(mk, names, pd.day, importanceOf(mk, levelAt(mk.at), explains(mk.at))));
  const bands: ViewBand[] = pd.anomalies.map((a) => ({
    from: a.from,
    to: a.to,
    kind: a.kind,
    label: `${a.kind === "dip" ? "Absturz" : "Hype"}: ${signed.format(a.change)} Zuschauer, üblich wären ${signed.format(a.expected)}`,
    reasons: a.reasons.map((r) => reasonText(r, names)).filter(Boolean),
  }));
  const rows = [
    ...markers.map((mk) => ({ at: mk.at, tone: mk.tone, icon: mk.icon, label: mk.label, href: mk.other?.href })),
    ...bands.map((b) => ({
      at: b.from,
      tone: b.kind === "dip" ? "loss" : "gain",
      icon: b.kind === "dip" ? "▼" : "▲",
      label: `${b.label} · ${b.reasons.length ? b.reasons.join(" · ") : "ungeklärt, vermutlich der Stream selbst"}`,
      href: undefined,
    })),
  ].sort((x, y) => x.at - y.at);
  return (
    <Fold id="zuschauer.verlauf" title={`${name} an einem Tag`}>
      <DayNav days={pd.days} current={pd.day} mk={dayHref} />
      <div className="box" data-tone="white">
        <p className="muted">
          {pd.vods.length > 0 && (
            <span title="Klick in den Graphen öffnet das VOD an dieser Stelle" style={{ marginRight: 12, cursor: "help" }}>
              <MousePointerClick size={14} aria-hidden style={{ verticalAlign: -2 }} /> VOD
            </span>
          )}
          <span title="Klick auf einen Kopf öffnet den Tag des anderen" style={{ marginRight: 12, cursor: "help" }}>
            <UserRound size={14} aria-hidden style={{ verticalAlign: -2 }} /> Tag des anderen
          </span>
          <Explain label="Trend, Ausschlag, Hype">
            Trend: gleitender Median über 25 Minuten. Ausschlag: kurz deutlich über oder unter dem Trend, kommt gleich wieder zurück (oft Twitch-Zählung,
            Werbepause, Clip). Hype bzw. Absturz: Das Niveau ändert sich in 45 Minuten deutlich stärker als sonst bei diesem Streamalter, um diese Uhrzeit
            und während das ganze CraftAttack gleichzeitig wächst oder schrumpft, und ist eine Stunde später noch da. Erklärungen sind Ereignisse im
            selben Zeitraum; ohne Ereignis war es vermutlich der Stream selbst.
          </Explain>
        </p>
        <StreamerDayChart line={line} points={pd.points} trend={pd.trend} noise={pd.noise} markers={markers} bands={bands} competition={pd.competition} vods={pd.vods} from={from} to={to} />
      </div>
      <div className="box" data-tone="white">
        <ShowMore height={420}>
          <div className="tbl-wrap">
            <table className="tbl mig__tbl">
              <caption className="sr-only">Ereignisse und ungeklärte Änderungen an diesem Tag</caption>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.at}-${i}`}>
                    <td className="num">{timeFmt.format(r.at)}</td>
                    <td>
                      <i className={`mig__key mig__mk-${r.tone}`} aria-hidden="true" /> <span className="vf__glyph">{r.icon}</span> {r.href ? <Link href={r.href}>{r.label}</Link> : r.label}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ShowMore>
      </div>
    </Fold>
  );
}

