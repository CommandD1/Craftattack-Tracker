"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import { Seg } from "@/components/Seg";
import { num } from "@/lib/ui/format";
import type { TidePiece } from "@/lib/preview/viewerTides";

/**
 * Zuschauer-Gezeiten: Streamgraph der gleichzeitigen Zuschauer (je 5 Minuten), symmetrisch um die Mitte. Jede
 * Stream-Sitzung ist eine Schicht, angeordnet so, dass Raider und Ziel beim Raid aneinandergrenzen
 * (lib/preview/viewerTides.ts); ein Raid ist dann ein Band mit Farbverlauf von der einen Schicht in die andere.
 * Farbe je Streamer: die TOP stärksten des Ausschnitts bunt, der Rest grau. Unten die ganze Staffel: ziehen wählt
 * den Ausschnitt. Klick auf eine Schicht oder einen Namen hebt den Streamer hervor.
 */
const W = 1200, H = 440, L = 8, R = 8, T = 10, B = 26, OV = 64;
const DAY_SLOTS = 288;
const TOP = 16;
const RAID_DAYS = 8;
const MAX_COLS = 600;
const RIBBON_PX = 30;
const GRAY = "hsl(250 8% 55%)";
const VIEWS = [
  { key: "abs", label: "Zuschauer" },
  { key: "sqrt", label: "Gestaucht", hint: "Höhe nach der Wurzel der Zuschauer: ruhige Zeiten bleiben neben großen Spitzen sichtbar; Anteile je Stunde stimmen weiter" },
  { key: "rel", label: "Anteil", hint: "Anteil jedes Streamers an allen Zuschauern der Stunde" },
] as const;
const dateFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "Europe/Berlin" });
const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const whenFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const hue = (rank: number) => `hsl(${Math.round(rank * 137.5 + 260) % 360} 62% 56%)`;

