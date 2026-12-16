import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { getGroupFlow, type FlowGroup } from "@/lib/preview/groupFlow";
import "./gruppen.css";

export const metadata: Metadata = { title: "Gruppen-Entwicklung" };

const W = 1400;
const L = 20;
const R = 150;
const TOP = 40;
const BODY = 720;
const NW = 14;
const GAP = 12;

const dm = (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.`;

async function Inner(props: PageProps<"/vorschau/[key]/gruppen">) {
  const [root, sp, { state }] = await Promise.all([previewGate(props.params), props.searchParams, loadTracker()]);
  const flow = await getGroupFlow();
  const name = (id: string) => state.players[id]?.name ?? id;
  const all = new Set(flow.weeks.flatMap((w) => w.groups.flatMap((g) => g.members)));
  const pick = [...all]
    .filter((id) => state.players[id])
    .map((id) => ({ id, name: name(id), uuid: state.players[id].uuid, alias: state.players[id].twitchLogin ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const sel = typeof sp.spieler === "string" && all.has(sp.spieler) ? sp.spieler : null;
  const n = flow.weeks.length;

  // Spalten: Gruppen nach Linie sortiert (stabile Reihenfolge), gestapelt; Höhe = Mitglieder
  const maxTotal = Math.max(1, ...flow.weeks.map((w) => w.groups.reduce((a, g) => a + g.members.length, 0)));
  const maxGroups = Math.max(1, ...flow.weeks.map((w) => w.groups.length));
  const unit = (BODY - GAP * (maxGroups - 1)) / maxTotal;
  const H = TOP + BODY + 40;
  const colX = (k: number) => L + (n <= 1 ? 0 : (k * (W - L - R - NW)) / (n - 1));
  type Node = FlowGroup & { y: number; h: number; k: number; inOff: number; outOff: number };
  const cols: Node[][] = flow.weeks.map((w, k) => {
    let y = TOP;
    return [...w.groups]
      .sort((a, b) => a.line - b.line)
      .map((g) => {
        const node = { ...g, y, h: g.members.length * unit, k, inOff: 0, outOff: 0 };
        y += node.h + GAP;
        return node;
      });
  });

  // Flüsse zwischen benachbarten Wochen: gemeinsame Mitglieder
  const bands: { d: string; color: string; same: boolean; n: number; title: string; mine: boolean }[] = [];
  for (let k = 0; k + 1 < n; k++) {
    for (const a of cols[k]) {
      const set = new Set(a.members);
      for (const b of cols[k + 1]) {
        const shared = b.members.filter((m) => set.has(m));
        if (!shared.length) continue;
        const w = shared.length * unit;
        const x1 = colX(k) + NW;
        const x2 = colX(k + 1);
        const y1 = a.y + a.outOff;
        const y2 = b.y + b.inOff;
        a.outOff += w;
        b.inOff += w;
        const mx = (x1 + x2) / 2;
        bands.push({
          d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2} L${x2},${y2 + w} C${mx},${y2 + w} ${mx},${y1 + w} ${x1},${y1 + w} Z`,
          color: a.color,
          same: a.line === b.line,
          n: shared.length,
          title: `${shared.length} von „Gruppe um ${name(a.leader)}“ nach „Gruppe um ${name(b.leader)}“: ${shared.map(name).join(", ")}`,
          mine: !!sel && shared.includes(sel),
        });
      }
    }
  }
  const path = sel ? cols.flatMap((c) => c.filter((g) => g.members.includes(sel)).map((g) => [colX(g.k) + NW / 2, g.y + g.h / 2] as const)) : [];

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Gruppen-Entwicklung" tone="amethyst">
        <p className="lead">Wie sich die Gruppen von /verbindungen Woche für Woche verschieben.</p>
      </PageHead>
      <Section tone="paper">
        <div className="gf-bar">
          <PlayerPickNav players={pick} value={sel} base={`${root}/gruppen`} label="Spieler verfolgen" />
        </div>
        {n === 0 ? (
          <p>Noch keine Daten.</p>
        ) : (
          <div className="gf-wrap">
            <svg className="gf" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Gruppen je Woche">
              {flow.weeks.map((w, k) => (
                <text key={w.from} x={colX(k) + NW / 2} y={TOP - 14} className="gf__week" textAnchor={k === 0 ? "start" : k === n - 1 ? "end" : "middle"}>
                  {dm(w.from)}
                  <title>{`${dm(w.from)}–${dm(w.to)}`}</title>
                </text>
              ))}
              {bands.map((b, i) => (
                <path key={i} d={b.d} className={`gf__band${b.same ? " gf__band--same" : ""}${b.mine ? " gf__band--mine" : ""}`} style={{ fill: `var(${b.color})` }}>
                  <title>{b.title}</title>
                </path>
              ))}
              {cols.flat().map((g) => (
                <g key={`${g.k}-${g.line}`}>
                  <rect x={colX(g.k)} y={g.y} width={NW} height={Math.max(2, g.h)} className="gf__node" style={{ fill: `var(${g.color})` }}>
                    <title>{`Gruppe um ${name(g.leader)} (${g.members.length}): ${g.members.map(name).join(", ")}`}</title>
                  </rect>
                  {g.h >= 13 && (
                    <text x={colX(g.k) + NW + 4} y={g.y + Math.min(g.h / 2, 12) + 4} className="gf__name">
                      {name(g.leader)}
                    </text>
                  )}
                </g>
              ))}
              {path.length > 1 && <polyline points={path.map(([x, y]) => `${x},${y}`).join(" ")} className="gf__path" />}
              {path.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={5} className="gf__dot" />
              ))}
            </svg>
          </div>
        )}
        <p className="muted gf-note">Je Woche eigene Gruppen (Louvain, Standard-Einstellungen, Daten „CraftAttack“); Farbe = dieselbe Gruppe über die Wochen. Überfahren zeigt Mitglieder.</p>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/gruppen">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
