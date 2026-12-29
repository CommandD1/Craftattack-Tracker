import { Fragment, Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Explain } from "@/components/Explain";
import { AdvIcon } from "@/components/AdvIcon";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { getAdvPaths, isAncestor, type PathNode } from "@/lib/preview/advPaths";
import { ADV_CATEGORIES, advHref, advSlug } from "@/lib/players/advancements";
import "./pfade.css";

export const metadata: Metadata = { title: "Fortschritts-Pfade" };

/** Davor/danach: mindestens so viele Spieler mit beiden, mindestens dieser Anteil in einer Richtung */
const MIN_BOTH = 8;
const SIDE = 0.75;
/** so viele je Seite */
const SIDE_MAX = 12;
const TICKS = [0, 1, 3, 7, 14, 30, 60, 90];

const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 0 });
const when = (ms: number) => new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Zeile der Spannweiten-Grafik: Symbol, Name, Balken 10–90 % (dünn), 25–75 % (dick), Median, optional ein Punkt */
function RangeRow({
  n,
  pct,
  href,
  tone,
  dot,
  tag,
  title,
  lead,
  anchor,
}: {
  n: PathNode;
  pct: (d: number) => number;
  href: string;
  tone?: string;
  dot?: number;
  tag?: string;
  title: string;
  lead?: string;
  /** id der Zeile (Sprungziel nach der Auswahl) */
  anchor?: string;
}) {
  return (
    <li className={`fr${tone ? ` is-${tone}` : ""}`} title={title} id={anchor}>
      {lead !== undefined && <span className="fr__lead">{lead}</span>}
      <Link href={href} className="fr__name" scroll={false}>
        <AdvIcon index={n.icon} size={22} />
        <span>{n.title}</span>
      </Link>
      <span className="fr__track">
        <i className="fr__wide" style={{ left: `${pct(n.p10)}%`, width: `${pct(n.p90) - pct(n.p10)}%` }} />
        <i className="fr__mid" style={{ left: `${pct(n.q1)}%`, width: `${Math.max(0.4, pct(n.q3) - pct(n.q1))}%` }} />
        <i className="fr__med" style={{ left: `${pct(n.med)}%` }} />
        {dot !== undefined && <i className="fr__dot" style={{ left: `${pct(dot)}%` }} />}
      </span>
      {tag && <span className="fr__tag">{tag}</span>}
    </li>
  );
}

function Axis({ pct, lead }: { pct: (d: number) => number; lead?: boolean }) {
  return (
    <div className={`fr-axis${lead ? " has-lead" : ""}`} aria-hidden="true">
      <span className="fr-axis__track">
        {TICKS.filter((d) => pct(d) <= 100).map((d) => (
          <span key={d} style={{ left: `${pct(d)}%` }}>
            {d === 0 ? "Start" : `Tag ${d}`}
          </span>
        ))}
      </span>
    </div>
  );
}