export function Tides({ start, slot, slots: hours, pieces, totals, names, raids }: { start: number; slot: number; slots: number; pieces: TidePiece[]; totals: Record<string, number>; names: Record<string, string>; raids: [number, number, number, number][] }) {
  const [view, setView] = useState<"abs" | "sqrt" | "rel">("sqrt");
  const [range, setRange] = useState<[number, number]>([0, hours]);
  const [focus, setFocus] = useState<string | null>(null);
  const [showRaids, setShowRaids] = useState(true);
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const ov = useRef<SVGSVGElement>(null);
  const main = useRef<SVGSVGElement>(null);

  // feste Farbe je Streamer (Rang über die ganze Staffel)
  const rankOf = useMemo(() => new Map(Object.entries(totals).sort((p, q) => q[1] - p[1]).map(([id], i) => [id, i])), [totals]);
  const [a, b] = range;
  const span = b - a;
  const step = Math.max(1, Math.ceil(span / MAX_COLS));
  const cols = Math.ceil(span / step);
  const colOf = (h: number) => Math.floor((h - a) / step);

  // Spalten je Sitzung (Mittel über `step` Stunden) und Summe je Spieler im Ausschnitt
  const data = useMemo(() => {
    const segs: { k: number; c0: number; v: Float64Array }[] = [];
    const sum = new Map<string, number>();
    pieces.forEach((pc, k) => {
      const end = pc.a + pc.v.length;
      if (end <= a || pc.a >= b) return;
      const c0 = Math.max(0, colOf(Math.max(a, pc.a))), c1 = Math.min(cols - 1, colOf(Math.min(b, end) - 1));
      const v = new Float64Array(c1 - c0 + 1);
      let s = 0;
      for (let h = Math.max(a, pc.a); h < Math.min(b, end); h++) {
        const x = pc.v[h - pc.a];
        v[colOf(h) - c0] += x / step;
        s += x;
      }
      sum.set(pc.p, (sum.get(pc.p) ?? 0) + s / 12);
      segs.push({ k, c0, v });
    });
    const tot = new Float64Array(cols);
    for (const s of segs) s.v.forEach((x, i) => (tot[s.c0 + i] += x));
    const top = new Set([...sum].sort((p, q) => q[1] - p[1]).slice(0, TOP).map(([id]) => id));
    return { segs, sum, tot, top };
    // colOf hängt nur von a und step ab
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces, a, b, step, cols]);
  const { segs, sum, tot, top } = data;
  const color = (id: string) => (top.has(id) ? hue(rankOf.get(id) ?? 0) : GRAY);

  const f = (v: number) => (view === "sqrt" ? Math.sqrt(v) : v);
  const maxTot = Math.max(1, ...tot);
  const x = (c: number) => L + (c / Math.max(1, cols - 1)) * (W - L - R);
  const mid = T + (H - T - B) / 2;
  const full = H - T - B;
  // Kanten je Sitzung: eine Spalte davor und danach mit Höhe 0 (sauberer Anfang und Ende)
  const bands = useMemo(() => {
    const topH = view === "rel" ? 1 : f(maxTot);
    const height = (c: number) => (view === "rel" ? (tot[c] ? full : 0) : (f(tot[c]) / topH) * full);
    const y = Float64Array.from({ length: cols }, (_, c) => (view === "rel" ? H - B : mid + height(c) / 2));
    const k = (c: number) => (tot[c] ? height(c) / tot[c] : 0);
    const out = new Map<number, { c0: number; lo: number[]; hi: number[] }>();
    // Reihenfolge der Sitzungen = Reihenfolge in `pieces` (segs ist danach sortiert)
    for (const s of segs) {
      const c0 = Math.max(0, s.c0 - 1), c1 = Math.min(cols - 1, s.c0 + s.v.length);
      const lo: number[] = [], hi: number[] = [];
      for (let c = c0; c <= c1; c++) {
        const v = c >= s.c0 && c < s.c0 + s.v.length ? s.v[c - s.c0] : 0;
        lo.push(y[c]);
        hi.push(y[c] - v * k(c));
        y[c] -= v * k(c);
      }
      out.set(s.k, { c0, lo, hi });
    }
    return { out, k };
    // f hängt nur von `view` ab
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segs, tot, cols, view, maxTot, mid, full]);
  const path = (k: number) => {
    const e = bands.out.get(k)!;
    let d = `M${x(e.c0).toFixed(1)},${e.hi[0].toFixed(1)}`;
    for (let i = 1; i < e.hi.length; i++) d += `L${x(e.c0 + i).toFixed(1)},${e.hi[i].toFixed(1)}`;
    for (let i = e.lo.length - 1; i >= 0; i--) d += `L${x(e.c0 + i).toFixed(1)},${e.lo[i].toFixed(1)}`;
    return d + "Z";
  };
  const edge = (k: number, c: number) => {
    const e = bands.out.get(k);
    if (!e) return null;
    const i = Math.max(0, Math.min(e.lo.length - 1, c - e.c0));
    return { lo: e.lo[i], hi: e.hi[i] };
  };

  // Datumsachse (an Berliner Mitternacht, ungefähr UTC+1)
  const ticks = useMemo(() => {
    const days = span / DAY_SLOTS;
    const every = days > 40 ? 7 : days > 14 ? 3 : days > 4 ? 1 : 0.25;
    const out: { c: number; label: string }[] = [];
    const t0 = start + a * slot, t1 = start + b * slot, stepMs = every * 86_400_000, tz = 3600_000;
    for (let t = Math.ceil((t0 + tz) / stepMs) * stepMs - tz; t <= t1; t += stepMs) out.push({ c: (t - t0) / slot / step, label: every < 1 ? `${dateFmt.format(t)} ${timeFmt.format(t)}` : dateFmt.format(t) });
    return out;
  }, [start, slot, a, b, span, step]);

  // Raids: Band von der Raider-Schicht (letzte Spalte) in die Ziel-Schicht (nächste Spalte), Breite nach Zuschauern
  const ribbons = useMemo(() => {
    if (!showRaids || span > RAID_DAYS * DAY_SLOTS) return [];
    return raids.flatMap(([t, ia, ib, v], n) => {
      const h = Math.floor((t - start) / slot);
      if (h < a || h >= b) return [];
      // Raider: letzte Spalte mit Zuschauern bis zum Raid; Ziel: erste Spalte danach mit Zuschauern
      const thick = (k: number, c: number) => {
        const e = edge(k, c);
        return e && e.lo - e.hi > 0.5 ? e : null;
      };
      let ca = colOf(h);
      if (!thick(ia, ca) && thick(ia, ca - 1)) ca--;
      // mindestens RIBBON_PX breit, sonst ist ein Raid bei feiner Auflösung nur ein Strich
      const colPx = (W - L - R) / Math.max(1, cols - 1);
      let cb = Math.min(cols - 1, ca + Math.max(1, Math.ceil(RIBBON_PX / colPx)));
      while (cb > ca + 1 && !thick(ib, cb)) cb--;
      if (!thick(ib, cb) && thick(ib, ca)) cb = ca;
      const ra = edge(ia, ca), rb = edge(ib, cb);
      if (!ra || !rb) return [];
      const xa = x(ca), xb = cb > ca ? x(cb) : xa + 6;
      // Breite = Raid-Zuschauer im Maßstab der jeweiligen Spalte, höchstens so dick wie die Schicht
      const ta = Math.max(1, Math.min(ra.lo - ra.hi, v * bands.k(ca)));
      const tb = Math.max(1, Math.min(rb.lo - rb.hi, v * bands.k(cb)));
      // Raider liegt unter dem Ziel (weiter vorn in der Reihenfolge) → oberer Rand des Raiders an den unteren des Ziels
      const below = ia < ib;
      const [a1, a2] = below ? [ra.hi, ra.hi + ta] : [ra.lo - ta, ra.lo];
      const [b1, b2] = below ? [rb.lo - tb, rb.lo] : [rb.hi, rb.hi + tb];
      const mx = (xa + xb) / 2;
      const d = `M${xa},${a1} C${mx},${a1} ${mx},${b1} ${xb},${b1} L${xb},${b2} C${mx},${b2} ${mx},${a2} ${xa},${a2} Z`;
      return [{ n, t, v, d, xa, xb, from: pieces[ia].p, to: pieces[ib].p }];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRaids, span, raids, start, slot, a, b, cols, bands, pieces]);

  // Übersicht: Summe über die ganze Staffel (Wurzel)
  const overview = useMemo(() => {
    const all = new Float64Array(hours);
    for (const pc of pieces) pc.v.forEach((v, i) => (all[pc.a + i] += v));
    const n = Math.min(MAX_COLS, hours), st = Math.ceil(hours / n), sums: number[] = [];
    for (let c = 0; c * st < hours; c++) {
      let s = 0;
      for (let h = c * st; h < Math.min(hours, (c + 1) * st); h++) s += all[h];
      sums.push(Math.sqrt(s / st));
    }
    const m = Math.max(1, ...sums), ox = (c: number) => L + (c / Math.max(1, sums.length - 1)) * (W - L - R);
    return `M${ox(0)},${OV} ${sums.map((v, c) => `L${ox(c).toFixed(1)},${(OV - (v / m) * (OV - 4)).toFixed(1)}`).join(" ")} L${ox(sums.length - 1)},${OV} Z`;
  }, [pieces, hours]);
  const hx = (h: number) => L + (h / hours) * (W - L - R);
  const hourAt = (e: PointerEvent<SVGSVGElement>) => {
    const r = ov.current!.getBoundingClientRect();
    return Math.max(0, Math.min(hours, Math.round(((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * hours)));
  };
  const onOvDown = (e: PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = hourAt(e);
  };
  const onOvMove = (e: PointerEvent<SVGSVGElement>) => {
    if (drag.current === null) return;
    const h = hourAt(e), s = drag.current;
    if (Math.abs(h - s) >= 12) setRange([Math.min(s, h), Math.max(s, h)]);
  };
  const onOvUp = () => void (drag.current = null);
  const onMainMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = main.current!.getBoundingClientRect();
    const c = Math.round(((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (cols - 1));
    setHover(c >= 0 && c < cols ? c : null);
  };
  const hoverInfo = useMemo(() => {
    if (hover === null) return null;
    const by = new Map<string, number>();
    for (const s of segs) {
      const v = s.v[hover - s.c0];
      if (v) by.set(pieces[s.k].p, (by.get(pieces[s.k].p) ?? 0) + v);
    }
    return { when: whenFmt.format(start + (a + hover * step) * slot), tot: tot[hover], top: [...by].filter(([, v]) => v >= 1).sort((p, q) => q[1] - p[1]).slice(0, 6) };
  }, [hover, segs, pieces, start, slot, a, step, tot]);
  const presets: [string, [number, number]][] = [
    ["Ganze Staffel", [0, hours]],
    ["Erste Woche", [0, Math.min(hours, 7 * DAY_SLOTS)]],
    ["Letzte 7 Tage", [Math.max(0, hours - 7 * DAY_SLOTS), hours]],
    ["Letzter Tag", [Math.max(0, hours - DAY_SLOTS), hours]],
  ];
  const legend = [...top].sort((p, q) => (sum.get(q) ?? 0) - (sum.get(p) ?? 0));
  const others = sum.size - top.size;
  const dimmed = (id: string) => !!focus && focus !== id;
  const name = (id: string) => names[id] ?? id;

  return (
    <div className="tides">
      <div className="tides__bar">
        <Seg label="Höhe" items={VIEWS} value={view} onPick={setView} />
        <div className="gb__seg" role="group" aria-label="Zeitraum">
          {presets.map(([label, r]) => (
            <button key={label} type="button" aria-pressed={range[0] === r[0] && range[1] === r[1]} onClick={() => setRange(r)}>
              {label}
            </button>
          ))}
        </div>
        <div className="gb__seg" role="group" aria-label="Raids">
          <button type="button" aria-pressed={showRaids} onClick={() => setShowRaids(!showRaids)} title={`Raids als Übergang von Schicht zu Schicht, wenn höchstens ${RAID_DAYS} Tage gezeigt werden`}>
            Raids
          </button>
        </div>
      </div>
      <div className="tides__main">
        <svg ref={main} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Zuschauer je Streamer über die Zeit" onPointerMove={onMainMove} onPointerLeave={() => setHover(null)}>
          <defs>
            {ribbons.map((r) => (
              <linearGradient key={r.n} id={`rg${r.n}`} gradientUnits="userSpaceOnUse" x1={r.xa} x2={r.xb} y1={0} y2={0}>
                <stop offset="0" stopColor={color(r.from)} />
                <stop offset="1" stopColor={color(r.to)} />
              </linearGradient>
            ))}
          </defs>
          {ticks.map((t) => (
            <g key={t.c}>
              <line className="tides__grid" x1={x(t.c)} x2={x(t.c)} y1={T} y2={H - B} />
              <text className="tides__axis" x={x(t.c) + 3} y={H - 8}>
                {t.label}
              </text>
            </g>
          ))}
          {segs.map((s) => {
            const id = pieces[s.k].p;
            return (
              <path key={s.k} d={path(s.k)} fill={color(id)} opacity={dimmed(id) ? 0.18 : 0.92} onClick={() => setFocus(focus === id ? null : id)} className="tides__layer">
                <title>{`${name(id)}: ${num(Math.round(sum.get(id) ?? 0))} Zuschauerstunden im Ausschnitt`}</title>
              </path>
            );
          })}
          {ribbons.map((r) => (
            <path key={r.n} d={r.d} fill={`url(#rg${r.n})`} className="tides__raid" opacity={focus && focus !== r.from && focus !== r.to ? 0.15 : 1}>
              <title>{`Raid ${name(r.from)} → ${name(r.to)} · ${num(r.v)} Zuschauer · ${whenFmt.format(r.t)}`}</title>
            </path>
          ))}
          {hover !== null && <line className="tides__rule" x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} />}
          {view !== "rel" && (
            <text className="tides__axis" x={W - R} y={T + 12} textAnchor="end">
              Höchstwert im Ausschnitt {num(Math.round(maxTot))}
            </text>
          )}
        </svg>
        {hoverInfo && (
          <div className="tides__tip" aria-hidden="true">
            <b>{hoverInfo.when}</b> · {num(Math.round(hoverInfo.tot))} Zuschauer
            <ul>
              {hoverInfo.top.map(([id, v]) => (
                <li key={id}>
                  <i style={{ background: color(id) }} /> {name(id)} {num(Math.round(v))}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <svg ref={ov} className="tides__ov" viewBox={`0 0 ${W} ${OV}`} preserveAspectRatio="none" role="img" aria-label="Ganze Staffel: ziehen wählt den Ausschnitt" onPointerDown={onOvDown} onPointerMove={onOvMove} onPointerUp={onOvUp} onPointerCancel={onOvUp}>
        <path d={overview} className="tides__ovarea" />
        <rect className="tides__brush" x={hx(a)} y={0} width={Math.max(2, hx(b) - hx(a))} height={OV} />
      </svg>
      <p className="tides__hint muted">Unten ziehen wählt den Zeitraum · Klick auf eine Schicht hebt den Streamer hervor</p>
      <ul className="tides__legend">
        {legend.map((id) => (
          <li key={id}>
            <button type="button" aria-pressed={focus === id} onClick={() => setFocus(focus === id ? null : id)} title={`${num(Math.round(sum.get(id) ?? 0))} Zuschauerstunden im Ausschnitt`}>
              <i style={{ background: color(id) }} /> {name(id)}
            </button>
          </li>
        ))}
        {others > 0 && (
          <li>
            <span className="tides__other">
              <i style={{ background: GRAY }} /> Andere ({others})
            </span>
          </li>
        )}
      </ul>
    </div>
  );
}
