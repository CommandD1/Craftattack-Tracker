"use client";

import { useUrlState } from "@/lib/ui/useUrlState";
import { Anchor, ChevronLeft, ChevronRight, Shuffle } from "lucide-react";
import { Fragment, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Seg } from "@/components/Seg";
import type { StoryRole } from "@/lib/community/groupStory";
import { GroupChip, type ChipGroup } from "./GroupChip";
import { smoothScroll } from "@/lib/ui/reducedMotion";

export interface ChartPlayer {
  name: string;
  role: StoryRole;
  /** [Gruppe, erster Tag, letzter Tag] */
  stays: [number, number, number][];
  /** [Tag, Gruppe mit den meisten Kontakten (-1 = keine), stärkste Partner als Index in `players`] */
  days: [number, number, number[]][];
}
/** Zwei Gruppen sind in diesem Zeitraum zusammen */
export type Pair = [a: number, b: number, from: number, to: number];

const COL = 18;
const ROW = 15;
const LANE = 34;
const THICK: Record<StoryRole, number> = { kern: 13, mitglied: 9, springer: 5 };
const ORDER: Record<StoryRole, number> = { kern: 0, mitglied: 1, springer: 2 };
const SHOW = [
  { key: "alle", label: "Alle" },
  { key: "wechsel", label: "Gewechselt", hint: "Wer seine Gruppe gewechselt hat" },
  { key: "kern", label: "Kern", hint: "Fast nur mit der eigenen Gruppe" },
  { key: "springer", label: "Springer", hint: "Überwiegend mit anderen Gruppen" },
] as const;
type Show = (typeof SHOW)[number]["key"];

interface Row {
  p: number;
  y: number;
  from: number;
  to: number;
}

/** Spuren, Zeilen und Wechsel-Pfeile */
function layout(groups: ChipGroup[], players: ChartPlayer[], days: string[], show: Show, selected: number | null) {
    const visible = (p: ChartPlayer, i: number) => i === selected || show === "alle" || (show === "wechsel" ? p.stays.length > 1 : p.role === show);
    // Mit gewähltem Spieler nur die Gruppen, in denen er war
    const his = selected != null && show === "alle" ? new Set(players[selected].stays.map((s) => s[0])) : null;
    const at = new Map<string, Row>();
    let y = 0;
    const lanes = groups.flatMap((_, g) => {
      if (his?.size && !his.has(g)) return [];
      const list = players
        .map((p, i) => ({ p, i, own: p.stays.filter((s) => s[0] === g) }))
        .filter((x) => x.own.length && visible(x.p, x.i))
        .sort((a, b) => ORDER[a.p.role] - ORDER[b.p.role] || a.own[0][1] - b.own[0][1]);
      if (!list.length) return [];
      const top = y;
      y += LANE;
      const rows = list.map(({ i, own }): Row => {
        const row = { p: i, y, from: own[0][1], to: own.at(-1)![2] };
        at.set(`${i}|${g}`, row);
        y += ROW;
        return row;
      });
      y += 8;
      return [{ g, top, rows }];
    });
    const moves = players.flatMap((p, i) =>
      p.stays.slice(1).flatMap((s, k) => {
        const a = at.get(`${i}|${p.stays[k][0]}`);
        const b = at.get(`${i}|${s[0]}`);
        if (!a || !b) return [];
        const x1 = (p.stays[k][2] + 1) * COL;
        const x2 = s[1] * COL - 2;
        const y1 = a.y + ROW / 2;
        const y2 = b.y + ROW / 2;
        const bend = Math.max(24, (x2 - x1) / 2);
        return [{ p: i, d: `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`, color: groups[s[0]].color, title: `${p.name}: ab ${days[s[1]]}` }];
      }),
    );
    return { lanes, height: y, moves };
}

/**
 * Verlauf je Tag: jede Gruppe hat eine feste Spur, jeder Spieler eine Zeile darin. Ein Kästchen ist ein Tag mit Kontakt,
 * seine Farbe die Gruppe, mit der er an dem Tag am meisten zu tun hatte. Wechsel sind Pfeile zwischen den Spuren.
 */
