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

/** Spalten der Zeitleiste: Tage seit Beginn (ab 1), letzte offen */
const BUCKETS: { from: number; to: number; label: string }[] = [
  { from: 1, to: 1, label: "Tag 1" },
  { from: 2, to: 2, label: "Tag 2" },
  { from: 3, to: 3, label: "Tag 3" },
  { from: 4, to: 7, label: "Tag 4–7" },
  { from: 8, to: 14, label: "Woche 2" },
  { from: 15, to: 30, label: "Tag 15–30" },
  { from: 31, to: 60, label: "Tag 31–60" },
  { from: 61, to: Infinity, label: "danach" },
];
const bucketOf = (day0: number) => {
  const d = Math.floor(day0) + 1;
  return Math.max(0, BUCKETS.findIndex((b) => d >= b.from && d <= b.to));
};
/** So viele feste Reihenfolgen in der Liste */
const RULES = 14;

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

  // je Kategorie und Spalte die Fortschritte: ohne Spieler nach Median, mit Spieler nach seinem Zeitpunkt (offene am Median)
  const rows = ADV_CATEGORIES.map((c) => {
    const cells = BUCKETS.map(() => [] as { n: PathNode; at: number }[]);
    for (const n of data.nodes.filter((n) => n.cat === c.key)) {
      const at = mine?.[n.id] !== undefined ? dayOf(mine[n.id]) : n.med;
      cells[bucketOf(at)].push({ n, at });
    }
    for (const l of cells) l.sort((u, v) => u.at - v.at);
    return { ...c, cells };
  }).filter((r) => r.cells.some((l) => l.length));
  const before = new Map<string, string[]>();
  for (const e of data.edges) before.set(e.b, [...(before.get(e.b) ?? []), e.a]);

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
          <table className="fp-tl">
            <thead>
              <tr>
                <th />
                {BUCKETS.map((b) => (
                  <th key={b.label} scope="col">
                    {b.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row">{r.label}</th>
                  {r.cells.map((l, k) => (
                    <td key={k}>
                      {l.map(({ n }) => {
                        const e = early(n);
                        const pre = (before.get(n.id) ?? []).map((id) => byId.get(id)?.title).filter(Boolean);
                        return (
                          <Link
                            key={n.id}
                            href={advHref(n.id, me)}
                            className={`fp-ic${mine ? (e ? ` is-${e === "früh" ? "early" : e === "spät" ? "late" : "got"}` : " is-open") : ""}`}
                            title={`${n.title}: meist Tag ${fmt(n.med + 1)} (Hälfte zwischen Tag ${fmt(n.q1 + 1)} und ${fmt(n.q3 + 1)}), ${n.n} Spieler${
                              mine?.[n.id] !== undefined ? ` · ${name(me!)}: Tag ${fmt(dayOf(mine[n.id]) + 1)}` : mine ? ` · ${name(me!)}: noch nicht` : ""
                            }${pre.length ? ` · meist erst nach: ${pre.join(", ")}` : ""}`}
                          >
                            <AdvIcon index={n.icon} size={32} />
                          </Link>
                        );
                      })}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="fp-legend" aria-label="Legende">
          {me ? (
            <>
              <li><i className="fp-k fp-k--early" /> früher als die meisten</li>
              <li><i className="fp-k fp-k--got" /> üblich</li>
              <li><i className="fp-k fp-k--late" /> später</li>
              <li><i className="fp-k fp-k--open" /> noch nicht (am üblichen Tag)</li>
            </>
          ) : (
            <li>Spalte = Tag, an dem die Hälfte der Spieler ihn hatte</li>
          )}
        </ul>
        <Explain>
          Nur Fortschritte mit Zeitpunkt (Feed oder im Ingame-Chat gelesen), die mindestens 10 Spieler haben. Mit Spieler stehen seine
          Fortschritte an seinem Tag. Feste Reihenfolge nur, wo das Spiel sie nicht vorgibt und sie fester ist, als die üblichen Zeitpunkte
          erwarten lassen.
        </Explain>
      </Section>
      {data.edges.length > 0 && (
        <Section tone="paper" title="Feste Reihenfolgen">
          <ul className="fp-rules">
            {[...data.edges]
              .sort((x, y) => y.lift - x.lift)
              .slice(0, RULES)
              .map((e) => {
                const a = byId.get(e.a), b = byId.get(e.b);
                if (!a || !b) return null;
                const broke = mine && mine[e.a] !== undefined && mine[e.b] !== undefined && mine[e.b] < mine[e.a];
                return (
                  <li key={`${e.a}|${e.b}`} className={broke ? "is-x" : undefined} title={`${fmt(e.share * 100)} % von ${e.n} Spielern`}>
                    <Link href={advHref(a.id, me)}><AdvIcon index={a.icon} size={28} /></Link>
                    <span aria-label="vor">→</span>
                    <Link href={advHref(b.id, me)}><AdvIcon index={b.icon} size={28} /></Link>
                    <span className="fp-rules__t">{a.title} vor {b.title}</span>
                  </li>
                );
              })}
          </ul>
        </Section>
      )}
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
