import { ChartScatter, Table2, Waypoints } from "lucide-react";
import { pageTab, PageTabs } from "@/components/PageTabs";
import { Explain } from "@/components/Explain";
import { playerHref } from "@/lib/ui/playerHref";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { Head } from "@/components/Head";
import { RevealRows } from "@/components/RevealRows";
import { loadTracker } from "@/lib/core/data";
import { num, percent } from "@/lib/ui/format";
import "@/components/detail/detail.css";
import { getRaidAnalysis, type RaidPlayer } from "@/lib/community/raidAnalysis";
import { caModeOf, caParam } from "@/lib/players/onlineSpans";
import { CaFilter } from "@/components/CaFilter";
import { RaidScatter } from "@/app/raids/RaidScatter";
import { RaidHours } from "@/app/raids/RaidHours";
import { RaidNetzBox } from "@/app/raids/RaidNetzBox";
import { PairMatrix } from "@/components/detail/PairMatrix";

export const metadata: Metadata = {
  title: "Raids",
  description: "Wer bei Craft Attack 14 wen auf Twitch raidet, mit wie vielen Zuschauern und wann.",
};

const fac = (v: number) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(v);

/** Spalten der Tabelle; `v` = Sortierwert */
const COLS: { key: string; label: string; hint: string; v: (p: RaidPlayer) => number; show: (p: RaidPlayer) => string }[] = [
  { key: "gegeben", label: "Gegeben", hint: "Raids, die er an andere CraftAttack-Spieler gemacht hat", v: (p) => p.given, show: (p) => num(p.given) },
  { key: "zgegeben", label: "Zuschauer gegeben", hint: "Zuschauer, die er weitergeschickt hat", v: (p) => p.givenViewers, show: (p) => num(p.givenViewers) },
  {
    key: "rate",
    label: "Raid-Rate",
    hint: "Raids an Erfasste ÷ Stream-Enden, bei denen jemand Erfasstes live war (er hätte raiden können)",
    v: (p) => (p.opportunities ? (p.given - p.givenExternal) / p.opportunities : -1),
    show: (p) => (p.opportunities ? `${percent((p.given - p.givenExternal) / p.opportunities)} von ${num(p.opportunities)}` : "–"),
  },
  { key: "bekommen", label: "Bekommen", hint: "Raids, die er bekommen hat (von Erfassten)", v: (p) => p.received, show: (p) => num(p.received) },
  { key: "zbekommen", label: "Zuschauer bekommen", hint: "Zuschauer, die zu ihm geschickt wurden", v: (p) => p.receivedViewers, show: (p) => num(p.receivedViewers) },
  {
    key: "magnet",
    label: "Magnet",
    hint: "Bekommen ÷ erwartet: Erwartet = wie viele Raids er bekommen hätte, wenn jeder Raid zufällig an einen der gerade Live-Spieler gegangen wäre. Über 1 = häufiger gewählt als die Gelegenheit hergibt",
    v: (p) => (p.expected >= 0.5 ? p.received / p.expected : -1),
    show: (p) => (p.expected >= 0.5 ? `${fac(p.received / p.expected)}× (erw. ${fac(p.expected)})` : "–"),
  },
  {
    key: "bilanz",
    label: "Bilanz",
    hint: "Zuschauer bekommen minus gegeben",
    v: (p) => p.receivedViewers - p.givenViewers,
    show: (p) => `${p.receivedViewers - p.givenViewers > 0 ? "+" : ""}${num(p.receivedViewers - p.givenViewers)}`,
  },
  {
    key: "gruppe",
    label: "In Gruppe",
    hint: "Anteil seiner Raids an Erfasste, die in der eigenen Gruppe blieben (Gruppen ohne Raids berechnet)",
    v: (p) => (p.given - p.givenExternal ? p.givenInGroup / (p.given - p.givenExternal) : -1),
    show: (p) => (p.given - p.givenExternal ? percent(p.givenInGroup / (p.given - p.givenExternal)) : "–"),
  },
  {
    key: "abstand",
    label: "Weit weg",
    hint: "Anteil seiner Raids an Erfasste, die 3+ Schritte entfernt oder gar nicht verbunden waren (Netz ohne Raids)",
    v: (p) => (p.given - p.givenExternal ? (p.givenHops[3] + p.givenHops[0]) / (p.given - p.givenExternal) : -1),
    show: (p) => (p.given - p.givenExternal ? percent((p.givenHops[3] + p.givenHops[0]) / (p.given - p.givenExternal)) : "–"),
  },
];

/** Zeilen der Tabelle, die gleich aufgebaut werden */
const ROWS_FIRST = 20;
const TABS = [
  { key: "vergleich", label: "Vergleich", icon: ChartScatter, hint: "Wer gibt und wer bekommt, Gruppen und Tageszeit" },
  { key: "netz", label: "Wer wen", icon: Waypoints, hint: "Raid-Netz und alle Paare", anchors: ["netz"] },
  { key: "tabelle", label: "Spieler", icon: Table2, hint: "Alle Spieler mit Zahlen, sortierbar", anchors: ["tabelle"] },
] as const;