export function StoryChart({ days, missing, groups, players, pairs, selected }: { days: string[]; missing: boolean[]; groups: ChipGroup[]; players: ChartPlayer[]; pairs: Pair[]; selected: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const [show, setShow] = useUrlState<Show>("zeigen", "alle", SHOW.map((s) => s.key));
  const [picked, setPicked] = useState<number | null>(null);
  const [cell, setCell] = useState<{ p: number; day: number } | null>(null);
  const focus = picked ?? selected;
  const width = days.length * COL;

  const { lanes, height, moves } = useMemo(() => layout(groups, players, days, show, selected), [groups, players, show, selected, days]);

  /** Kästchen einer Zeile, je Farbe ein Pfad */
  const cells = (g: number, r: Row) => {
    const p = players[r.p];
    const h = THICK[p.role];
    const by = new Map<number, string>();
    for (const [d, met] of p.days) {
      if (!p.stays.some((s) => s[0] === g && s[1] <= d && d <= s[2])) continue;
      by.set(met, `${by.get(met) ?? ""}M${d * COL + 1},${r.y + (ROW - h) / 2}h${COL - 2}v${h}h${2 - COL}z`);
    }
    return [...by];
  };

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button === 0) drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) {
      if (!d.moved && Math.abs(e.clientX - d.x) > 4) {
        d.moved = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      if (d.moved) e.currentTarget.scrollLeft = d.left - (e.clientX - d.x);
      return;
    }
    if (e.pointerType === "mouse") setCell(find(e.clientX, e.clientY));
  };
  const up = () => setTimeout(() => (drag.current = null), 0);
  const find = (cx: number, cy: number) => {
    const svg = box.current?.querySelector("svg")?.getBoundingClientRect();
    if (!svg) return null;
    const y = cy - svg.top;
    const row = lanes.flatMap((l) => l.rows).find((r) => y >= r.y && y < r.y + ROW);
    return row ? { p: row.p, day: Math.max(0, Math.min(days.length - 1, Math.floor((cx - svg.left) / COL))) } : null;
  };
  const jump = (n: number) => box.current?.scrollBy({ left: n * 14 * COL, behavior: smoothScroll() });
  const pick = (p: number | null) => setPicked((x) => (x === p ? null : p));

  /** Pfeiltasten: Tag für Tag durch die Zeile des gewählten Spielers */
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const p = focus ?? cell?.p;
    if (!step || p == null) return;
    e.preventDefault();
    const day = cell?.p === p ? Math.max(0, Math.min(days.length - 1, cell.day + step)) : (players[p].days.at(step > 0 ? 0 : -1)?.[0] ?? 0);
    setCell({ p, day });
    const el = e.currentTarget;
    const x = day * COL;
    if (x < el.scrollLeft || x + COL > el.scrollLeft + el.clientWidth) el.scrollLeft = x - el.clientWidth / 2;
  };

  const info = cell && players[cell.p].days.find((d) => d[0] === cell.day);
  const off = (p: number) => (focus != null && p !== focus ? "gs-off" : undefined);

  return (
    <div className="gs-chart">
      <div className="gs-bar">
        <Seg label="Spieler zeigen" items={SHOW} value={show} onPick={setShow} />
        <span className="gs-key">
          <span>
            <i style={{ height: 13 }} /> <Anchor size={14} aria-hidden /> Kern
          </span>
          <span>
            <i style={{ height: 5, background: "linear-gradient(90deg, var(--redstone) 33%, var(--gold) 33% 66%, var(--diamond) 66%)" }} /> <Shuffle size={14} aria-hidden /> Springer
          </span>
          <span title="Die Farbe eines Tages ist die Gruppe, mit der der Spieler am meisten zu tun hatte">Farbe = mit welcher Gruppe</span>
        </span>
        <span className="gs-nav">
          <button type="button" onClick={() => jump(-1)} aria-label="Zwei Wochen zurück">
            <ChevronLeft size={18} aria-hidden />
          </button>
          <button type="button" onClick={() => jump(1)} aria-label="Zwei Wochen weiter">
            <ChevronRight size={18} aria-hidden />
          </button>
        </span>
      </div>
      <p className="gs-info" aria-live="polite">
        {cell ? (
          <>
            <b>{players[cell.p].name}</b>, {days[cell.day]}: {info ? `mit ${info[2].map((q) => players[q].name).join(", ")}` : missing[cell.day] ? "keine Daten" : "kein Kontakt"} {info && info[1] >= 0 && <GroupChip g={groups[info[1]]} />}
          </>
        ) : (
          <span className="muted">Tag antippen zeigt, mit wem jemand unterwegs war.</span>
        )}
      </p>
      <div className="gs-grid">
        <div className="gs-names" style={{ height }}>
          {lanes.map((l) => (
            <Fragment key={l.g}>
              <div className="gs-lane" style={{ top: l.top, height: LANE }}>
                <GroupChip g={groups[l.g]} />
              </div>
              {l.rows.map((r) => {
                const p = players[r.p];
                return (
                  <button key={r.p} type="button" style={{ top: r.y, height: ROW }} className={off(r.p)} aria-pressed={focus === r.p} onClick={() => pick(r.p)} title={p.role === "kern" ? `${p.name}: Kern` : p.role === "springer" ? `${p.name}: Springer` : p.name}>
                    {p.role === "kern" ? <Anchor size={11} aria-label="Kern" /> : p.role === "springer" ? <Shuffle size={11} aria-label="Springer" /> : <span className="gs-noicon" />}
                    <span>{p.name}</span>
                  </button>
                );
              })}
            </Fragment>
          ))}
        </div>
        <div className="gs-scroll" ref={box} tabIndex={0} role="region" aria-label="Verlauf je Tag. Links einen Spieler wählen, dann mit den Pfeiltasten durch seine Tage" onKeyDown={keys} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => !drag.current && setCell(null)}>
          <svg
            width={width}
            height={height}
            onClick={(e) => {
              if (drag.current?.moved) return;
              const c = find(e.clientX, e.clientY);
              setCell(c);
              if (c && c.p !== focus) setPicked(c.p);
              else if (!c) setPicked(null);
            }}
          >
            <defs>
              <marker id="gs-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" className="gs-arrow" />
              </marker>
            </defs>
            {missing.map((m, d) => m && <rect key={d} x={d * COL} y={0} width={COL} height={height} className="gs-gap" />)}
            {lanes.map((l) => (
              <g key={l.g} style={{ "--g": groups[l.g].color } as CSSProperties}>
                <rect x={0} y={l.top + LANE - 4} width={width} height={l.rows.length * ROW + 8} className="gs-band" />
                {days.map((d, i) => i % 7 === 0 && <text key={i} x={i * COL + 1} y={l.top + 12} className="gs-day">{d}</text>)}
                {pairs.map(([a, b, from, to]) => {
                  const other = a === l.g ? b : b === l.g ? a : -1;
                  if (other < 0) return null;
                  return (
                    <rect key={`${a}-${b}-${from}`} x={from * COL} y={l.top + 18} width={(to - from + 1) * COL} height={8} style={{ fill: groups[other].color }} className="gs-pair">
                      <title>{`${days[from]}–${days[to]} zusammen mit der Gruppe ${groups[other].members.slice(0, 2).map((m) => m.name).join(", ")}`}</title>
                    </rect>
                  );
                })}
                {l.rows.map((r) => (
                  <g key={r.p} className={off(r.p)}>
                    <line x1={r.from * COL} x2={(r.to + 1) * COL} y1={r.y + ROW / 2} y2={r.y + ROW / 2} className="gs-line" />
                    {cells(l.g, r).map(([met, d]) => (
                      <path key={met} d={d} style={{ fill: met < 0 ? "var(--ga-none)" : groups[met].color }} />
                    ))}
                  </g>
                ))}
              </g>
            ))}
            {cell && lanes.flatMap((l) => l.rows.filter((r) => r.p === cell.p && cell.day >= r.from && cell.day <= r.to).map((r) => <rect key={l.g} x={cell.day * COL} y={r.y} width={COL} height={ROW} className="gs-cur" />))}
            {moves.map((m) => (
              <path key={m.d} d={m.d} className={`gs-move${off(m.p) ? " gs-off" : ""}`} markerEnd="url(#gs-arrow)">
                <title>{m.title}</title>
              </path>
            ))}
          </svg>
        </div>
      </div>
    </div>
  );
}
