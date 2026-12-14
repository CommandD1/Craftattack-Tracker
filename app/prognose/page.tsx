import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/DataTable";
import { Fig } from "@/components/Fig";
import { Head } from "@/components/Head";
import { PageHead } from "@/components/PageHead";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Section } from "@/components/Section";
import { SegLinks } from "@/components/Seg";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { getForecast } from "@/lib/stats/forecast";
import { FORECAST_KEYS, FORECAST_LABEL, type ForecastKey, type PlayerForecast } from "@/lib/stats/forecastModel";
import { chance, when } from "@/lib/stats/forecastText";
import { dmTimeFmt } from "@/lib/ui/dateFormats";
import { boardValue, dec, num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import "../youtube/youtube.css";
import "./prognose.css";

export const metadata: Metadata = {
  title: "Prognose",
  description: "Wann überholt wer wen? Eine Simulation der nächsten 60 Tage sagt für jede Rangliste voraus, wann Spieler einen Platz aufsteigen oder Erster werden.",
};

const isKey = (v: unknown): v is ForecastKey => FORECAST_KEYS.includes(v as ForecastKey);

/** „ca. Fr 18.12.“ mit Bereich und Wahrscheinlichkeit; Wer daneben */
function When({ f, day0, who, name, verb }: { f: PlayerForecast["up"]; day0: string; who?: string | null; name: (id: string) => string; verb?: string }) {
  const w = when(f, day0);
  if (!w) return <span className="muted">nicht in 60 Tagen</span>;
  return (
    <span className="pg-when">
      <b>{w.text}</b>
      <span className="muted">
        {" "}
        {w.range ? `${w.range} · ` : ""}
        {chance(w.p)}
      </span>
      {who && verb && (
        <span className="pg-who-small">
          {" "}
          {verb} {name(who)}
        </span>
      )}
    </span>
  );
}

async function Inner({ searchParams }: PageProps<"/prognose">) {
  const { state } = await loadTracker();
  const [{ value: fc, at }, sp] = await Promise.all([getForecast(), searchParams]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const uuid = (id: string) => state.players[id]?.uuid ?? undefined;
  const key: ForecastKey = isKey(sp.wert) ? sp.wert : "playtimeSeconds";
  const ids = Object.keys(fc.players).filter((id) => state.players[id]);
  const pick = ids.sort((a, b) => name(a).localeCompare(name(b), "de")).map((id) => ({ id, name: name(id), uuid: uuid(id) }));
  const sel = typeof sp.spieler === "string" && fc.players[sp.spieler] && state.players[sp.spieler] ? sp.spieler : null;
  const who = (id: string, size = 22) => (
    <Link href={`/prognose?wert=${key}&spieler=${encodeURIComponent(id)}`} className="pg-who">
      <Head id={id} uuid={uuid(id)} name={name(id)} size={size} decorative /> {name(id)}
    </Link>
  );
  const valueOf = (id: string, k: ForecastKey) => state.players[id]?.stats[k];
  const board = ids
    .map((id) => ({ id, f: fc.players[id][key] }))
    .filter((r): r is { id: string; f: PlayerForecast } => Boolean(r.f))
    .sort((a, b) => a.f.rank - b.f.rank || name(a.id).localeCompare(name(b.id), "de"));
  const leader = board[0];
  const contenders = board.filter((r) => r.f.top && r.f.top.p >= 0.02).sort((a, b) => b.f.top!.p - a.f.top!.p);
  const base = (k: ForecastKey) => `/prognose?wert=${k}${sel ? `&spieler=${encodeURIComponent(sel)}` : ""}`;
  const acc = fc.accuracy;
  const better = acc ? 1 - Object.values(acc.vsNaive).reduce((s, v) => s + v, 0) / Object.values(acc.vsNaive).length : null;

  return (
    <>
      <PageHead eyebrow="Spieler" title="Prognose">
        <p className="lead">
          Wann steigt wer einen Platz auf, wann wird jemand Erster? Eine Simulation spielt die nächsten {fc.horizon} Tage {num(fc.runs)}-mal durch – für alle
          Spieler gleichzeitig, jeweils danach, wie viel und wie sie zuletzt gespielt haben. Die Daten sind die wahrscheinlichsten Tage, dazu der Bereich und wie
          oft es in der Simulation überhaupt passiert.
        </p>
        <p className="muted">Gerechnet {dmTimeFmt.format(at)} Uhr, stündlich neu · <Link href="#modell">So rechnet das Modell</Link></p>
      </PageHead>

      <Section tone="ink" tight>
        <PlayerMemory value={sel} known={pick.map((p) => p.id)} />
        <div className="pg-pick">
          <PlayerPickNav players={pick} value={sel} base={`/prognose?wert=${key}`} label="Spieler" />
          {sel && (
            <p className="pg-pick__links">
              <Link href={playerHref(sel)}>Spielerseite</Link> · <Link href={`/bestenlisten`}>Bestenlisten</Link>
            </p>
          )}
        </div>
        {sel ? (
          <dl className="grid st-figs">
            {(() => {
              const fs = FORECAST_KEYS.map((k) => fc.players[sel][k]).filter((f): f is PlayerForecast => Boolean(f));
              const firsts = fs.filter((f) => f.rank === 1).length;
              const soon = FORECAST_KEYS.filter((k) => (fc.players[sel][k]?.up?.p ?? 0) >= 0.5).length;
              const risk = FORECAST_KEYS.filter((k) => (fc.players[sel][k]?.down?.p ?? 0) >= 0.5).length;
              const tops = FORECAST_KEYS.filter((k) => (fc.players[sel][k]?.top?.p ?? 0) >= 0.2).length;
              return (
                <>
                  <Fig tone="white" label="Schon Erster" hint="In so vielen der neun Ranglisten">{num(firsts)}</Fig>
                  <Fig tone="white" label="Steigt wohl auf" hint="Ranglisten, in denen er mit mindestens 50 % in 60 Tagen einen Platz gewinnt">{num(soon)}</Fig>
                  <Fig tone="white" label="Chance auf Platz 1" hint="Ranglisten mit mindestens 20 % Chance, in 60 Tagen Erster zu werden">{num(tops)}</Fig>
                  <Fig tone="white" label="Wird wohl überholt" hint="Ranglisten, in denen er mit mindestens 50 % in 60 Tagen einen Platz verliert">{num(risk)}</Fig>
                </>
              );
            })()}
          </dl>
        ) : (
          <dl className="grid st-figs">
            <Fig tone="white" label="Simulationen" hint={`${num(fc.runs)} Durchläufe über ${fc.horizon} Tage`}>{num(fc.runs)}</Fig>
            <Fig tone="white" label="Trend aller" hint="Spielzeit aller Spieler in der letzten Woche im Vergleich zur Woche davor; wird eine Woche lang fortgesetzt">{`${fc.trend >= 1 ? "+" : "−"}${Math.round(Math.abs(fc.trend - 1) * 100)} %`}</Fig>
            <Fig tone="white" label="Besser als Fortschreiben" hint="Mittlerer Fehler nach 7 Tagen im Rückblick-Test, verglichen mit „wie in der letzten Woche“">{better === null ? "–" : `${Math.round(better * 100)} %`}</Fig>
            <Fig tone="white" label="Trefferbereich" hint="So oft lag der echte Stand nach 7 Tagen im angegebenen Bereich (Ziel 80 %)">{acc ? `${Math.round(acc.coverage * 100)} %` : "–"}</Fig>
          </dl>
        )}
      </Section>

      {sel && (
        <Section title={`Prognose für ${name(sel)}`} id="spieler" tone="paper">
          <DataTable
            head={[
              "Rangliste",
              { label: "Platz", num: true },
              "Nächster Platz",
              "Platz 1",
              "Verliert Platz",
              { label: "In 30 Tagen", num: true, hint: "Wahrscheinlichster Platz, in Klammern der Bereich" },
            ]}
          >
            {FORECAST_KEYS.map((k) => {
              const f = fc.players[sel][k];
              if (!f) return null;
              return (
                <tr key={k}>
                  <td>
                    <Link href={base(k)}>{FORECAST_LABEL[k]}</Link>
                  </td>
                  <td className="yt-num">{num(f.rank)}</td>
                  <td>{f.rank === 1 ? <span className="muted">schon Erster</span> : <When f={f.up} day0={fc.day0} who={f.upWho} name={name} verb="vor" />}</td>
                  <td>{f.rank === 1 ? <b>schon Erster</b> : <When f={f.top} day0={fc.day0} name={name} />}</td>
                  <td>{f.down ? <When f={f.down} day0={fc.day0} who={f.downWho} name={name} verb="durch" /> : <span className="muted">–</span>}</td>
                  <td className="yt-num">
                    {num(f.rank30[1])}
                    {f.rank30[0] !== f.rank30[2] && <span className="muted"> ({num(f.rank30[0])}–{num(f.rank30[2])})</span>}
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </Section>
      )}

      <Section title={`Rangliste ${FORECAST_LABEL[key]}`} id="rangliste" tone="white">
        <SegLinks label="Rangliste" items={FORECAST_KEYS.map((k) => ({ key: k, label: FORECAST_LABEL[k] }))} value={key} href={(k) => `${base(k)}#rangliste`} scroll={false} />
        {leader && (
          <p className="pg-note">
            Vorne: <b>{name(leader.id)}</b>.{" "}
            {leader.f.down && leader.f.down.p >= 0.05 ? (
              <>
                Verliert Platz 1 mit {chance(leader.f.down.p)} in den nächsten {fc.horizon} Tagen
                {when(leader.f.down, fc.day0) ? `, am ehesten ${when(leader.f.down, fc.day0)!.text}` : ""}
                {leader.f.downWho ? ` an ${name(leader.f.downWho)}` : ""}.
              </>
            ) : (
              <>Bleibt laut Simulation in den nächsten {fc.horizon} Tagen fast sicher vorne.</>
            )}
          </p>
        )}
        {contenders.length > 0 && (
          <div className="pg-race">
            <h3 className="t-3">Wer wird Erster?</h3>
            <ol>
              {contenders.slice(0, 8).map((r) => (
                <li key={r.id}>
                  {who(r.id)} <b>{chance(r.f.top!.p)}</b>
                  <span className="muted"> · {when(r.f.top, fc.day0)?.text ?? ""}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <ShowMore height={900} label="Spieler">
          <DataTable
            head={[
              { label: "Platz", num: true },
              "Spieler",
              { label: "Stand", num: true },
              { label: "In 7 Tagen", num: true, hint: "Wahrscheinlichster Stand in 7 Tagen" },
              "Nächster Platz",
              { label: "Platz 1", hint: "Chance, in 60 Tagen Erster zu werden" },
              { label: "In 30 Tagen", num: true },
            ]}
          >
            {board.map(({ id, f }) => {
              const v = valueOf(id, key);
              return (
                <tr key={id} className={id === sel ? "is-sel" : undefined}>
                  <td className="yt-num">{num(f.rank)}</td>
                  <td>{who(id)}</td>
                  <td className="yt-num">{typeof v === "number" ? boardValue(key, v) : "–"}</td>
                  <td className="yt-num">{boardValue(key, f.value7[1])}</td>
                  <td>{f.rank === 1 ? <span className="muted">–</span> : <When f={f.up} day0={fc.day0} who={f.upWho} name={name} verb="vor" />}</td>
                  <td>{f.rank === 1 ? <b>Erster</b> : f.top && f.top.p >= 0.05 ? chance(f.top.p) : <span className="muted">–</span>}</td>
                  <td className="yt-num">
                    {num(f.rank30[1])}
                    {f.rank30[0] !== f.rank30[2] && <span className="muted"> ({num(f.rank30[0])}–{num(f.rank30[2])})</span>}
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </ShowMore>
      </Section>

      <Section title="So rechnet das Modell" id="modell" tone="paper">
        <div className="pg-model">
          <p>
            Für jeden künftigen Tag und jeden Spieler zieht die Simulation einen seiner vergangenen Spieltage (der letzten sechs Wochen) und übernimmt dessen
            Zuwächse zusammen: Spielzeit, Diamanten, Tode, abgebaute Blöcke und alles andere. So bleibt erhalten, wie oft jemand Pausen macht, wie lange er an
            einem Tag spielt und was er dabei tut. Neuere Tage werden öfter gezogen (Halbwertszeit {dec(fc.params.half)} Tage), weil sich Spielverhalten über die
            Staffel ändert. Weil alle Spieler gleichzeitig fortgeschrieben werden, zählt auch, wie viel die anderen spielen.
          </p>
          <p>
            Dazu kommt der Trend aller: Haben alle zusammen in der letzten Woche mehr oder weniger gespielt als in der Woche davor, wird das eine Woche lang
            fortgesetzt{fc.params.trend !== 1 ? ` (mit Stärke ${dec(fc.params.trend)})` : ""}, danach bleibt das Niveau. Der heutige Tag zählt nur noch mit dem Rest bis
            Mitternacht.
          </p>
          <p>
            Welche Halbwertszeit und wie viel Trend, entscheidet jeden Tag ein Rückblick-Test: Das Modell sagt von vier früheren Stichtagen aus die jeweils
            nächsten 7 Tage voraus und wird mit dem verglichen, was wirklich passiert ist.
          </p>
          {acc && (
            <ul>
              <li>
                Fehler nach 7 Tagen im Vergleich zu „wie in der letzten Woche“:{" "}
                {FORECAST_KEYS.map((k) => `${FORECAST_LABEL[k]} ${Math.round((1 - acc.vsNaive[k]) * 100)} % kleiner`).join(" · ")}
              </li>
              <li>Der echte Stand lag in {Math.round(acc.coverage * 100)} % der Fälle im angegebenen Bereich (10 bis 90 %, Ziel 80 %).</li>
              <li>
                „Überholt den Vordermann in 7 Tagen“: Trefferwert (Brier) {dec(acc.brier, 3)} statt {dec(acc.brierBase, 3)} mit einer festen Quote (kleiner ist
                besser).
              </li>
              <li>{num(acc.cases)} Vorhersagen aus {num(acc.cuts)} Stichtagen.</li>
            </ul>
          )}
          <p className="muted">
            Grenzen: Niemand weiß, ob jemand plötzlich aufhört oder Urlaub hat; das zeigt sich erst in den Daten. Events oder Farmen an einzelnen Tagen werden mit
            gezogen. Je weiter in der Zukunft, desto breiter der Bereich. Ein Platz zählt erst, wenn der Stand wirklich höher ist; die Listen selbst kommen von
            craftattack.one.
          </p>
        </div>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/prognose">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Spieler" title="Prognose" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