async function Inner(props: PageProps<"/vorschau/[key]/fortschritt-pfade">) {
  const root = await previewGate(props.params);
  const [sp, { state }] = await Promise.all([props.searchParams, loadTracker()]);
  const data = await getAdvPaths(state.players);
  const base = `${root}/fortschritt-pfade`;
  const name = (p: string) => state.players[p]?.name ?? p;
  const me = typeof sp.spieler === "string" && data.times[sp.spieler] ? sp.spieler : null;
  const mine = me ? data.times[me] : null;
  const sel = typeof sp.f === "string" ? (data.nodes.find((n) => advSlug(n.id) === sp.f) ?? null) : null;
  const dayOf = (ms: number) => (ms - data.start) / 86_400_000;
  const maxDay = Math.max(1, ...data.nodes.map((n) => n.p90));
  const pct = (d: number) => Math.sqrt(Math.max(0, Math.min(d, maxDay)) / maxDay) * 100;
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const qs = (o: { spieler?: string | null; f?: string | null }) => {
    const q = new URLSearchParams();
    if (o.spieler) q.set("spieler", o.spieler);
    if (o.f) q.set("f", o.f);
    const s = q.toString();
    return `${base}${s ? `?${s}` : ""}`;
  };
  const pick = Object.keys(data.times)
    .filter((id) => state.players[id])
    .map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid ?? undefined, alias: state.players[id]?.twitchLogin ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  // gewählter Fortschritt: was kommt bei Spielern mit beiden meist davor, was danach
  const side = new Map<string, { share: number; n: number }>();
  if (sel) {
    const list = Object.values(data.times);
    for (const o of data.nodes) {
      if (o.id === sel.id) continue;
      let n = 0, before = 0;
      for (const t of list)
        if (t[o.id] !== undefined && t[sel.id] !== undefined) {
          n++;
          if (t[o.id] < t[sel.id]) before++;
        }
      if (n >= MIN_BOTH) side.set(o.id, { share: before / n, n });
    }
  }
  // vom Spielbaum vorgegebene Paare nur zählen, nicht listen (Nether betreten kommt immer vor der Festung)
  const inTree = (o: PathNode) => !!sel && (isAncestor(o.id, sel.id) || isAncestor(sel.id, o.id));
  const beforeAll = sel ? data.nodes.filter((o) => (side.get(o.id)?.share ?? 0) >= SIDE) : [];
  const afterAll = sel ? data.nodes.filter((o) => side.has(o.id) && side.get(o.id)!.share <= 1 - SIDE) : [];
  const before = beforeAll.filter((o) => !inTree(o)).sort((a, b) => side.get(b.id)!.share - side.get(a.id)!.share || b.med - a.med).slice(0, SIDE_MAX);
  const after = afterAll.filter((o) => !inTree(o)).sort((a, b) => side.get(a.id)!.share - side.get(b.id)!.share || a.med - b.med).slice(0, SIDE_MAX);
  const treeCount = { before: beforeAll.filter(inTree).length, after: afterAll.filter(inTree).length };

  // Spieler: Chronik in seiner Reihenfolge, Abweichung vom üblichen Tag und von festen Reihenfolgen
  const chron = mine ? data.nodes.filter((n) => mine[n.id] !== undefined).sort((a, b) => mine[a.id] - mine[b.id]) : [];
  const broken = new Map<string, string[]>();
  if (mine)
    for (const e of data.edges)
      if (mine[e.a] !== undefined && mine[e.b] !== undefined && mine[e.b] < mine[e.a]) broken.set(e.b, [...(broken.get(e.b) ?? []), byId.get(e.a)?.title ?? e.a]);
  const dev = (n: PathNode) => {
    const d = dayOf(mine![n.id]);
    return d < n.q1 ? "early" : d > n.q3 ? "late" : undefined;
  };
  const early = chron.filter((n) => dev(n) === "early").length, late = chron.filter((n) => dev(n) === "late").length;
  const open = mine ? data.nodes.filter((n) => mine[n.id] === undefined && n.med < dayOf(Math.max(...Object.values(mine)))).sort((a, b) => a.med - b.med) : [];

  const anchorOf = (id: string) => `f-${advSlug(id)}`;
  const pickHref = (o: { spieler?: string | null; f?: string | null }) => (o.f ? `${qs(o)}#f-${encodeURIComponent(o.f)}` : qs(o));
  // Davor/danach direkt unter der angeklickten Zeile, nicht oben auf der Seite
  const panel = sel ? (
    <div className="fp-panel">
      <div className="fp-sel">
        <AdvIcon index={sel.icon} size={48} />
        <p>
          <b>{sel.title}</b> · Meist Tag {fmt(sel.med + 1)} · die Hälfte zwischen Tag {fmt(sel.q1 + 1)} und {fmt(sel.q3 + 1)} · {sel.n} Spieler ·{" "}
          <Link href={advHref(sel.id, me)}>Seite</Link>
        </p>
        <Link href={pickHref({ spieler: me })} className="fp-close" scroll={false} aria-label="Schließen" title="Schließen">
          ×
        </Link>
      </div>
      <div className="fp-sides">
        {[
          { title: "Meist davor", list: before, tone: "before" },
          { title: "Meist danach", list: after, tone: "after" },
        ].map((g) => (
          <div key={g.tone}>
            <h3>{g.title}</h3>
            {g.list.length ? (
              <ul className="fr-list">
                {g.list.map((o) => {
                  const sd = side.get(o.id)!;
                  const share = g.tone === "before" ? sd.share : 1 - sd.share;
                  return (
                    <RangeRow
                      key={o.id}
                      n={o}
                      pct={pct}
                      href={pickHref({ spieler: me, f: advSlug(o.id) })}
                      tone={g.tone}
                      tag={`${fmt(share * 100)} %`}
                      title={`${o.title}: bei ${fmt(share * 100)} % von ${sd.n} Spielern ${g.tone === "before" ? "vor" : "nach"} ${sel.title}`}
                    />
                  );
                })}
              </ul>
            ) : (
              <p>Nichts mit fester Reihenfolge.</p>
            )}
            {treeCount[g.tone as "before" | "after"] > 0 && <p className="fp-note">+ {treeCount[g.tone as "before" | "after"]} vom Spiel vorgegeben</p>}
          </div>
        ))}
      </div>
    </div>
  ) : null;

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Fortschritts-Pfade" tone="gold">
        <p className="lead">Wann Fortschritte geholt werden, was davor und danach kommt – und wer anders vorgeht.</p>
      </PageHead>
      <Section tone="paper">
        <div className="fp-bar">
          <PlayerPickNav players={pick} value={me} base={sel ? qs({ f: advSlug(sel.id) }) : base} />
          {(me || sel) && (
            <Link href={base} className="btn btn--small" scroll={false}>
              Alle
            </Link>
          )}
        </div>
        <ul className="fr-legend" aria-label="Legende">
          <li><i className="fr-k fr-k--wide" /> 80 % der Spieler</li>
          <li><i className="fr-k fr-k--mid" /> mittlere Hälfte</li>
          <li><i className="fr-k fr-k--med" /> Median</li>
          {me && <li><i className="fr-k fr-k--dot" /> {name(me)}</li>}
          {sel && (
            <>
              <li><i className="fr-k fr-k--before" /> meist davor</li>
              <li><i className="fr-k fr-k--after" /> meist danach</li>
            </>
          )}
        </ul>
      </Section>

      {me ? (
        <Section tone="paper" title={`Chronik von ${name(me)}`}>
          <p className="fp-sum">
            {chron.length} Fortschritte mit Zeitpunkt · <b className="is-early">{early} früher</b> als die meisten · <b className="is-late">{late} später</b> ·{" "}
            {broken.size} Mal gegen die übliche Reihenfolge
          </p>
          <Axis pct={pct} lead />
          <ol className="fr-list">
            {chron.map((n) => {
              const d = dayOf(mine![n.id]);
              const tone = dev(n);
              const br = broken.get(n.id);
              return (
                <Fragment key={n.id}>
                  <RangeRow
                    n={n}
                    pct={pct}
                    anchor={anchorOf(n.id)}
                    href={pickHref({ spieler: me, f: sel?.id === n.id ? null : advSlug(n.id) })}
                    tone={tone}
                    dot={d}
                    lead={when(mine![n.id])}
                    tag={br ? `vor ${br.join(", ")}` : tone === "early" ? "früh" : tone === "late" ? "spät" : undefined}
                    title={`${n.title}: ${name(me)} Tag ${fmt(d + 1)}, meist Tag ${fmt(n.med + 1)}${br ? ` · sonst meist erst nach ${br.join(", ")}` : ""}`}
                  />
                  {sel?.id === n.id && <li className="fr-panel">{panel}</li>}
                </Fragment>
              );
            })}
          </ol>
          {open.length > 0 && (
            <>
              <h3 className="fp-h">Fehlt noch, obwohl die meisten es bis dahin hatten</h3>
              <ul className="fp-open">
                {open.map((n) => (
                  <li key={n.id} title={`${n.title}: meist Tag ${fmt(n.med + 1)}`}>
                    <Link href={pickHref({ spieler: me, f: advSlug(n.id) })} scroll={false}>
                      <AdvIcon index={n.icon} size={28} />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
          {sel && !chron.some((n) => n.id === sel.id) && (
            <div id={anchorOf(sel.id)} className="fr-panel">
              {panel}
            </div>
          )}
        </Section>
      ) : (
        <Section tone="paper" title="Spannweite">
          <Axis pct={pct} />
          {ADV_CATEGORIES.map((c) => {
            const list = data.nodes.filter((n) => n.cat === c.key).sort((a, b) => a.med - b.med);
            if (!list.length) return null;
            return (
              <div key={c.key} className="fr-cat">
                <h3>{c.label}</h3>
                <ul className="fr-list">
                  {list.map((n) => {
                    const sd = side.get(n.id);
                    const tone = sel?.id === n.id ? "sel" : sd && sd.share >= SIDE ? "before" : sd && sd.share <= 1 - SIDE ? "after" : sel ? "dim" : undefined;
                    return (
                      <Fragment key={n.id}>
                        <RangeRow
                          n={n}
                          pct={pct}
                          anchor={anchorOf(n.id)}
                          href={pickHref({ f: sel?.id === n.id ? null : advSlug(n.id) })}
                          tone={tone}
                          title={`${n.title}: meist Tag ${fmt(n.med + 1)}, die Hälfte zwischen Tag ${fmt(n.q1 + 1)} und ${fmt(n.q3 + 1)}, ${n.n} Spieler`}
                        />
                        {sel?.id === n.id && <li className="fr-panel">{panel}</li>}
                      </Fragment>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </Section>
      )}
      <Section tone="paper">
        <Explain>
          Nur Fortschritte mit Zeitpunkt (Feed oder im Ingame-Chat gelesen), die mindestens 10 Spieler haben. Zeitachse gestaucht, der Anfang
          ist dicht. Davor/danach: bei mindestens 75 % der Spieler, die beide haben, in dieser Reihenfolge. „Gegen die übliche Reihenfolge“: eine
          Reihenfolge, die fester ist, als die üblichen Zeitpunkte erwarten lassen, und die das Spiel nicht vorgibt.
        </Explain>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/fortschritt-pfade">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
