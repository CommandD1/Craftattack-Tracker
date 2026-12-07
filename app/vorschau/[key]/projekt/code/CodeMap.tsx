"use client";

import { useMemo } from "react";
import { numberFmt } from "@/lib/ui/format";
import { AREAS, COLUMNS, type Graph } from "./areas";

interface Box {
  id: string;
  col: number;
  label: string;
  sub?: string;
  /** Überschrift über dem Kasten (Bereich der Funktionen) */
  head?: string;
  node?: number;
  /** Farbe (Spalte der Landkarte), sonst wie `col` */
  tone?: number;
  area?: string;
}
type Line = { a: string; b: string; w: number };

const W = 184;
const GAP = 66;
const TOP = 40;

/** Kästen in Spalten mit Linien dazwischen; `on` hebt die Linien eines Kastens hervor */
function Columns({ heads, boxes, lines, on, rowH, label, onBox }: { heads: string[]; boxes: Box[]; lines: Line[]; on: Set<string> | null; rowH: number; label: string; onBox: (b: Box) => void }) {
  const pos = new Map<string, { x: number; y: number }>();
  const ys = heads.map(() => TOP);
  const titles: { x: number; y: number; text: string }[] = [];
  for (const b of boxes) {
    const x = 8 + b.col * (W + GAP);
    if (b.head) {
      titles.push({ x, y: ys[b.col] + 16, text: b.head });
      ys[b.col] += 24;
    }
    pos.set(b.id, { x, y: ys[b.col] });
    ys[b.col] += rowH;
  }
  const width = 16 + heads.length * W + (heads.length - 1) * GAP;
  const height = Math.max(...ys) + 12;
  const h = rowH - 8;
  const max = Math.max(1, ...lines.map((l) => l.w));
  const lit = (l: Line) => !on || (on.has(l.a) && on.has(l.b));
  return (
    <div className="cm-scroll" tabIndex={0} role="group" aria-label={label}>
      <div className="cm" style={{ width, height }}>
        <svg width={width} height={height} aria-hidden="true">
          {[...lines]
            .sort((a, b) => Number(lit(a)) - Number(lit(b)))
            .map((l) => {
              const p = pos.get(l.a);
              const q = pos.get(l.b);
              if (!p || !q) return null;
              const right = q.x > p.x;
              const same = q.x === p.x;
              const x1 = right || same ? p.x + W : p.x;
              const x2 = same ? q.x + W : right ? q.x : q.x + W;
              const bend = same ? 34 : right ? GAP / 2 : -GAP / 2;
              const y1 = p.y + h / 2;
              const y2 = q.y + h / 2;
              return (
                <path
                  key={`${l.a}>${l.b}`}
                  data-on={on && lit(l) ? "" : undefined}
                  data-off={on && !lit(l) ? "" : undefined}
                  strokeWidth={max > 1 ? 1 + 7 * Math.sqrt(l.w / max) : 1.3}
                  d={`M${x1} ${y1}C${x1 + bend} ${y1} ${x2 + (same ? bend : -bend)} ${y2} ${x2} ${y2}`}
                />
              );
            })}
        </svg>
        {heads.map((t, i) => (
          <b key={t} className="cm-head" style={{ left: 8 + i * (W + GAP), width: W }}>
            {t}
          </b>
        ))}
        {titles.map((t) => (
          <span key={`${t.x}${t.text}`} className="cm-sub" style={{ left: t.x, top: t.y - 12, width: W }}>
            {t.text}
          </span>
        ))}
        {boxes.map((b) => (
          <button
            key={b.id}
            type="button"
            className="cm-box"
            data-col={b.tone ?? b.col}
            data-off={on && !on.has(b.id) ? "" : undefined}
            style={{ left: pos.get(b.id)!.x, top: pos.get(b.id)!.y, width: W, height: h }}
            title={b.label}
            onClick={() => onBox(b)}
          >
            <span>{b.label}</span>
            {b.sub && <small>{b.sub}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Stufe 1: alle Bereiche. Links zeigt an, rechts sammelt, in der Mitte liegen die Daten. */
export function AreaMap({ g, area, sel, onArea }: { g: Graph; area: string[]; sel: string | null; onArea: (key: string) => void }) {
  const { boxes, lines } = useMemo(() => {
    const size = new Map<string, number>();
    for (const a of area) size.set(a, (size.get(a) ?? 0) + 1);
    const colOf = new Map(AREAS.map((a) => [a.key, a.col]));
    const sum = new Map<string, number>();
    for (const [a, b, k] of g.edges) {
      const x = area[a];
      const y = area[b];
      if (x === y || k === "l" || colOf.get(x) === -1 || colOf.get(y) === -1) continue;
      sum.set(`${x}>${y}`, (sum.get(`${x}>${y}`) ?? 0) + 1);
    }
    const sub = (k: string) => {
      const [one, many] = k === "d-dateien" ? ["Datei", "Dateien"] : k.startsWith("d-") ? ["Tabelle", "Tabellen"] : k.startsWith("x-") ? ["Adresse", "Adressen"] : ["Baustein", "Bausteine"];
      return `${numberFmt.format(size.get(k)!)} ${size.get(k) === 1 ? one : many}`;
    };
    return {
      boxes: AREAS.filter((a) => a.col >= 0 && size.get(a.key)).map((a): Box => ({ id: a.key, col: a.col, label: a.label, sub: sub(a.key), area: a.key })),
      lines: [...sum].map(([k, w]): Line => ({ a: k.split(">")[0], b: k.split(">")[1], w })),
    };
  }, [g, area]);
  const on = useMemo(() => (sel ? new Set([sel, ...lines.filter((l) => l.a === sel || l.b === sel).flatMap((l) => [l.a, l.b])]) : null), [sel, lines]);
  // Nur Linien am gewählten Bereich; ohne Auswahl die kräftigsten, sonst wird es wieder ein Knäuel
  const shown = sel ? lines.filter((l) => l.a === sel || l.b === sel) : lines.filter((l) => l.w >= 6 && Math.abs(colOf(l.a) - colOf(l.b)) === 1);
  return <Columns heads={COLUMNS} boxes={boxes} lines={shown} on={on} rowH={56} label="Landkarte der Bereiche" onBox={(b) => onArea(b.area!)} />;
}
const COL = new Map(AREAS.map((a) => [a.key, a.col]));
const colOf = (k: string) => COL.get(k) ?? -1;
const LABEL = new Map(AREAS.map((a) => [a.key, a.label]));

/**
 * Stufe 2: Ablauf ab einer Seite oder Funktion: Abschnitte → Auswertung → Tabellen und Dienste. Gezeigt wird nur, was
 * zur Sache gehört: Abschnitte der Seite und Funktionen, hinter denen Daten stehen. Kleine Rechen- und
 * Anzeigefunktionen fallen weg, ihre Verbindungen zählen für den, der sie aufruft.
 */
export function FlowMap({ g, area, root, sel, onPick }: { g: Graph; area: string[]; root: number; sel: number; onPick: (i: number) => void }) {
  const { boxes, lines, heads } = useMemo(() => {
    const N = g.nodes;
    const out = new Map<number, number[]>();
    for (const [a, b, k] of g.edges) if (k !== "l" && N[b].t !== "obj" && N[b].t !== "url" && !(N[b].n === "migrate" && N[b].f === "lib/core/db.ts")) (out.get(a) ?? out.set(a, []).get(a)!).push(b);
    const next = (i: number) => out.get(i) ?? [];
    const isCode = (i: number) => N[i].t === "code" && area[i] !== "helfer";
    const isData = (i: number) => N[i].t === "data" || N[i].t === "ext";
    const isFront = (i: number) => /^(app|components)\//.test(N[i].f);
    /** Tabellen und Dienste hinter einer Funktion, auch über andere Funktionen */
    const cache = new Map<number, Set<number>>();
    const behind = (from: number) => {
      const had = cache.get(from);
      if (had) return had;
      const seen = new Set([from]);
      const found = new Set<number>();
      for (const i of seen)
        for (const b of next(i)) {
          if (isData(b)) found.add(b);
          else if (N[b].t === "code") seen.add(b);
        }
      cache.set(from, found);
      return found;
    };
    // Spalte 2: bei Seiten die Abschnitte, sonst die direkt aufgerufenen Funktionen
    const front = N[root].t === "url" || isFront(root);
    const reached = new Set([root]);
    for (const i of reached) if (front || i === root) for (const b of next(i)) if (isCode(b) && (!front || isFront(b))) reached.add(b);
    const direct = (i: number) => next(i).some((b) => isData(b) || (isCode(b) && !isFront(b) && behind(b).size > 0));
    const wrapper = (i: number) => N[root].t === "url" && next(root).includes(i);
    const parts = new Set([...reached].filter((i) => i !== root && !wrapper(i) && (front ? (N[i].k === "Komponente" && N[i].f.startsWith("app/") && N[i].z >= 12) || direct(i) : behind(i).size > 0)));
    const L: Line[] = [];
    const logic = new Set<number>();
    const data = new Set<number>();
    const add = (a: number, b: number) => L.push({ a: `${a}`, b: `${b}`, w: 1 });
    for (const p of parts) add(root, p);
    for (const a of [root, ...parts]) {
      const walk = new Set([a]);
      const hits = new Set<number>();
      for (const i of walk)
        for (const b of next(i)) {
          if (isData(b)) {
            data.add(b);
            hits.add(b);
          } else if (!isCode(b) || parts.has(b) || b === root) continue;
          else if (reached.has(b)) walk.add(b);
          else if (behind(b).size) {
            logic.add(b);
            hits.add(b);
          }
        }
      for (const b of hits) add(a, b);
    }
    for (const a of logic)
      for (const b of behind(a)) {
        data.add(b);
        add(a, b);
      }
    const areaRank = new Map(AREAS.map((a, i) => [a.key, i]));
    // Abschnitte in der Reihenfolge im Quelltext, also ungefähr wie auf der Seite
    const order = (a: number, b: number) => areaRank.get(area[a])! - areaRank.get(area[b])! || N[a].f.localeCompare(N[b].f) || N[a].l - N[b].l || N[a].n.localeCompare(N[b].n, "de");
    const boxes: Box[] = [];
    const col = (c: number, ids: Iterable<number>) => {
      let last = "";
      for (const i of [...ids].sort(order)) {
        boxes.push({ id: `${i}`, col: c, tone: isData(i) ? 2 : Math.max(0, colOf(area[i])), label: N[i].n, node: i, head: area[i] !== last ? LABEL.get(area[i]) : undefined });
        last = area[i];
      }
    };
    boxes.push({ id: `${root}`, col: 0, label: N[root].n, node: root });
    col(1, parts);
    col(2, logic);
    col(3, data);
    return { boxes, lines: L, heads: [N[root].t === "url" ? "Adresse" : "Start", front ? "Abschnitte" : "Ruft direkt auf", front ? "Auswertung" : "Eine Ebene tiefer", "Tabellen und Dienste"] };
  }, [g, area, root]);
  // Weg durch den gewählten Kasten: alles davor und alles dahinter
  const on = useMemo(() => {
    if (sel === root || !boxes.some((b) => b.node === sel)) return null;
    const hit = new Set([`${sel}`]);
    const run = (from: "a" | "b", to: "a" | "b") => {
      const q = new Set([`${sel}`]);
      for (const i of q) for (const l of lines) if (l[from] === i) q.add(l[to]);
      for (const i of q) hit.add(i);
    };
    run("a", "b");
    run("b", "a");
    return hit;
  }, [sel, root, boxes, lines]);
  return <Columns heads={heads} boxes={boxes} lines={lines} on={on} rowH={38} label={`Ablauf von ${g.nodes[root].n}`} onBox={(b) => onPick(b.node!)} />;
}
