"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Seg } from "@/components/Seg";
import { num } from "@/lib/ui/format";
import type { TidePiece } from "@/lib/preview/viewerTides";

/**
 * Zuschauer-Gezeiten: Streamgraph der gleichzeitigen Zuschauer (je 5 Minuten), symmetrisch um die Mitte. Jede
 * Stream-Sitzung ist eine Schicht, angeordnet so, dass Raider und Ziel beim Raid aneinandergrenzen
 * (lib/preview/viewerTides.ts).
 * Raids liegen im Graphen selbst: die Raider-Schicht färbt sich vor dem Raid zur Farbe des Ziels hin, im Ziel zeigt ein
 * Streifen in Raider-Farbe nur die Zuschauer, die dazukamen (Anstieg über den Stand vor dem Raid, höchstens die
 * gemeldete Raid-Größe; die bisherigen Zuschauer bleiben), und blendet danach aus.
 * Farbe je Streamer fest über die Staffel: Palette mit vielen Farbtönen, gierig so verteilt, dass Raid-Partner und
 * benachbarte Schichten möglichst verschieden aussehen.
 * Bedienung: unten zwei Regler (oder Fenster verschieben), im Graphen ziehen oder Strg + Mausrad zoomt.
 */
const W = 1200, H = 440, L = 8, R = 8, T = 10, B = 26, OV = 64;
const DAY_SLOTS = 288;
const LEGEND = 24;
const RAID_DAYS = 14;
const MAX_COLS = 600;
/** Raid-Streifen im Ziel: höchstens 2 Stunden, Vorlauf im Raider ~30 Pixel */
const RAID_WIN = 24;
const PRE_PX = 30;
/** kleinster Ausschnitt: 1 Stunde */
const MIN_SPAN = 12;
const VIEWS = [
  { key: "abs", label: "Zuschauer" },
  { key: "sqrt", label: "Gestaucht", hint: "Höhe nach der Wurzel der Zuschauer: ruhige Zeiten bleiben neben großen Spitzen sichtbar; Anteile je Stunde stimmen weiter" },
  { key: "rel", label: "Anteil", hint: "Anteil jedes Streamers an allen Zuschauern der Stunde" },
] as const;
const dateFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "Europe/Berlin" });
const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const whenFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

// Palette: 12 Farbtöne × 3 Abstufungen (kräftig, dunkler, heller), alle gut auf dunklem Grund
const PALETTE = [
  [72, 56],
  [78, 43],
  [62, 70],
].flatMap(([s, l], j) => Array.from({ length: 12 }, (_, i) => ({ h: (i * 30 + j * 10) % 360, s, l })));
const css = (c: { h: number; s: number; l: number }) => `hsl(${c.h} ${c.s}% ${c.l}%)`;
/** HSL → CIELAB (für Farbabstände) */
function lab({ h, s, l }: { h: number; s: number; l: number }): [number, number, number] {
  const S = s / 100, Lh = l / 100, a = S * Math.min(Lh, 1 - Lh);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Lh - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [f(0), f(8), f(4)].map(lin);
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089;
  const t = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))];
}
const LAB = PALETTE.map(lab);
const dist = (i: number, j: number) => Math.hypot(LAB[i][0] - LAB[j][0], LAB[i][1] - LAB[j][1], LAB[i][2] - LAB[j][2]);

