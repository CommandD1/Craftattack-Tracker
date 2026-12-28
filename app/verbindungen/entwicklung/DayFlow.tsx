"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";

export interface FlowPlayer {
  name: string;
  color: string;
}

const COL = 96;
const BAR = 12;
const SLOT = 6;
const GAP = 12;
const TOP = 30;
/** Spalten links und rechts außerhalb des Sichtbaren, damit beim Schieben nichts nachlädt */
const EXTRA = 3;

/**
 * Gruppen jedes Tages, waagerecht zum Schieben: Balken = Gruppe des Tages, jede Linie ein Spieler. Gezeichnet werden
 * nur die sichtbaren Tage (alle zusammen wären über 4.000 Elemente), auf dem Server nur der leere Rahmen.
 */
export function DayFlow({ days, missing, flow, players, selected }: { days: string[]; missing: boolean[]; flow: number[][][]; players: FlowPlayer[]; selected: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [tapped, setTapped] = useState<number | null>(null);
  const focus = hover ?? tapped ?? selected;

  const { at, height } = useMemo(() => {
    const cols = flow.map((groups) => {
      const pos = new Map<number, { y: number; group: number[] }>();
      let y = TOP;
      for (const group of groups) {
        for (const p of group) {
          pos.set(p, { y, group });
          y += SLOT;
        }
        y += GAP;
      }
      return pos;
    });
    const height = Math.max(...flow.map((groups) => TOP + groups.reduce((h, g) => h + g.length * SLOT + GAP, 0)));
    return { at: cols, height };
  }, [flow]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const a = Math.max(0, Math.floor(el.scrollLeft / COL) - EXTRA);
      const b = Math.min(days.length - 1, Math.ceil((el.scrollLeft + el.clientWidth) / COL) + EXTRA);
      setRange((r) => (r && r[0] === a && r[1] === b ? r : [a, b]));
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    queue();
    el.addEventListener("scroll", queue, { passive: true });
    const size = new ResizeObserver(queue);
    size.observe(el);
    return () => {
      el.removeEventListener("scroll", queue);
      size.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [days.length]);

  // Mit der Maus ziehen; Finger schieben von selbst
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button === 0) drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientX - d.x) > 4) {
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (d.moved) e.currentTarget.scrollLeft = d.left - (e.clientX - d.x);
  };
  const up = () => {
    // Der Klick nach dem Ziehen soll nichts auswählen: erst danach vergessen
    setTimeout(() => (drag.current = null), 0);
  };
  const pick = (p: number | null) => {
    if (!drag.current?.moved) setTapped((t) => (t === p ? null : p));
  };
  const jump = (n: number) => box.current?.scrollBy({ left: n * 7 * COL, behavior: "smooth" });

  const names = (group: number[]) => group.map((p) => players[p].name).join(", ");
  const shown = range ? days.slice(range[0], range[1] + 1).map((_, i) => range[0] + i) : [];
  const dim = (p: number) => (focus == null ? "" : p === focus ? " df--on" : " df--off");

  return (
    <div className="df">
      <div className="df-bar">
        <button type="button" onClick={() => jump(-1)} aria-label="Eine Woche zurück" title="Eine Woche zurück">
          <ChevronLeft size={18} aria-hidden />
        </button>
        <button type="button" onClick={() => jump(1)} aria-label="Eine Woche weiter" title="Eine Woche weiter">
          <ChevronRight size={18} aria-hidden />
        </button>
        <span className="df-focus" aria-live="polite">
          {focus != null && (
            <>
              <i style={{ background: players[focus].color }} aria-hidden /> {players[focus].name}
            </>
          )}
        </span>
      </div>
      <div className="df-scroll" ref={box} tabIndex={0} role="region" aria-label="Gruppen je Tag, seitlich schieben" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <svg width={(days.length - 1) * COL + BAR + 60} height={height} onClick={(e) => e.target === e.currentTarget && pick(null)}>
          {shown.map((d) => (
            <g key={d}>
              <text x={d * COL} y={16} className="df-day">
                {days[d]}
              </text>
              {missing[d] && (
                <rect x={d * COL} y={TOP} width={BAR} height={height - TOP} className="df-gap">
                  <title>{`${days[d]}: keine Daten`}</title>
                </rect>
              )}
              {[...at[d]].map(([p, a]) => {
                const b = at[d + 1]?.get(p);
                if (!b) return null;
                const x1 = d * COL + BAR;
                const x2 = (d + 1) * COL;
                const m = (x1 + x2) / 2;
                const y1 = a.y + SLOT / 2;
                const y2 = b.y + SLOT / 2;
                return (
                  <path key={p} d={`M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`} className={`df-line${dim(p)}`} style={{ stroke: players[p].color }} onPointerEnter={(e) => e.pointerType === "mouse" && setHover(p)} onPointerLeave={() => setHover(null)} onClick={() => pick(p)}>
                    <title>{players[p].name}</title>
                  </path>
                );
              })}
              {[...at[d]].map(([p, a]) => (
                <rect key={p} x={d * COL} y={a.y} width={BAR} height={SLOT} className={`df-slot${dim(p)}`} style={{ fill: players[p].color }} onPointerEnter={(e) => e.pointerType === "mouse" && setHover(p)} onPointerLeave={() => setHover(null)} onClick={() => pick(p)}>
                  <title>{`${players[p].name}, ${days[d]} – Gruppe: ${names(a.group)}`}</title>
                </rect>
              ))}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