async function Raids(props: PageProps<"/raids">) {
  // Zur Anfragezeit rendern: getRaidAnalysis liest über snapshot() Date.now(), beim Vorrendern meldete Next.js das
  await connection();
  const sp = await props.searchParams;
  const ca = caModeOf(sp);
  const [a, { state }] = await Promise.all([getRaidAnalysis(ca), loadTracker()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const uuid = (id: string) => state.players[id]?.uuid ?? "";
  const names: Record<string, [string, string]> = Object.fromEntries(Object.values(state.players).map((x) => [x.id, [x.name, x.uuid]]));
  // Ältere Links mit ?sort= meinen die Tabelle
  const tab = sp.ansicht === undefined && sp.sort ? "tabelle" : pageTab(TABS, sp.ansicht);
  const caKeep = caParam(ca);
  const sortHref = (k: string) => `/raids?ansicht=tabelle&sort=${k}${caKeep ? `&ca=${caKeep}` : ""}#tabelle`;
  const sort = COLS.find((c) => c.key === sp.sort) ?? COLS[0];
  const rows = [...a.players].sort((x, y) => sort.v(y) - sort.v(x) || y.given + y.received - (x.given + x.received));
  const active = a.players.filter((p) => p.given + p.received > 0);
  const inG = a.inGroup.known ? a.inGroup.actual / a.inGroup.known : 0;
  const inGexp = a.inGroup.known ? a.inGroup.expected / a.inGroup.known : 0;
  const hopTotal = a.hops.reduce((s, h) => s + h.actual, 0) || 1;
  const hopExp = a.hops.reduce((s, h) => s + h.expected, 0) || 1;
  const top = (f: (p: RaidPlayer) => number) => [...a.players].sort((x, y) => f(y) - f(x))[0];
  const magnet = [...a.players].filter((p) => p.expected >= 3).sort((x, y) => y.received / y.expected - x.received / x.expected)[0];

  const row = (p: RaidPlayer) => (
    <tr key={p.id}>
      <td>
        <Link href={playerHref(p.id)} className="vs-pair__side" style={{ gap: 8 }}>
          <Head id={p.id} uuid={uuid(p.id)} name={name(p.id)} size={20} decorative /> {name(p.id)}
        </Link>
      </td>
      {COLS.map((c) => (
        <td key={c.key} className="num">
          {c.show(p)}
        </td>
      ))}
    </tr>
  );

  return (
    <>
      <PageHead eyebrow={<><Link href="/twitch">Twitch</Link> · Raids</>} title="Wer raidet wen?">
        <p className="lead">
          Wer gibt, wer bekommt – gemessen an den Gelegenheiten.{" "}
          <Explain label="Wie gemessen">
            Wer gerade live war, hätte das Ziel sein können. Gruppen und Abstand kommen aus dem Netz ohne Raids (geteilte Chats, Voicechat, Titel, Nachrichten),
            damit Raids sich nicht selbst zur Gruppe machen. Erfasst werden nur Raids zwischen CraftAttack-Spielern; Raids an andere Kanäle sieht der Tracker nicht.
          </Explain>
        </p>
        <CaFilter path="/raids" sp={sp} mode={ca} />
      </PageHead>

      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig href="/ereignisse?t=raid" tone="white" label="Raids" hint={`An ${num(a.days)} Tagen`}>{num(a.total)}</Fig>
          <Fig href="#tabelle" tone="white" label="Spieler beteiligt" hint="Spieler, die mindestens einmal geraidet haben oder geraidet wurden">{num(active.length)}</Fig>
          <Fig href={sortHref("zgegeben")} tone="white" label="Zuschauer weitergegeben" hint="Summe der Raid-Zuschauer">{num(a.viewers)}</Fig>
          <Fig href={sortHref("gruppe")} tone="white" label="In die eigene Gruppe" hint={`Zufällig unter den Live-Spielern wären es ${percent(inGexp)}`} unit={`statt ${percent(inGexp)}`}>{percent(inG)}</Fig>
        </dl>
        <div style={{ marginTop: 20 }}>
          <PageTabs path="/raids" tabs={TABS} value={tab} keep={{ ca: caKeep }} />
        </div>
      </Section>

      <Section tone="paper" tight wrap="stack">
        <ul className="vs-rel" aria-label="Auffällig">
          <li className="tag" data-tone="amethyst">
            <Link href="/raids/fluss">Raid-Fluss je Tag →</Link>
          </li>
          <li className="tag" data-tone="gold">
            Meiste Raids gegeben: {name(top((p) => p.given).id)} ({num(top((p) => p.given).given)})
          </li>
          <li className="tag" data-tone="gold">
            Meiste Zuschauer bekommen: {name(top((p) => p.receivedViewers).id)} ({num(top((p) => p.receivedViewers).receivedViewers)})
          </li>
          {magnet && (
            <li className="tag" data-tone="gold" title="Mindestens 3 erwartete Raids">
              Größter Magnet: {name(magnet.id)} ({fac(magnet.received / magnet.expected)}× so oft wie erwartet)
            </li>
          )}
        </ul>

        {tab === "vergleich" && (
          <>
            <div className="vs-two">
              <div className="box" data-tone="white">
                <h3 className="t-3">Gebende und Bekommende – Anzahl</h3>
                <p className="muted" style={{ marginBottom: 8 }}>
                  Über der Diagonale bekommt jemand mehr Raids, als er gibt.
                </p>
                <RaidScatter
                  points={active.map((p) => ({ id: p.id, name: name(p.id), uuid: uuid(p.id), x: p.given, y: p.received }))}
                  xLabel="gegeben"
                  yLabel="bekommen"
                  label="Raids gegeben gegen bekommen je Spieler"
                />
              </div>
              <div className="box" data-tone="white">
                <h3 className="t-3">… nach Zuschauern</h3>
                <p className="muted" style={{ marginBottom: 8 }}>
                  Wie viele Zuschauer jemand weitergeschickt bzw. bekommen hat.
                </p>
                <RaidScatter
                  points={active.map((p) => ({ id: p.id, name: name(p.id), uuid: uuid(p.id), x: p.givenViewers, y: p.receivedViewers }))}
                  xLabel="Zuschauer gegeben"
                  yLabel="Zuschauer bekommen"
                  label="Raid-Zuschauer gegeben gegen bekommen je Spieler"
                />
              </div>
            </div>
            <div className="vs-two">
              <div className="box" data-tone="white">
                <h3 className="t-3">Gruppe und Abstand</h3>
                <p className="muted" style={{ marginBottom: 12 }} title="Wohin Raids an Erfasste gingen, verglichen mit einem zufälligen Raid an einen der gerade Live-Spieler. Abstand = Schritte im Netz ohne Raids.">
                  Balken = tatsächlich, schwarzer Strich = Zufall
                </p>
                <dl className="vs-compare">
                  {[
                    { label: "eigene Gruppe", actual: inG, expected: inGexp },
                    ...a.hops.map((h) => ({ label: h.label, actual: h.actual / hopTotal, expected: h.expected / hopExp })),
                  ].map((r) => (
                    <div key={r.label} style={{ display: "contents" }}>
                      <dt>{r.label}</dt>
                      <dd className="vs-compare__bar" title={`tatsächlich ${percent(r.actual)}, zufällig ${percent(r.expected)}`}>
                        <span style={{ width: `${Math.min(100, r.actual * 100)}%` }} />
                        <i style={{ left: `${Math.min(100, r.expected * 100)}%` }} />
                      </dd>
                      <dd className="num" style={{ margin: 0 }}>
                        {percent(r.actual)} <span className="muted">/ {percent(r.expected)}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="box" data-tone="white">
                <h3 className="t-3">Tageszeit</h3>
                <RaidHours hours={a.hours} />
              </div>
            </div>
          </>
        )}
        {tab === "netz" && (
          <>
            <Suspense fallback={<div className="box" data-tone="white" style={{ minHeight: 720 }} />}>
              <RaidNetzBox />
            </Suspense>
            <div className="box" data-tone="white">
              <h3 className="t-3">Wer → wen</h3>
              <p className="muted" style={{ marginBottom: 8 }} title="Raids zwischen erfassten Spielern; Klick öffnet den neuesten Raid des Paars">
                Zeile raidet → Spalte · Kreis = Anzahl
              </p>
              <PairMatrix matrix={a.pairs} names={names} giver={top((p) => p.given).id} receiver={top((p) => p.received).id} hrefBase="/ereignis/" noun="Raids" />
            </div>
          </>
        )}
        {tab === "tabelle" && (
          <>
            <div className="box" data-tone="white" id="tabelle">
              <h3 className="t-3">Alle Spieler</h3>
              <p className="muted" style={{ marginBottom: 8 }}>
                Sortiert nach „{sort.label}“ – {sort.hint}. Spaltenkopf anklicken zum Umsortieren.
              </p>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Spieler</th>
                      {COLS.map((c) => (
                        <th key={c.key} className="num" title={c.hint}>
                          <Link href={sortHref(c.key)} aria-current={c.key === sort.key ? "true" : undefined} scroll={false}>
                            {c.label}
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, ROWS_FIRST).map(row)}
                    {rows.length > ROWS_FIRST && (
                      <RevealRows count={rows.length - ROWS_FIRST} label="Spieler" cols={COLS.length + 1}>
                        {rows.slice(ROWS_FIRST).map(row)}
                      </RevealRows>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/raids">) {
  return (
    <div className="vs">
      <Suspense fallback={<PageSkeleton eyebrow="Twitch" title="Raids" />}>
      <Raids {...props} />
      </Suspense>
    </div>
  );
}
