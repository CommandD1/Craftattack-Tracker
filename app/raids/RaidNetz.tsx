"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { num } from "@/lib/ui/format";
import type { RaidNetzData } from "@/lib/community/raidNetwork";
import "./raidnetz.css";
import { AsTable } from "@/components/AsTable";


const tz = "Europe/Berlin";
const fmtDay = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: tz });
const fmtClock = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: tz });
const fmtFull = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: tz });
const fmtKey = new Intl.DateTimeFormat("sv-SE", { timeZone: tz });
const fmtWall = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: tz });

const LEFT = 12;
const TOP = 34;
const HEIGHT = 600;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Mindestens so viel Zeit bleibt sichtbar */
const MIN_SPAN = 20 * 60_000;
/** Raster-Schritte, vom feinsten zum gröbsten */
const STEPS = [15 * 60_000, 30 * 60_000, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY];

const wall = (t: number) => {
  const [h, m, sec] = fmtWall.format(new Date(t)).split(":").map(Number);
  return ((h * 60 + m) * 60 + sec) * 1000 + (t % 1000);
};

/** Mitternacht Berlin vor/bei t (an Tagen mit Zeitumstellung eine Stunde nachgezogen) */
function berlinMidnight(t: number): number {
  let g = t - wall(t);
  const w = wall(g);
  if (w > 12 * HOUR) g += DAY - w;
  else g -= w;
  return g;
}

function treffpunktHref(t: number, player: string): string {
  const d = new Date(t);
  return `/treffpunkt?tag=${fmtKey.format(d)}&zeit=${fmtClock.format(d)}&spieler=${encodeURIComponent(player)}`;
}

type Tip = { x: number; y: number; player: number | null; text: string };