export function Tides({ start, slot, slots: hours, pieces, totals, names, raids }: { start: number; slot: number; slots: number; pieces: TidePiece[]; totals: Record<string, number>; names: Record<string, string>; raids: [number, number, number, number][] }) {
  const [view, setView] = useState<"abs" | "sqrt" | "rel">("sqrt");
  const [range, setRange] = useState<[number, number]>([0, hours]);
  const [focus, setFocus] = useState<string | null>(null);
  const [showRaids, setShowRaids] = useState(true);
  const [hover, setHover] = useState<number | null>(null);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const ovDrag = useRef<{ mode: "l" | "r" | "move" | "new"; s0: number; a0: number; b0: number } | null>(null);
  const mainDrag = useRef<{ c: number; x: number } | null>(null);
  const noClick = useRef(false);
  const ov = useRef<SVGSVGElement>(null);
  const main = useRef<SVGSVGElement>(null);

  // feste Farbe je Streamer: Konflikte = Raid-Partner (stark) und Nachbarn in der Schichtung (je gemeinsamem 5-Minuten-Wert)
  const colorOf = useMemo(() => {
    const conf = new Map<string, Map<string, number>>();
    const add = (p: string, q: string, w: number) => {
      if (p === q) return;
      for (const [x, y] of [
        [p, q],
        [q, p],
      ]) {
        const m = conf.get(x) ?? conf.set(x, new Map()).get(x)!;
        m.set(y, (m.get(y) ?? 0) + w);
      }
    };
    for (const [, ia, ib] of raids) add(pieces[ia].p, pieces[ib].p, 60);
    const last = new Int32Array(hours).fill(-1);
    pieces.forEach((pc, k) =>
      pc.v.forEach((v, i) => {
        if (v <= 0) return;
        const h = pc.a + i;
        if (last[h] >= 0) add(pieces[last[h]].p, pc.p, 1 / 12);
        last[h] = k;
      }),
    );
    const out = new Map<string, number>();
    const used = new Array<number>(PALETTE.length).fill(0);
    for (const id of Object.keys(totals).sort((p, q) => totals[q] - totals[p])) {
      let best = 0, bestScore = Infinity;
      for (let c = 0; c < PALETTE.length; c++) {
        // jede Wiederholung einer Farbe kostet viel: die stärksten 36 bekommen eigene Farben
        let score = used[c] * 30;
        for (const [q, w] of conf.get(id) ?? []) {
          const qc = out.get(q);
          // Nachbarschaft: Stunden nebeneinander, gedeckelt; Raid-Partner zählen stark
          if (qc !== undefined) score += (Math.min(w, 60) / 6) * (Math.max(0, 70 - dist(c, qc)) / 70) ** 2;
        }
        if (score < bestScore) [best, bestScore] = [c, score];
      }
      out.set(id, best);
      used[best]++;
    }
    return out;
  }, [pieces, raids, totals, hours]);
  const color = (id: string) => css(PALETTE[colorOf.get(id) ?? 0]);

  const [a, b] = range;
  const span = b - a;
  const step = Math.max(1, Math.ceil(span / MAX_COLS));
  const cols = Math.ceil(span / step);
  const colOf = (h: number) => Math.floor((h - a) / step);

  // Spalten je Sitzung (Mittel über `step` Werte) und Summe je Spieler im Ausschnitt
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
    return { segs, sum, tot };
    // colOf hängt nur von a und step ab
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces, a, b, step, cols]);
  const { segs, sum, tot } = data;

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
  const poly = (top: [number, number][], bottom: [number, number][]) => `M${[...top, ...bottom.reverse()].map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join("L")}Z`;
  const path = (k: number) => {
    const e = bands.out.get(k)!;
    return poly(
      e.hi.map((v, i) => [x(e.c0 + i), v]),
      e.lo.map((v, i) => [x(e.c0 + i), v]),
    );
  };
  const edge = (k: number, c: number) => {
    const e = bands.out.get(k);
    if (!e || c < e.c0 || c >= e.c0 + e.lo.length) return null;
    return { lo: e.lo[c - e.c0], hi: e.hi[c - e.c0] };
  };

  // Datumsachse (an Berliner Mitternacht, ungefähr UTC+1)
  const ticks = useMemo(() => {
    const days = span / DAY_SLOTS;
    const every = days > 40 ? 7 : days > 14 ? 3 : days > 4 ? 1 : days > 1.5 ? 0.25 : days > 0.5 ? 1 / 12 : 1 / 24;
    const out: { c: number; label: string }[] = [];
    const t0 = start + a * slot, t1 = start + b * slot, stepMs = every * 86_400_000, tz = 3600_000;
    for (let t = Math.ceil((t0 + tz) / stepMs) * stepMs - tz; t <= t1; t += stepMs) out.push({ c: (t - t0) / slot / step, label: every < 1 ? `${dateFmt.format(t)} ${timeFmt.format(t)}` : dateFmt.format(t) });
    return out;
  }, [start, slot, a, b, span, step]);

  // Raids im Graphen: Vorlauf in der Raider-Schicht (Verlauf zur Ziel-Farbe) und Streifen der Dazugekommenen im Ziel
  const raidMarks = useMemo(() => {
    if (!showRaids || span > RAID_DAYS * DAY_SLOTS) return [];
    const colPx = (W - L - R) / Math.max(1, cols - 1);
    const pre = Math.max(1, Math.round(PRE_PX / colPx));
    return raids.flatMap(([t, ia, ib, v], n) => {
      const h = Math.floor((t - start) / slot);
      if (h < a - RAID_WIN || h >= b) return [];
      const tp = pieces[ib], at = (s: number) => (s >= tp.a && s < tp.a + tp.v.length ? tp.v[s - tp.a] : 0);
      // Stand vor dem Raid bleibt, gezeigt wird nur der Anstieg (höchstens die gemeldete Raid-Größe)
      const base = Math.max(at(h - 1), at(h - 2));
      let after = 0;
      for (let s = h; s <= h + 3; s++) after = Math.max(after, at(s));
      const gain = v > 0 ? Math.min(v, after - base) : after - base;
      if (gain < 1) return [];
      const add = new Float64Array(cols);
      let lastC = -1;
      for (let s = h; s < h + RAID_WIN; s++) {
        const extra = Math.min(gain, at(s) - base);
        if (s > h + 3 && extra <= 0) break;
        const c = colOf(s);
        if (c < 0 || c >= cols || extra <= 0) continue;
        add[c] += extra / step;
        lastC = c;
      }
      const c0 = Math.max(0, colOf(h));
      const out: { n: number; key: string; d: string; x0: number; x1: number; kind: "pre" | "post"; from: string; to: string; t: number; v: number; gain: number; c0: number; c1: number }[] = [];
      const info = { n, t, v, gain: Math.round(gain), from: pieces[ia].p, to: tp.p };
      // Raider: letzte Spalten mit Zuschauern bis zum Raid
      let ce = Math.min(cols - 1, colOf(h));
      while (ce > 0 && !(edge(ia, ce) && edge(ia, ce)!.lo - edge(ia, ce)!.hi > 0.3)) ce--;
      const ps = Math.max(0, ce - pre);
      const top: [number, number][] = [], bot: [number, number][] = [];
      for (let c = ps; c <= ce; c++) {
        const e = edge(ia, c);
        if (!e) continue;
        top.push([x(c), e.hi]);
        bot.push([x(c), e.lo]);
      }
      if (top.length > 1) out.push({ ...info, key: `p${n}`, d: poly(top, bot), x0: x(ps), x1: x(ce), kind: "pre", c0: ps, c1: ce });
      // Ziel: Streifen auf der Seite zum Raider (Raider weiter vorn = darunter → unterer Rand)
      if (lastC >= c0) {
        const below = ia < ib;
        const st: [number, number][] = [], sb: [number, number][] = [];
        for (let c = c0; c <= lastC; c++) {
          const e = edge(ib, c);
          if (!e) continue;
          const th = Math.min(e.lo - e.hi, add[c] * bands.k(c));
          if (below) {
            st.push([x(c), e.lo - th]);
            sb.push([x(c), e.lo]);
          } else {
            st.push([x(c), e.hi]);
            sb.push([x(c), e.hi + th]);
          }
        }
        // mindestens zwei Punkte, sonst einen Hauch nach rechts verlängern
        if (st.length === 1) {
          st.push([st[0][0] + 6, st[0][1]]);
          sb.push([sb[0][0] + 6, sb[0][1]]);
        }
        if (st.length > 1) out.push({ ...info, key: `q${n}`, d: poly(st, sb), x0: st[0][0], x1: st[st.length - 1][0], kind: "post", c0, c1: lastC });
      }
      return out;
    });
    // edge, colOf, x hängen an bands/a/step/cols
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRaids, span, raids, start, slot, a, b, cols, step, bands, pieces]);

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
  const clampRange = (na: number, nb: number): [number, number] => {
    const s = Math.max(MIN_SPAN, Math.min(hours, Math.round(nb - na)));
    const lo = Math.max(0, Math.min(hours - s, Math.round(na)));
    return [lo, lo + s];
  };

  // Regler unten: Griff links/rechts ziehen, Fenster verschieben oder außerhalb neu aufziehen
  const ovAt = (e: PointerEvent<SVGSVGElement>) => {
    const r = ov.current!.getBoundingClientRect();
    const px = e.clientX - r.left;
    return { px, slot: Math.max(0, Math.min(hours, Math.round((((px / r.width) * W - L) / (W - L - R)) * hours))), toPx: (h: number) => (hx(h) / W) * r.width };
  };
  const onOvDown = (e: PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { px, slot: s, toPx } = ovAt(e);
    const la = toPx(a), lb = toPx(b);
    const mode = Math.abs(px - la) <= 12 ? "l" : Math.abs(px - lb) <= 12 ? "r" : px > la && px < lb ? "move" : "new";
    ovDrag.current = { mode, s0: s, a0: a, b0: b };
  };
  const onOvMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = ovDrag.current;
    if (!d) return;
    const { slot: s } = ovAt(e);
    if (d.mode === "l") setRange(clampRange(Math.min(s, d.b0 - MIN_SPAN), d.b0));
    else if (d.mode === "r") setRange(clampRange(d.a0, Math.max(s, d.a0 + MIN_SPAN)));
    else if (d.mode === "move") setRange(clampRange(d.a0 + s - d.s0, d.b0 + s - d.s0));
    else if (Math.abs(s - d.s0) >= MIN_SPAN) setRange(clampRange(Math.min(s, d.s0), Math.max(s, d.s0)));
  };
  const onOvUp = () => void (ovDrag.current = null);

  // Graph: ziehen zoomt auf den Bereich, Klick hebt hervor
  const colAt = (clientX: number) => {
    const r = main.current!.getBoundingClientRect();
    return Math.max(0, Math.min(cols - 1, Math.round(((((clientX - r.left) / r.width) * W - L) / (W - L - R)) * (cols - 1))));
  };
  const onMainDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    mainDrag.current = { c: colAt(e.clientX), x: e.clientX };
    noClick.current = false;
  };
  const onMainMove = (e: PointerEvent<SVGSVGElement>) => {
    const c = colAt(e.clientX);
    setHover(c);
    const d = mainDrag.current;
    if (d && Math.abs(e.clientX - d.x) > 5) setSel([Math.min(d.c, c), Math.max(d.c, c)]);
  };
  const onMainUp = () => {
    if (sel && sel[1] > sel[0]) {
      setRange(clampRange(a + sel[0] * step, a + (sel[1] + 1) * step));
      noClick.current = true;
    }
    mainDrag.current = null;
    setSel(null);
  };
  // Strg + Mausrad: um den Mauszeiger zoomen (eigener Listener, React-Wheel ist passiv)
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const fr = Math.max(0, Math.min(1, (((e.clientX - r.left) / r.width) * W - L) / (W - L - R)));
      setRange(([ra, rb]) => {
        const s = rb - ra, ns = Math.max(MIN_SPAN, Math.min(hours, Math.round(s * (e.deltaY > 0 ? 1.25 : 0.8))));
        const c = ra + fr * s;
        const lo = Math.max(0, Math.min(hours - ns, Math.round(c - fr * ns)));
        return [lo, lo + ns];
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [hours]);

  const hoverInfo = useMemo(() => {
    if (hover === null) return null;
    const by = new Map<string, number>();
    for (const s of segs) {
      const v = s.v[hover - s.c0];
      if (v) by.set(pieces[s.k].p, (by.get(pieces[s.k].p) ?? 0) + v);
    }
    const near = raidMarks.filter((m) => m.kind === "post" && hover >= m.c0 - 2 && hover <= m.c1);
    return { when: whenFmt.format(start + (a + hover * step) * slot), tot: tot[hover], top: [...by].filter(([, v]) => v >= 1).sort((p, q) => q[1] - p[1]).slice(0, 6), raids: near };
  }, [hover, segs, pieces, start, slot, a, step, tot, raidMarks]);
  const presets: [string, [number, number]][] = [
    ["Ganze Staffel", [0, hours]],
    ["Erste Woche", [0, Math.min(hours, 7 * DAY_SLOTS)]],
    ["Letzte 7 Tage", [Math.max(0, hours - 7 * DAY_SLOTS), hours]],
    ["Letzter Tag", [Math.max(0, hours - DAY_SLOTS), hours]],
  ];
  const ranked = [...sum].sort((p, q) => q[1] - p[1]).map(([id]) => id);
  const legend = ranked.slice(0, LEGEND);
  const others = ranked.length - legend.length;
  const dimmed = (id: string) => !!focus && focus !== id;
  const name = (id: string) => names[id] ?? id;
  const rangeLabel = `${whenFmt.format(start + a * slot)} – ${whenFmt.format(start + b * slot)}`;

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
          <button type="button" aria-pressed={showRaids} onClick={() => setShowRaids(!showRaids)} title={`Raids im Graphen, wenn höchstens ${RAID_DAYS} Tage gezeigt werden`}>
            Raids
          </button>
        </div>
      </div>
      <div className="tides__main">
        <svg
          ref={main}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="Zuschauer je Streamer über die Zeit"
          onPointerDown={onMainDown}
          onPointerMove={onMainMove}
          onPointerUp={onMainUp}
          onPointerLeave={() => {
            setHover(null);
            mainDrag.current = null;
            setSel(null);
          }}
        >
          <defs>
            {raidMarks.map((m) =>
              m.kind === "pre" ? (
                <linearGradient key={m.key} id={`tg${m.key}`} gradientUnits="userSpaceOnUse" x1={m.x0} x2={m.x1} y1={0} y2={0}>
                  <stop offset="0" stopColor={color(m.to)} stopOpacity={0} />
                  <stop offset="1" stopColor={color(m.to)} stopOpacity={0.85} />
                </linearGradient>
              ) : (
                <linearGradient key={m.key} id={`tg${m.key}`} gradientUnits="userSpaceOnUse" x1={m.x0} x2={Math.max(m.x1, m.x0 + 24)} y1={0} y2={0}>
                  <stop offset="0" stopColor={color(m.from)} stopOpacity={1} />
                  <stop offset="0.35" stopColor={color(m.from)} stopOpacity={0.9} />
                  <stop offset="1" stopColor={color(m.from)} stopOpacity={0} />
                </linearGradient>
              ),
            )}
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
              <path
                key={s.k}
                d={path(s.k)}
                fill={color(id)}
                opacity={dimmed(id) ? 0.18 : 0.95}
                onClick={() => {
                  if (!noClick.current) setFocus(focus === id ? null : id);
                }}
                className="tides__layer"
              >
                <title>{`${name(id)}: ${num(Math.round(sum.get(id) ?? 0))} Zuschauerstunden im Ausschnitt`}</title>
              </path>
            );
          })}
          {raidMarks.map((m) => (
            <path key={m.key} d={m.d} fill={`url(#tg${m.key})`} className="tides__raid" opacity={focus && focus !== m.from && focus !== m.to ? 0.15 : 1}>
              <title>{`Raid ${name(m.from)} → ${name(m.to)} · ${whenFmt.format(m.t)} · +${num(m.gain)} dazugekommen${m.v ? ` (gemeldet ${num(m.v)})` : ""}`}</title>
            </path>
          ))}
          {sel && <rect className="tides__sel" x={x(sel[0])} y={T} width={Math.max(1, x(sel[1]) - x(sel[0]))} height={H - T - B} />}
          {hover !== null && !sel && <line className="tides__rule" x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} />}
          {view !== "rel" && (
            <text className="tides__axis" x={W - R} y={T + 12} textAnchor="end">
              Höchstwert im Ausschnitt {num(Math.round(maxTot))}
            </text>
          )}
        </svg>
        {hoverInfo && !sel && (
          <div className="tides__tip" aria-hidden="true">
            <b>{hoverInfo.when}</b> · {num(Math.round(hoverInfo.tot))} Zuschauer
            <ul>
              {hoverInfo.top.map(([id, v]) => (
                <li key={id}>
                  <i style={{ background: color(id) }} /> {name(id)} {num(Math.round(v))}
                </li>
              ))}
              {hoverInfo.raids.map((m) => (
                <li key={m.key} className="tides__tipraid">
                  <i style={{ background: `linear-gradient(90deg, ${color(m.from)} 50%, ${color(m.to)} 50%)` }} /> Raid {name(m.from)} → {name(m.to)} +{num(m.gain)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <svg ref={ov} className="tides__ov" viewBox={`0 0 ${W} ${OV}`} preserveAspectRatio="none" role="img" aria-label="Ganze Staffel: Regler ziehen wählt den Ausschnitt" onPointerDown={onOvDown} onPointerMove={onOvMove} onPointerUp={onOvUp} onPointerCancel={onOvUp}>
        <path d={overview} className="tides__ovarea" />
        <rect className="tides__ovdim" x={0} y={0} width={Math.max(0, hx(a))} height={OV} />
        <rect className="tides__ovdim" x={hx(b)} y={0} width={Math.max(0, W - hx(b))} height={OV} />
        <rect className="tides__brush" x={hx(a)} y={1} width={Math.max(2, hx(b) - hx(a))} height={OV - 2} />
        <rect className="tides__handle" x={hx(a) - 4} y={0} width={8} height={OV} />
        <rect className="tides__handle" x={hx(b) - 4} y={0} width={8} height={OV} />
      </svg>
      <p className="tides__hint muted">
        <b>{rangeLabel}</b> · Regler ziehen · im Graphen ziehen oder Strg + Mausrad zoomt · Klick hebt einen Streamer hervor
      </p>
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
            <span className="tides__other">+{others} weitere</span>
          </li>
        )}
      </ul>
    </div>
  );
}
