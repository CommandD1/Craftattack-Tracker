"use client";
import { useUrlState } from "@/lib/ui/useUrlState";
import { useMemo } from "react";
import { Seg } from "@/components/Seg";
import { headUrl, num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import { kindDash, type LinkKind } from "@/lib/community/connectionWeights";
import type { CommunityCtx } from "@/app/verbindungen/communityCtx";
import { PanZoomSvg } from "./PanZoomSvg";
import { AsTable } from "@/components/AsTable";

/**
 * Baum: dieselben gefilterten Verbindungen wie auf /verbindungen (Zeitraum, Daten, Verteilung,
 * Filter aus der Seitenleiste), aber ohne Gruppen und nur mit den stärksten Verbindungen.
 * - „Stärkste Verbindung“: jeder Spieler hängt an seinem stärksten Partner. Das ergibt mehrere Bäume; die Wurzel
 *   ist jeweils ein Paar, das sich gegenseitig am stärksten verbunden ist (ein Kreis aus zwei). Beide stehen oben
 *   nebeneinander, verbunden durch ihre gegenseitige Verbindung, und jeder hat seinen eigenen Ast darunter.
 * - „Spannbaum“: maximaler Spannbaum (Kruskal), ein Baum je zusammenhängendem Teil mit den stärksten Verbindungen,
 *   die alle zusammenhalten. Wurzel ist der gewählte Spieler, sonst der am stärksten verbundene.
 * Darstellung als Hierarchie (von oben nach unten) oder radial um die Wurzel.
 */

type Kind = "staerkste" | "spannbaum";
type Form = "hierarchie" | "radial";

const KINDS = [
  { key: "staerkste" as const, label: "Stärkste Verbindung", hint: "Jeder Spieler hängt an seinem stärksten Partner" },
  { key: "spannbaum" as const, label: "Spannbaum", hint: "Die stärksten Verbindungen, die alle zusammenhalten (maximaler Spannbaum)" },
];
const FORMS = [
  { key: "hierarchie" as const, label: "Hierarchie", hint: "Wurzel oben, Ebenen nach unten" },
  { key: "radial" as const, label: "Radial", hint: "Wurzel in der Mitte, Ebenen als Ringe" },
];

const KIND_VAR: Record<LinkKind, string> = {
  raid: "--twitch",
  shared: "--diamond",
  costream: "--redstone",
  voice: "--amethyst",
  title: "--grass",
  msgs: "--gold",
  shelf: "--pink",
  clan: "--dirt",
};

interface TNode {
  id: string;
  parent: string | null;
  /** Verbindung zum Elternteil */
  weight: number;
  kind: LinkKind | null;
  children: string[];
  /** Wurzel-Paar: der andere, der ihn ebenfalls als stärkste Verbindung hat (weight/kind = ihre Verbindung) */
  partner: string | null;
}

/** Elternteil je Spieler für beide Baumarten */
function buildTree(c: CommunityCtx, kind: Kind): Map<string, TNode> {
  const edges = c.weighted.filter((e) => e.weight > 0);
  const total = new Map<string, number>();
  for (const e of edges) {
    total.set(e.a, (total.get(e.a) ?? 0) + e.weight);
    total.set(e.b, (total.get(e.b) ?? 0) + e.weight);
  }
  const t = new Map<string, TNode>();
  const node = (id: string) => t.get(id) ?? t.set(id, { id, parent: null, weight: 0, kind: null, children: [], partner: null }).get(id)!;
  for (const id of total.keys()) node(id);

  if (kind === "staerkste") {
    // Feste Reihenfolge aller Verbindungen (Stärke, dann Paar-Schlüssel): so zeigen höchstens zwei Spieler
    // gegenseitig aufeinander, nie drei oder mehr im Kreis
    const best = new Map<string, { to: string; weight: number; kind: LinkKind; key: string }>();
    for (const e of edges) {
      const key = e.a < e.b ? `${e.a}|${e.b}` : `${e.b}|${e.a}`;
      for (const [x, y] of [
        [e.a, e.b],
        [e.b, e.a],
      ]) {
        const cur = best.get(x);
        if (!cur || e.weight > cur.weight || (e.weight === cur.weight && key > cur.key)) best.set(x, { to: y, weight: e.weight, kind: e.kind, key });
      }
    }
    for (const [x, b] of best) {
      // gegenseitig am stärksten: beide sind Wurzel, als Paar
      if (best.get(b.to)?.to === x) Object.assign(node(x), { partner: b.to, weight: b.weight, kind: b.kind });
      else Object.assign(node(x), { parent: b.to, weight: b.weight, kind: b.kind });
    }
  } else {
    // Kruskal, stärkste zuerst
    const up = new Map<string, string>();
    const find = (x: string): string => {
      let r = x;
      while (up.has(r)) r = up.get(r)!;
      return r;
    };
    const adj = new Map<string, { to: string; weight: number; kind: LinkKind }[]>();
    for (const e of [...edges].sort((a, b) => b.weight - a.weight)) {
      const ra = find(e.a);
      const rb = find(e.b);
      if (ra === rb) continue;
      up.set(ra, rb);
      (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push({ to: e.b, weight: e.weight, kind: e.kind });
      (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push({ to: e.a, weight: e.weight, kind: e.kind });
    }
    // Wurzel je Teil: gewählter Spieler, sonst der am stärksten verbundene; dann von dort aus aufhängen
    const done = new Set<string>();
    const starts = [...total.keys()].sort((a, b) => (a === c.focus ? -1 : b === c.focus ? 1 : (total.get(b) ?? 0) - (total.get(a) ?? 0)));
    for (const r of starts) {
      if (done.has(r)) continue;
      done.add(r);
      const queue = [r];
      while (queue.length) {
        const x = queue.shift()!;
        for (const y of adj.get(x) ?? []) {
          if (done.has(y.to)) continue;
          done.add(y.to);
          Object.assign(node(y.to), { parent: x, weight: y.weight, kind: y.kind });
          queue.push(y.to);
        }
      }
    }
  }
  for (const n of t.values()) if (n.parent) node(n.parent).children.push(n.id);
  return t;
}

interface Placed {
  id: string;
  x: number;
  y: number;
  depth: number;
}

/**
 * Positionen: Blätter der Reihe nach, Eltern mittig über ihren Kindern; Bäume nebeneinander (größte zuerst). Ein
 * Wurzel-Paar steht nebeneinander (Hierarchie) bzw. nahe der Mitte gegenüber (radial), jeder über seinem Ast.
 */
function place(t: Map<string, TNode>, form: Form) {
  const size = new Map<string, number>();
  const sizeOf = (id: string): number => size.get(id) ?? size.set(id, 1 + t.get(id)!.children.reduce((a, ch) => a + sizeOf(ch), 0)).get(id)!;
  for (const n of t.values()) n.children.sort((a, b) => sizeOf(b) - sizeOf(a));
  // Wurzeln: Paare (größerer Ast zuerst) oder einzeln
  const groups: string[][] = [];
  const seen = new Set<string>();
  for (const n of t.values()) {
    if (n.parent || seen.has(n.id)) continue;
    seen.add(n.id);
    if (n.partner && t.has(n.partner)) {
      seen.add(n.partner);
      groups.push([n.id, n.partner].sort((a, b) => sizeOf(b) - sizeOf(a)));
    } else groups.push([n.id]);
  }
  const groupSize = (g: string[]) => g.reduce((a, id) => a + sizeOf(id), 0);
  groups.sort((a, b) => groupSize(b) - groupSize(a));

  const pos = new Map<string, Placed>();
  const named = new Set<string>();
  if (form === "hierarchie") {
    const SLOT = 34;
    const ROW = 78;
    let leaf = 0;
    let maxDepth = 0;
    const walk = (id: string, depth: number): number => {
      const n = t.get(id)!;
      maxDepth = Math.max(maxDepth, depth);
      const x = n.children.length ? n.children.map((ch) => walk(ch, depth + 1)).reduce((a, b) => a + b, 0) / n.children.length : leaf++ * SLOT;
      pos.set(id, { id, x, y: depth * ROW, depth });
      return x;
    };
    for (const g of groups) {
      g.forEach((r, i) => {
        if (i > 0) leaf += 0.4; // etwas Luft zwischen den beiden Ästen eines Paars
        const first = leaf;
        walk(r, 0);
        // Name unter der Wurzel nur, wenn ihr Ast breit genug ist (sonst im Tooltip)
        if ((leaf - first) * SLOT >= 90) named.add(r);
      });
      leaf += 0.9; // Abstand zwischen Bäumen
    }
    return { pos, groups, named, w: Math.max(1, leaf) * SLOT + 40, h: maxDepth * ROW + 80, ox: 30, oy: 34 };
  }
  // Radial: je Baum ein Kreis, Blätter gleichmäßig auf dem Umfang, Ebenen als Ringe; Kreise in Zeilen
  const RING = 64;
  const WIDTH = 1100;
  let cx = 0;
  let cy = 0;
  let rowH = 0;
  let maxW = 0;
  for (const g of groups) {
    // Paar: beide einen halben Ring von der Mitte, ihre Äste ab da nach außen
    const inner = g.length > 1 ? 0.5 : 0;
    const leaves: string[] = [];
    let depth = 0;
    const collect = (id: string, d: number) => {
      depth = Math.max(depth, d);
      const n = t.get(id)!;
      if (!n.children.length) leaves.push(id);
      for (const ch of n.children) collect(ch, d + 1);
    };
    for (const r of g) collect(r, 0);
    const R = (Math.max(1, depth) + inner) * RING + 30;
    if (cx + 2 * R > WIDTH && cx > 0) {
      cx = 0;
      cy += rowH;
      rowH = 0;
    }
    const mx = cx + R;
    const my = cy + R;
    const angle = new Map<string, number>();
    leaves.forEach((id, i) => angle.set(id, (i / leaves.length) * 2 * Math.PI - Math.PI / 2));
    const ang = (id: string): number => {
      const n = t.get(id)!;
      if (angle.has(id)) return angle.get(id)!;
      const a = n.children.map(ang).reduce((s, v) => s + v, 0) / n.children.length;
      angle.set(id, a);
      return a;
    };
    const walk = (id: string, d: number) => {
      const a = ang(id);
      const r = (d + inner) * RING;
      pos.set(id, { id, x: mx + Math.cos(a) * r, y: my + Math.sin(a) * r, depth: d });
      for (const ch of t.get(id)!.children) walk(ch, d + 1);
    };
    for (const r of g) {
      walk(r, 0);
      named.add(r);
    }
    cx += 2 * R;
    rowH = Math.max(rowH, 2 * R);
    maxW = Math.max(maxW, cx);
  }
  return { pos, groups, named, w: Math.max(maxW, 200), h: cy + rowH, ox: 10, oy: 10 };
}

/** Strichart der Verbindung; gestrichelt ohne runde Enden, sonst laufen die Lücken zu */
const dash = (k: LinkKind, w: number) => {
  const d = kindDash(k, w);
  return d.length ? { strokeDasharray: d.join(" "), strokeLinecap: "butt" as const } : {};
};

export default function TreeView({ c }: { c: CommunityCtx }) {
  const [kind, setKind] = useUrlState<Kind>("baum", "staerkste", ["staerkste", "spannbaum"]);
  const [form, setForm] = useUrlState<Form>("form", "hierarchie", ["hierarchie", "radial"]);
  const tree = useMemo(() => buildTree(c, kind), [c.weighted, c.focus, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const { pos, groups, named, w, h, ox, oy } = useMemo(() => place(tree, form), [tree, form]);
  const maxW = Math.max(1, ...[...tree.values()].map((n) => n.weight));

  // Gewählter Spieler: Weg zur Wurzel und alles darunter hervorheben
  const lit = useMemo(() => {
    if (!c.focus || !tree.has(c.focus)) return null;
    const set = new Set<string>();
    let top = c.focus;
    for (let x: string | null = c.focus; x; x = tree.get(x)?.parent ?? null) {
      set.add(x);
      top = x;
    }
    // Wurzel-Paar: der Partner gehört zum Weg dazu
    const partner = tree.get(top)?.partner;
    if (partner) set.add(partner);
    const down = (id: string) => {
      set.add(id);
      for (const ch of tree.get(id)!.children) down(ch);
    };
    down(c.focus);
    return set;
  }, [tree, c.focus]);

  const curve = (a: Placed, b: Placed) => {
    if (form === "hierarchie") {
      const my = (a.y + b.y) / 2;
      return `M${a.x},${a.y} C${a.x},${my} ${b.x},${my} ${b.x},${b.y}`;
    }
    return `M${a.x},${a.y} L${b.x},${b.y}`;
  };

  const baseH = h + oy * 2 + 40;
  const baseW = Math.min(w + ox * 2, Math.max(baseH * 1.6, 1400));
  return (
    <div className="tv">
      <div className="tv-bar">
        <Seg label="Baum" caption="Baum" items={KINDS} value={kind} onPick={setKind} />
        <Seg label="Form" caption="Form" items={FORMS} value={form} onPick={setForm} />
        <span className="muted num">
          {num(tree.size)} Spieler · {num(groups.length)} {groups.length === 1 ? "Baum" : "Bäume"}
        </span>
      </div>
      {/* Start: ganze Höhe, aber höchstens etwa 1400 Einheiten breit (Köpfe lesbar); der Rest per Ziehen/Zoomen */}
      <div className="tv-stage radial" style={{ aspectRatio: `${baseW} / ${baseH}` }}>
        <PanZoomSvg base={{ x: -ox, y: -oy - 40, w: baseW, h: baseH }} className="radial__svg tv-svg" label="Baumgraph der stärksten Verbindungen. Spieler über die Suche wählen, Werte in der Tabelle darunter">
          <g fill="none" strokeLinecap="round">
            {[...tree.values()].map((n) => {
              if (!n.parent) return null;
              const a = pos.get(n.parent);
              const b = pos.get(n.id);
              if (!a || !b) return null;
              const t = Math.log1p(n.weight) / Math.log1p(maxW);
              const on = !lit || (lit.has(n.id) && lit.has(n.parent));
              return <path key={n.id} d={curve(a, b)} stroke={`var(${KIND_VAR[n.kind!]})`} strokeWidth={1 + 4 * t} {...dash(n.kind!, 1 + 4 * t)} opacity={on ? 0.35 + 0.6 * t : 0.08} />;
            })}
            {/* Wurzel-Paare: ihre gegenseitige Verbindung als Bogen zwischen beiden */}
            {[...tree.values()].map((n) => {
              if (!n.partner || n.id > n.partner) return null;
              const a = pos.get(n.id);
              const b = pos.get(n.partner);
              if (!a || !b) return null;
              const t = Math.log1p(n.weight) / Math.log1p(maxW);
              const on = !lit || (lit.has(n.id) && lit.has(n.partner));
              const lift = form === "hierarchie" ? Math.min(40, 10 + Math.abs(b.x - a.x) * 0.15) : 0;
              return (
                <path
                  key={`paar-${n.id}`}
                  d={`M${a.x},${a.y} Q${(a.x + b.x) / 2},${(a.y + b.y) / 2 - lift} ${b.x},${b.y}`}
                  stroke={`var(${KIND_VAR[n.kind!]})`}
                  strokeWidth={2 + 4 * t}
                  {...dash(n.kind!, 2 + 4 * t)}
                  opacity={on ? 0.5 + 0.5 * t : 0.08}
                />
              );
            })}
          </g>
          {[...pos.values()].map((p) => {
            const n = tree.get(p.id)!;
            const nd = c.byId.get(p.id);
            const root = !n.parent;
            const sz = root ? 30 : 22;
            const on = !lit || lit.has(p.id);
            return (
              <g
                key={p.id}
                className="tv-node"
                data-focus={p.id === c.focus || undefined}
                opacity={on ? 1 : 0.2}
                transform={`translate(${p.x},${p.y})`}
                onClick={() => c.select(p.id === c.focus ? "" : p.id)}
              >
                <title>
                  {nd?.name ?? p.id}
                  {n.parent
                    ? ` → ${c.name(n.parent)} (${num(Math.round(n.weight))} P.)`
                    : n.partner
                      ? ` ↔ ${c.name(n.partner)} (${num(Math.round(n.weight))} P., gegenseitig am stärksten)`
                      : " · Wurzel"}
                </title>
                <rect x={-sz / 2 - 2} y={-sz / 2 - 2} width={sz + 4} height={sz + 4} />
                <image href={headUrl(nd?.uuid, 32, p.id)} x={-sz / 2} y={-sz / 2} width={sz} height={sz} />
                {root && named.has(p.id) && (
                  <text y={sz / 2 + 14} textAnchor="middle">
                    {nd?.name ?? p.id}
                  </text>
                )}
              </g>
            );
          })}
        </PanZoomSvg>
      </div>
      <AsTable
        label="Stärkste Verbindung je Spieler"
        head={["Spieler", "Hängt an", "Punkte"]}
        nums={[2]}
        rows={() => [...tree.values()].sort((a, b) => b.weight - a.weight).map((n) => ({ key: n.id, href: playerHref(n.id), cells: [c.name(n.id), n.parent ? c.name(n.parent) : n.partner ? `${c.name(n.partner)} (gegenseitig)` : "Wurzel", num(Math.round(n.weight))] }))}
      />
    </div>
  );
}
