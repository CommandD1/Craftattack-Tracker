import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { Fig } from "@/components/Fig";
import { Head } from "@/components/Head";
import { SegLinks } from "@/components/Seg";
import { previewGate } from "@/lib/preview/preview";
import { AREAS, CRITERIA, getParticipation, scoreOf, type Area, type Criterion, type CriterionKey, type ParticipationRow } from "@/lib/preview/participation";
import { playerHref } from "@/lib/ui/playerHref";
import { num } from "@/lib/ui/format";
import "./teilnahme.css";

export const metadata: Metadata = { title: "Teilnahme-Analyse" };

/** Unterstes Fünftel = auffällig */
const FLAG = 20;
const dm = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "Europe/Berlin" });

function fmt(c: Criterion, v: number): string {
  if (c.unit === "std") return `${v.toLocaleString("de-DE", { maximumFractionDigits: v < 10 ? 1 : 0 })} Std`;
  if (c.unit === "prozent") return `${Math.round(v)} %`;
  if (c.unit === "tage") return v < 1 ? "heute" : `${Math.floor(v)} T`;
  return num(Math.round(v));
}

const flags = (r: ParticipationRow, list: Criterion[]) => list.filter((c) => (r.pct[c.key] ?? 100) < FLAG);

async function Inner(props: PageProps<"/vorschau/[key]/teilnahme">) {
  await connection();
  const [root, sp, data] = await Promise.all([previewGate(props.params), props.searchParams, getParticipation()]);
  const fokus = (AREAS.some((a) => a.key === sp.fokus) ? sp.fokus : "alle") as Area | "alle";
  const crit = fokus === "alle" ? CRITERIA : CRITERIA.filter((c) => c.area === fokus);
  const keys = crit.map((c) => c.key);
  const base = `${root}/teilnahme`;

  const scored = data.rows
    .map((r) => ({ r, score: scoreOf(r, keys), flagged: flags(r, crit) }))
    .filter((x): x is typeof x & { score: number } => x.score !== null)
    .sort((a, b) => a.score - b.score || b.flagged.length - a.flagged.length);
  const top = scored.slice(0, 15);
  const many = scored.filter((x) => x.flagged.length >= 3).length;
  const away = data.rows.filter((r) => (r.values.zuletzt ?? 0) >= 14).length;
  const late = data.rows.filter((r) => r.late).length;

  // Überschneidung: wie oft zwei Gründe beim selben Spieler zusammenkommen
  const flagSets = new Map<CriterionKey, Set<string>>(CRITERIA.map((c) => [c.key, new Set(data.rows.filter((r) => (r.pct[c.key] ?? 100) < FLAG).map((r) => r.id))]));

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Teilnahme-Analyse">
        <p>Wer hat sich laut Daten am wenigsten eingebracht? Nur gemessene Beteiligung, keine Bewertung von Personen oder Inhalten.</p>
      </PageHead>

      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig label="Spieler analysiert">{num(scored.length)}</Fig>
          <Fig label="3+ Auffälligkeiten" hint={`Im untersten Fünftel bei mindestens drei Kriterien (${fokus === "alle" ? "alle Bereiche" : AREAS.find((a) => a.key === fokus)?.label})`}>{num(many)}</Fig>
          <Fig label="14+ Tage weg" hint="Seit mindestens zwei Wochen nicht mehr auf dem Server">{num(away)}</Fig>
          <Fig label="Später eingestiegen" hint="Erster Besuch mehr als eine Woche nach Staffelstart; Werte sind auf die Zeit seit Einstieg bezogen">{num(late)}</Fig>
        </dl>
        <div className="pick-row">
          <SegLinks
            label="Bereich"
            caption="Bereich"
            items={[{ key: "alle", label: "Alle" }, ...AREAS.map((a) => ({ key: a.key, label: a.label }))]}
            value={fokus}
            href={(k) => (k === "alle" ? base : `${base}?fokus=${k}`)}
            scroll={false}
          />
        </div>
      </Section>

      <Section title="Am wenigsten beteiligt" tone="white">
        <p className="muted tn-lede">Mittel der Perzentile ({crit.length} Kriterien) · 0 = überall Schlusslicht · rot = unterstes Fünftel</p>
        <ol className="tn-rank">
          {top.map(({ r, score, flagged }, i) => (
            <li key={r.id}>
              <span className="tn-rank__pos num">{i + 1}</span>
              <Head id={r.id} uuid={r.uuid} name={r.name} size={32} decorative />
              <span className="tn-rank__who">
                <Link href={playerHref(r.id)}>{r.name}</Link>
                {r.late && (
                  <span className="tag" data-tone="paper" title="Später eingestiegen">
                    seit {dm.format(r.since)}
                  </span>
                )}
              </span>
              <span className="tn-bar" title={`Gesamtwert ${Math.round(score)} von 100`}>
                <span style={{ width: `${Math.max(2, score)}%` }} />
                <b className="num">{Math.round(score)}</b>
              </span>
              <ul className="tn-reasons">
                {flagged.map((c) => (
                  <li key={c.key} title={c.hint}>
                    {c.label}: <b>{fmt(c, r.values[c.key]!)}</b>
                  </li>
                ))}
                {flagged.length === 0 && <li className="tn-reasons__none">nirgends im untersten Fünftel</li>}
              </ul>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Gründe im Vergleich" tone="paper">
        <p className="muted tn-lede">Je Kriterium die fünf schwächsten Werte und wie viele Spieler im untersten Fünftel liegen</p>
        <div className="tn-crits">
          {crit.map((c) => {
            const have = data.rows.filter((r) => r.values[c.key] !== undefined).sort((a, b) => (a.pct[c.key] ?? 0) - (b.pct[c.key] ?? 0));
            return (
              <div key={c.key} className="box tn-crit" data-tone="white">
                <p className="eyebrow" title={c.hint}>
                  {AREAS.find((a) => a.key === c.area)?.label}
                </p>
                <h3 className="t-3" title={c.hint}>
                  {c.label}
                </h3>
                <p className="muted tn-crit__n">
                  {flagSets.get(c.key)!.size} auffällig · {have.length} mit Wert
                </p>
                <ol>
                  {have.slice(0, 5).map((r) => (
                    <li key={r.id}>
                      <Head id={r.id} uuid={r.uuid} name={r.name} size={20} decorative />
                      <Link href={playerHref(r.id)}>{r.name}</Link>
                      <span className="num">{fmt(c, r.values[c.key]!)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })}
        </div>
      </Section>

      {crit.length > 1 && (
        <Section title="Treffen die Gründe dieselben?" tone="white">
          <p className="muted tn-lede">Spieler, die bei beiden Kriterien im untersten Fünftel liegen (Diagonale: bei einem)</p>
          <div className="tn-scroll">
            <table className="tn-matrix">
              <thead>
                <tr>
                  <th />
                  {crit.map((c) => (
                    <th key={c.key} title={c.hint}>
                      <span>{c.label}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {crit.map((a) => (
                  <tr key={a.key}>
                    <th scope="row">{a.label}</th>
                    {crit.map((b) => {
                      const A = flagSets.get(a.key)!;
                      const both = [...flagSets.get(b.key)!].filter((id) => A.has(id));
                      const max = Math.max(1, Math.min(A.size, flagSets.get(b.key)!.size));
                      return (
                        <td
                          key={b.key}
                          className="num"
                          data-self={a.key === b.key || undefined}
                          style={{ "--p": `${Math.round((both.length / max) * 100)}%` } as React.CSSProperties}
                          title={both.map((id) => data.rows.find((r) => r.id === id)?.name ?? id).join(", ") || "niemand"}
                        >
                          {both.length || ""}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      <Section title="Alle Spieler" tone="paper">
        <p className="muted tn-lede">Perzentil je Kriterium · Zahl = Messwert · leer = kein Wert (z. B. kein Kanal)</p>
        <div className="tn-scroll">
          <table className="tn-heat">
            <thead>
              <tr>
                <th>Spieler</th>
                <th title="Mittel der Perzentile">Wert</th>
                {crit.map((c) => (
                  <th key={c.key} title={c.hint}>
                    <span>{c.label}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {scored.map(({ r, score }) => (
                <tr key={r.id}>
                  <th scope="row">
                    <Link href={playerHref(r.id)}>
                      <Head id={r.id} uuid={r.uuid} name={r.name} size={18} decorative />
                      {r.name}
                    </Link>
                  </th>
                  <td className="num tn-heat__score">{Math.round(score)}</td>
                  {crit.map((c) => {
                    const p = r.pct[c.key];
                    return p === undefined ? (
                      <td key={c.key} />
                    ) : (
                      <td key={c.key} className="num" data-flag={p < FLAG || undefined} style={{ "--p": `${p}%` } as React.CSSProperties} title={`${c.label}: ${fmt(c, r.values[c.key]!)} · Perzentil ${p}`}>
                        {fmt(c, r.values[c.key]!)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted tn-note">
          Grenzen: Tracker-Lücken fehlen in Online-Zeit und Sitzungen · AFK erst seit 20.10. · Voicechat nur aus Streams mit Aufnahme · Verbindungen nur über Twitch und Voicechat, nicht Treffen im Spiel · Staffeln laut Fan-Seite craft-attack.info · Stand {new Date(data.at).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })}
        </p>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/teilnahme">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
