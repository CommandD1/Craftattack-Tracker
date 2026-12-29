import { Suspense } from "react";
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
import { getAdvPaths, type PathNode } from "@/lib/preview/advPaths";
import { ADV_CATEGORIES, advHref } from "@/lib/players/advancements";
import "./pfade.css";

export const metadata: Metadata = { title: "Fortschritts-Pfade" };

const W = 1400;
const L = 120;
const R = 20;
const TOP = 30;
const ROW = 22;
/** Mindestabstand der Beschriftungen in einer Zeile (Bildpunkte) */
const GAP = 110;

const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 0 });

async function Inner(props: PageProps<"/vorschau/[key]/fortschritt-pfade">) {
  const root = await previewGate(props.params);
  const [sp, { state }] = await Promise.all([props.searchParams, loadTracker()]);
  const data = await getAdvPaths(state.players);
  const base = `${root}/fortschritt-pfade`;
  const name = (p: string) => state.players[p]?.name ?? p;
  const me = typeof sp.spieler === "string" && data.times[sp.spieler] ? sp.spieler : null;
  const mine = me ? data.times[me] : null;
  const dayOf = (ms: number) => (ms - data.start) / 86_400_000;

  // x: Wurzel-Skala der Tage (der Anfang ist dicht)
  const maxDay = Math.max(1, ...data.nodes.map((n) => n.q3));
  const x = (d: number) => L + Math.sqrt(Math.max(0, Math.min(d, maxDay)) / maxDay) * (W - L - R);
  // y: je Kategorie Zeilen, damit sich Beschriftungen nicht überdecken
  const pos = new Map<string, { x: number; y: number }>();
  let yAt = TOP;
  const lanes: { label: string; y0: number; y1: number }[] = [];
  for (const c of ADV_CATEGORIES) {
    const list = data.nodes.filter((n) => n.cat === c.key).sort((a, b) => a.med - b.med);
    if (!list.length) continue;
    const rows: number[] = [];
    for (const n of list) {
      const nx = x(n.med);
      let r = rows.findIndex((end) => nx - end >= GAP);
      if (r < 0) r = rows.push(-Infinity) - 1;
      rows[r] = nx;
      pos.set(n.id, { x: nx, y: yAt + r * ROW + ROW / 2 });
    }
    lanes.push({ label: c.label, y0: yAt, y1: yAt + rows.length * ROW });
    yAt += rows.length * ROW + 14;
  }
  const H = yAt + 24;
  const ticks = [0, 1, 3, 7, 14, 30, 60, 90].filter((d) => d <= maxDay);

  // Abkürzungen des gewählten Spielers: Y vor X entgegen der Regel
  const shortcuts = mine ? data.edges.filter((e) => mine[e.a] !== undefined && mine[e.b] !== undefined && mine[e.b] < mine[e.a]) : [];
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const early = (n: PathNode) => (mine?.[n.id] === undefined ? null : dayOf(mine[n.id]) < n.q1 ? "früh" : dayOf(mine[n.id]) > n.q3 ? "spät" : "normal");
  const pick = Object.keys(data.times)
    .filter((id) => state.players[id])
    .map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid ?? undefined, alias: state.players[id]?.twitchLogin ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Fortschritts-Pfade" tone="gold">
        <p className="lead">In welcher Reihenfolge Fortschritte geholt werden – und wer abkürzt.</p>
      </PageHead>
      <Section tone="paper">
        <div className="fp-bar">
          <PlayerPickNav players={pick} value={me} base={base} />
        </div>
        <div className="fp-wrap">
          <svg className="fp" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Fortschritte nach typischem Zeitpunkt mit Reihenfolge-Pfeilen">
            <defs>
              <marker id="fp-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" className="fp__head" />
              </marker>
              <marker id="fp-arrow-x" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" className="fp__head is-x" />
              </marker>
            </defs>
            {ticks.map((d) => (
              <g key={d}>
                <line x1={x(d)} x2={x(d)} y1={TOP - 6} y2={H - 20} className="fp__grid" />
                <text x={x(d)} y={H - 6} textAnchor="middle" className="fp__tick">
                  {d === 0 ? "Start" : `Tag ${d}`}
                </text>
              </g>
            ))}
            {lanes.map((l) => (
              <g key={l.label}>
                <rect x={0} y={l.y0 - 4} width={W} height={l.y1 - l.y0 + 8} className="fp__lane" />
                <text x={8} y={l.y0 + 14} className="fp__lanelab">
                  {l.label}
                </text>
              </g>
            ))}
            {data.edges.map((e) => {
              const a = pos.get(e.a), b = pos.get(e.b);
              if (!a || !b) return null;
              const x2 = b.x - 6;
              return (
                <path key={`${e.a}|${e.b}`} d={`M${a.x + 6},${a.y} C${(a.x + x2) / 2},${a.y} ${(a.x + x2) / 2},${b.y} ${x2},${b.y}`} className="fp__edge" markerEnd="url(#fp-arrow)">
                  <title>{`${byId.get(e.a)?.title} vor ${byId.get(e.b)?.title}: ${fmt(e.share * 100)} % von ${e.n}`}</title>
                </path>
              );
            })}
            {shortcuts.map((e) => {
              const a = pos.get(e.b), b = pos.get(e.a);
              if (!a || !b) return null;
              return <path key={`x${e.a}|${e.b}`} d={`M${a.x},${a.y} Q${(a.x + b.x) / 2},${Math.min(a.y, b.y) - 30} ${b.x},${b.y}`} className="fp__edge is-x" markerEnd="url(#fp-arrow-x)" />;
            })}
            {data.nodes.map((n) => {
              const p = pos.get(n.id)!;
              const e = early(n);
              return (
                <a key={n.id} href={advHref(n.id, me)} className={`fp__node${mine ? (e ? ` is-${e === "früh" ? "early" : e === "spät" ? "late" : "got"}` : " is-open") : ""}`}>
                  <line x1={x(n.q1)} x2={x(n.q3)} y1={p.y} y2={p.y} className="fp__iqr" />
                  <circle cx={p.x} cy={p.y} r={5} />
                  <text x={p.x + 8} y={p.y + 4}>
                    {n.title}
                  </text>
                  <title>{`${n.title}: Median Tag ${fmt(n.med)} (Hälfte zwischen Tag ${fmt(n.q1)} und ${fmt(n.q3)}), ${n.n} Spieler${mine?.[n.id] !== undefined ? ` · ${name(me!)}: Tag ${fmt(dayOf(mine[n.id]))}` : ""}`}</title>
                </a>
              );
            })}
          </svg>
        </div>
        <ul className="fp-legend" aria-label="Legende">
          <li><i className="fp-k fp-k--edge" /> meist vorher (≥ 85 %)</li>
          <li><i className="fp-k fp-k--iqr" /> mittlere Hälfte der Spieler</li>
          {me && (
            <>
              <li><i className="fp-k fp-k--early" /> früher als die meisten</li>
              <li><i className="fp-k fp-k--late" /> später</li>
              <li><i className="fp-k fp-k--x" /> Abkürzung</li>
            </>
          )}
        </ul>
        <Explain>
          Nur Fortschritte mit Zeitpunkt (Feed oder im Ingame-Chat gelesen), die mindestens 10 Spieler haben. Pfeile nur, wo das Spiel die
          Reihenfolge nicht vorgibt, kein Umweg über einen dritten Fortschritt dasselbe sagt und die Reihenfolge fester ist, als die üblichen
          Zeitpunkte erwarten lassen. Zeitachse gestaucht: der Anfang ist dicht.
        </Explain>
      </Section>
      {me && (
        <Section tone="paper" title={`Abkürzungen von ${name(me)}`}>
          {shortcuts.length ? (
            <ul className="fp-short">
              {shortcuts.map((e) => {
                const a = byId.get(e.a)!, b = byId.get(e.b)!;
                return (
                  <li key={`${e.a}|${e.b}`}>
                    <AdvIcon index={b.icon} size={24} /> <Link href={advHref(b.id, me)}>{b.title}</Link> vor <AdvIcon index={a.icon} size={24} />{" "}
                    <Link href={advHref(a.id, me)}>{a.title}</Link>
                    <span>sonst {fmt(e.share * 100)} % umgekehrt</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>Keine – {name(me)} hält sich an die übliche Reihenfolge.</p>
          )}
        </Section>
      )}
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