export function RaidNetz({ data }: { data: RaidNetzData }) {
  const { players, pieces, nodes, raids, links } = data;
  const [t0, t1] = useMemo(() => {
    const ts = nodes.map((n) => n[0]);
    return [berlinMidnight(Math.min(...ts)), berlinMidnight(Math.max(...ts)) + DAY];
  }, [nodes]);
  const peak = useMemo(() => Math.max(1, ...raids.map((r) => r[2])), [raids]);

  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  const [view, setView] = useState({ a: t0, b: t1 });
  const [rowZoom, setRowZoom] = useState(1);
  const [scrollY, setScrollY] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const plotW = Math.max(200, width - LEFT * 2);
  const span = view.b - view.a;
  const pad = span * 0.02;
  // Zeitspanne je Stück (für Namen am Stream und um leere Zeilen auszublenden)
  const spans = useMemo(() => {
    const out: [number, number][] = pieces.map(() => [Infinity, -Infinity]);
    for (const [t, p] of nodes) out[p] = [Math.min(out[p][0], t), Math.max(out[p][1], t)];
    return out;
  }, [pieces, nodes]);
  // Nur Zeilen, auf denen im gezeigten Zeitraum etwas liegt; die Reihenfolge bleibt, also entstehen keine Kreuzungen
  const shown = useMemo(() => {
    const used = new Set<number>();
    spans.forEach(([a, b], p) => b >= view.a - pad && a <= view.b + pad && used.add(pieces[p][0]));
    const list = [...used].sort((x, y) => x - y);
    return { n: Math.max(1, list.length), at: new Map(list.map((r, i) => [r, i])) };
  }, [spans, pieces, view, pad]);
  const rowH = Math.max(6, Math.min(60, Math.min(40, Math.max(8, (HEIGHT - TOP - 20) / shown.n)) * rowZoom));
  const maxScroll = Math.max(0, shown.n * rowH + 20 - (HEIGHT - TOP));
  const X = useCallback((t: number) => LEFT + ((t - view.a) / (view.b - view.a)) * plotW, [view, plotW]);
  const Y = (r: number) => TOP + 10 + (shown.at.get(r) ?? -10) * rowH + rowH / 2 - Math.min(scrollY, maxScroll);

  const clampView = useCallback(
    (a: number, b: number) => {
      let span = Math.min(t1 - t0, Math.max(MIN_SPAN, b - a));
      a = Math.max(t0, Math.min(t1 - span, a));
      span = Math.min(span, t1 - a);
      return { a, b: a + span };
    },
    [t0, t1],
  );
  const zoomAt = useCallback(
    (px: number, f: number) => {
      setView((v) => {
        const at = v.a + ((px - LEFT) / plotW) * (v.b - v.a);
        return clampView(at - (at - v.a) * f, at + (v.b - at) * f);
      });
    },
    [plotW, clampView],
  );
  const zoomRows = useCallback((f: number) => setRowZoom((z) => Math.max(0.3, Math.min(6, z * f))), []);

  // Mausrad: Zeit zoomen, mit Umschalt die Zeilenhöhe (nicht passiv, damit die Seite nicht scrollt)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const f = Math.exp((e.deltaY || e.deltaX) * 0.0015);
      if (e.shiftKey) zoomRows(1 / f);
      else zoomAt(e.clientX - el.getBoundingClientRect().left, f);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt, zoomRows]);

  // Ziehen verschiebt, zwei Finger zoomen die Zeit
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const onDown = (e: React.PointerEvent) => {
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = 0;
  };
  const onMove = (e: React.PointerEvent) => {
    const p = pts.current.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (pts.current.size === 2) {
      const [o] = [...pts.current].filter(([id]) => id !== e.pointerId).map(([, v]) => v);
      const before = Math.abs(p.x - o.x);
      const after = Math.abs(e.clientX - o.x);
      if (before > 20 && after > 20) zoomAt((e.clientX + o.x) / 2 - box.current!.getBoundingClientRect().left, before / after);
    } else {
      setView((v) => {
        const dt = (-dx / plotW) * (v.b - v.a);
        return clampView(v.a + dt, v.b + dt);
      });
      setScrollY((s) => Math.max(0, Math.min(maxScroll, s) - dy));
    }
    moved.current += Math.abs(dx) + Math.abs(dy);
    // erst beim Ziehen festhalten, sonst kämen Klicks auf Knoten und Raids nicht an
    if (moved.current > 6 && !e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
    if (moved.current > 6) setTip(null);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onUp = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId);
  };
  const showTip = (e: React.PointerEvent, player: number | null, text: string) => {
    if (pts.current.size) return;
    const r = box.current!.getBoundingClientRect();
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, player, text });
  };
  const hideTip = () => setTip(null);

  const active = tip?.player ?? focus;
  const inView = (t: number) => t >= view.a - pad && t <= view.b + pad;
  const ry = (r: number) => Y(r) > TOP - 20 && Y(r) < HEIGHT + 20;
  // Knoten wachsen mit dem Zoom: in der Übersicht klein, damit sie nicht zu Klumpen verschmelzen
  const zoomR = span > 14 * DAY ? 2.5 : span > 4 * DAY ? 3.5 : span > DAY * 1.5 ? 5 : 7;
  const r0 = Math.max(2, Math.min(zoomR, rowH * 0.26));

  // Raster
  const step = STEPS.find((s) => (s / span) * plotW >= 70) ?? STEPS.at(-1)!;
  const ticks: number[] = [];
  if (step >= DAY) {
    for (let t = berlinMidnight(view.a); t <= view.b; t = berlinMidnight(t + step + 3 * HOUR)) if (t >= view.a) ticks.push(t);
  } else {
    for (let d = berlinMidnight(view.a); d <= view.b; d = berlinMidnight(d + DAY + 3 * HOUR))
      for (let t = d; t < d + DAY && t <= view.b; t += step) if (t >= view.a) ticks.push(t);
  }
  const days: number[] = [];
  for (let d = berlinMidnight(view.a); d <= view.b; d = berlinMidnight(d + DAY + 3 * HOUR)) days.push(d);

  const dim = (ps: number[]) => (active === null || ps.includes(active) ? 1 : 0.12);
  const raidW = (v: number) => 1 + Math.sqrt(v / peak) * Math.max(3, rowH * 0.5);
  const pl = (n: number) => pieces[nodes[n][1]][1];
  const rw = (n: number) => pieces[nodes[n][1]][0];

  const counts = useMemo(() => {
    const c = players.map(() => [0, 0, 0, 0]);
    for (const [a, b, v] of raids) {
      const pa = pieces[nodes[a][1]][1];
      const pb = pieces[nodes[b][1]][1];
      c[pa][0]++;
      c[pa][2] += v;
      c[pb][1]++;
      c[pb][3] += v;
    }
    return c;
  }, [players, pieces, nodes, raids]);
  const pick = (p: number) => moved.current <= 6 && setFocus((f) => (f === p ? null : p));

  return (
    <div className="rn">
      <div className="rn__bar">
        <button type="button" onClick={() => zoomAt(LEFT + plotW / 2, 0.5)}>Zeit +</button>
        <button type="button" onClick={() => zoomAt(LEFT + plotW / 2, 2)}>Zeit −</button>
        <button type="button" onClick={() => zoomRows(1.3)}>Zeilen +</button>
        <button type="button" onClick={() => zoomRows(1 / 1.3)}>Zeilen −</button>
        <button type="button" onClick={() => (setView({ a: t0, b: t1 }), setRowZoom(1), setScrollY(0))}>Alles</button>
        <span className="rn__range">
          {fmtFull.format(view.a)} – {fmtFull.format(view.b)}
        </span>
        {focus !== null && (
          <button type="button" className="rn__focus" onClick={() => setFocus(null)} style={{ borderColor: players[focus].color }}>
            {players[focus].name} · {counts[focus][0]} Raids raus ({num(counts[focus][2])}), {counts[focus][1]} rein ({num(counts[focus][3])}) ✕
          </button>
        )}
      </div>
      <div
        ref={box}
        className="rn__box"
        style={{ height: HEIGHT }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={hideTip}
      >
        <svg width={width} height={HEIGHT} role="img" aria-label={`Raid-Netz: ${raids.length} Raids zwischen ${players.length} Streamern. Alle Raids in der Tabelle darunter`}>
          <defs>
            <clipPath id="rn-plot">
              <rect x={0} y={TOP} width={width} height={HEIGHT - TOP} />
            </clipPath>
          </defs>
          <g clipPath="url(#rn-plot)">
            {/* Tage abwechselnd hinterlegt */}
            {days
              .filter((d) => Math.round((d - t0) / DAY) % 2)
              .map((d) => (
                <rect key={d} className="rn__day" x={X(d)} y={TOP} width={X(d + DAY) - X(d)} height={HEIGHT - TOP} />
              ))}
            {ticks.map((t) => (
              <line key={t} className="rn__tick" x1={X(t)} x2={X(t)} y1={TOP} y2={HEIGHT} />
            ))}
            {/* Stream-Kanten */}
            {links.map(([a, b], k) => {
              const ta = nodes[a][0];
              const tb = nodes[b][0];
              const r = rw(a);
              const p = pl(a);
              if (tb < view.a - pad || ta > view.b + pad || !ry(r)) return null;
              return (
                <line
                  key={k}
                  className="rn__stream"
                  x1={X(ta)}
                  x2={X(tb)}
                  y1={Y(r)}
                  y2={Y(r)}
                  stroke={players[p].color}
                  strokeWidth={Math.max(2, r0 * 0.8)}
                  strokeOpacity={0.8 * dim([p])}
                  onPointerMove={(e) => showTip(e, p, players[p].name)}
                  onPointerLeave={hideTip}
                  onClick={() => pick(p)}
                />
              );
            })}
            {/* Raid-Kanten */}
            {raids.map(([a, b, v], k) => {
              const t = nodes[a][0];
              const [ra, rb, pa, pb] = [rw(a), rw(b), pl(a), pl(b)];
              if (!inView(t) || (!ry(ra) && !ry(rb) && Math.sign(Y(ra) - TOP) === Math.sign(Y(rb) - TOP))) return null;
              const x = X(t);
              const ya = Y(ra);
              const yb = Y(rb);
              const bend = Math.min(40, Math.abs(yb - ya) * 0.2);
              return (
                <a key={k} href={treffpunktHref(t, players[pb].id)} className="rn__raid" tabIndex={-1} aria-label={`Raid von ${players[pa].name} an ${players[pb].name}, ${fmtFull.format(t)} Uhr, ${num(v)} Zuschauer`} onClick={(e) => moved.current > 6 && e.preventDefault()}>
                  <path
                    d={`M${x},${ya} Q${x + bend},${(ya + yb) / 2} ${x},${yb}`}
                    strokeWidth={raidW(v)}
                    strokeOpacity={(span > 7 * DAY ? 0.4 : 0.65) * dim([pa, pb])}
                    onPointerMove={(e) =>
                      showTip(e, null, `${players[pa].name} → ${players[pb].name}\n${fmtFull.format(t)} Uhr · ${num(v)} Zuschauer\nKlick: Treffpunkt`)
                    }
                    onPointerLeave={hideTip}
                  />
                </a>
              );
            })}
            {/* Namen am Stream, wenn Platz ist */}
            {rowH >= 14 &&
              spans.map(([a, b], piece) => {
                const [r, p] = pieces[piece];
                if (!ry(r) || X(b) - X(a) < 110 || b < view.a || a > view.b) return null;
                return (
                  <text key={piece} className="rn__name" x={Math.max(X(a), LEFT) + r0 + 4} y={Y(r) - r0 - 3} fill={players[p].color} opacity={dim([p])}>
                    {players[p].name}
                  </text>
                );
              })}
            {/* Knoten: Raider als Ring, Geraideter als Punkt */}
            {raids.map(([a, b, v], k) => {
              const t = nodes[a][0];
              if (!inView(t)) return null;
              const [ra, rb, pa, pb] = [rw(a), rw(b), pl(a), pl(b)];
              const x = X(t);
              const when = `${fmtFull.format(t)} Uhr · ${num(v)} Zuschauer`;
              return (
                <g key={k}>
                  {ry(ra) && (
                    <circle
                      className="rn__node rn__node--from"
                      cx={x}
                      cy={Y(ra)}
                      r={r0}
                      style={{ stroke: players[pa].color }}
                      opacity={dim([pa])}
                      onPointerMove={(e) => showTip(e, pa, `${players[pa].name}\nraidet ${players[pb].name} · ${when}`)}
                      onPointerLeave={hideTip}
                      onClick={() => pick(pa)}
                    />
                  )}
                  {ry(rb) && (
                    <circle
                      className="rn__node"
                      cx={x}
                      cy={Y(rb)}
                      r={r0}
                      fill={players[pb].color}
                      opacity={dim([pb])}
                      onPointerMove={(e) => showTip(e, pb, `${players[pb].name}\nbekommt Raid von ${players[pa].name} · ${when}`)}
                      onPointerLeave={hideTip}
                      onClick={() => pick(pb)}
                    />
                  )}
                </g>
              );
            })}
          </g>
          {/* Achse oben */}
          <rect className="rn__head" x={0} y={0} width={width} height={TOP} />
          {ticks.map((t) => {
            const x = X(t);
            if (x < LEFT || x > LEFT + plotW - 30) return null;
            const midnight = berlinMidnight(t) === t;
            return (
              <text key={t} className="rn__ticklabel" x={x + 3} y={TOP - 10} fontWeight={midnight ? 700 : 400}>
                {midnight ? fmtDay.format(t) : fmtClock.format(t)}
              </text>
            );
          })}
        </svg>
        {tip && (
          <div
            className="rn__tip"
            style={{
              left: Math.min(tip.x + 14, width - 260),
              top: tip.y + 16,
              borderColor: tip.player !== null ? players[tip.player].color : undefined,
            }}
          >
            {tip.text.split("\n").map((l, i) => (
              <div key={i} className={i === 0 ? "rn__tip-head" : undefined}>
                {l}
              </div>
            ))}
          </div>
        )}
      </div>
      <AsTable
        label="Alle Raids"
        head={["Zeit", "Von", "An", "Zuschauer"]}
        nums={[3]}
        rows={() =>
          raids
            .map(([a, b, v], k) => ({ t: nodes[a][0], from: players[pl(a)], to: players[pl(b)], v, k }))
            .sort((a, b) => b.t - a.t)
            .map((r) => ({ key: String(r.k), href: treffpunktHref(r.t, r.to.id), cells: [fmtFull.format(r.t), r.from.name, r.to.name, num(r.v)] }))
        }
      />
    </div>
  );
}
