"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import { Seg } from "@/components/Seg";
import { num } from "@/lib/ui/format";

/**
 * Zuschauer-Gezeiten: Streamgraph der gleichzeitigen Zuschauer je Streamer (Stundenmittel), symmetrisch um die Mitte.
 * Einzeln gezeigt werden die TOP stärksten Streamer des gewählten Ausschnitts (Farbe bleibt je Streamer gleich), der Rest
 * grau. Unten die ganze Staffel: ziehen wählt den Ausschnitt. Klick auf eine Schicht oder einen Namen hebt hervor.
 * Raids als Bögen von Schicht zu Schicht (die größten, sobald der Ausschnitt höchstens RAID_DAYS Tage umfasst).
 */
export type TideLayer = { id: string; name: string; total: number; s: number[] };

const W = 1200, H = 440, L = 8, R = 8, T = 10, B = 26, OV = 64;
const HOUR = 3600_000;
const TOP = 16;
const RAID_DAYS = 8;
const RAID_MAX = 40;
const MAX_COLS = 600;
const REST = -1;
const VIEWS = [
  { key: "abs", label: "Zuschauer" },
  { key: "sqrt", label: "Gestaucht", hint: "Höhe nach der Wurzel der Zuschauer: ruhige Zeiten bleiben neben großen Spitzen sichtbar; Anteile je Stunde stimmen weiter" },
  { key: "rel", label: "Anteil", hint: "Anteil jedes Streamers an allen Zuschauern der Stunde" },
] as const;
const dateFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "Europe/Berlin" });
const timeFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const whenFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const color = (rank: number) => (rank === REST ? "hsl(250 8% 55%)" : `hsl(${Math.round(rank * 137.5 + 260) % 360} 62% 56%)`);

export function Tides({ start, hours, layers, raids }: { start: number; hours: number; layers: TideLayer[]; raids: [number, string, string, number][] }) {
  const [view, setView] = useState<"abs" | "sqrt" | "rel">("sqrt");
  const [range, setRange] = useState<[number, number]>([0, hours]);
  const [focus, setFocus] = useState<string | null>(null);
  const [showRaids, setShowRaids] = useState(true);
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const ov = useRef<SVGSVGElement>(null);
  const main = useRef<SVGSVGElement>(null);

  // dicht je Streamer (Index = Rang über die ganze Staffel, bestimmt die Farbe)
  const dense = useMemo(
    () =>
      layers.map((l) => {
        const v = new Float32Array(hours);
        for (let i = 0; i < l.s.length; i += 2) v[l.s[i]] = l.s[i + 1];
        return v;
      }),
    [layers, hours],
  );
  const [a, b] = range;
  const span = b - a;
  const step = Math.max(1, Math.ceil(span / MAX_COLS));
  const cols = Math.ceil(span / step);

  // Schichten des Ausschnitts: die TOP stärksten einzeln, Rest zusammen; Werte je Spalte (Mittel über `step` Stunden)
  const shown = useMemo(() => {
    const sum = dense.map((v) => {
      let s = 0;
      for (let h = a; h < b; h++) s += v[h];
      return s;
    });
    const pick = sum.map((s, i) => ({ i, s })).filter((x) => x.s > 0).sort((p, q) => q.s - p.s);
    const top = pick.slice(0, TOP).map((x) => x.i);
    const isTop = new Set(top);
    const col = (pick1: (h: number) => number) => {
      const out = new Float64Array(cols);
      for (let c = 0; c < cols; c++) {
        let s = 0, n = 0;
        for (let h = a + c * step; h < Math.min(b, a + (c + 1) * step); h++) {
          s += pick1(h);
          n++;
        }
        out[c] = n ? s / n : 0;
      }
      return out;
    };
    const list = top.map((i) => ({ rank: i, id: layers[i].id, name: layers[i].name, total: sum[i], v: col((h) => dense[i][h]) }));
    const others = pick.filter((x) => !isTop.has(x.i));
    if (others.length) list.push({ rank: REST, id: "", name: `Andere (${others.length})`, total: others.reduce((p, x) => p + x.s, 0), v: col((h) => others.reduce((p, x) => p + dense[x.i][h], 0)) });
    // Reihenfolge „von innen nach außen“: nach Beginn im Ausschnitt, jeweils auf die leichtere Seite
    const onset = (v: Float64Array, tot: number) => {
      let s = 0;
      for (let c = 0; c < v.length; c++) if ((s += v[c]) >= tot * 0.1) return c;
      return v.length;
    };
    const byOnset = list.map((l, k) => ({ k, o: l.id ? onset(l.v, l.v.reduce((p, x) => p + x, 0)) : -1, t: l.total })).sort((p, q) => p.o - q.o);
    const up: number[] = [], down: number[] = [];
    let su = 0, sd = 0;
    for (const x of byOnset) {
      if (su <= sd) {
        up.push(x.k);
        su += x.t;
      } else {
        down.push(x.k);
        sd += x.t;
      }
    }
    const tot = new Float64Array(cols);
    for (const l of list) for (let c = 0; c < cols; c++) tot[c] += l.v[c];
    return { list, order: [...down.reverse(), ...up], tot };
  }, [dense, layers, a, b, step, cols]);

  const { list, order, tot } = shown;
  const f = (v: number) => (view === "sqrt" ? Math.sqrt(v) : v);
  const maxTot = Math.max(1, ...tot);
  const x = (c: number) => L + (c / Math.max(1, cols - 1)) * (W - L - R);
  const mid = T + (H - T - B) / 2;
  const full = H - T - B;
  // untere und obere Kante je Schicht und Spalte
  const bands = useMemo(() => {
    const lo = list.map(() => new Float64Array(cols)), hi = list.map(() => new Float64Array(cols));
    const top = view === "rel" ? 1 : f(maxTot);
    for (let c = 0; c < cols; c++) {
      const t = tot[c], height = view === "rel" ? (t ? full : 0) : (f(t) / top) * full;
      let y = view === "rel" ? H - B : mid + height / 2;
      for (const k of order) {
        const h = t ? (list[k].v[c] / t) * height : 0;
        lo[k][c] = y;
        hi[k][c] = y - h;
        y -= h;
      }
    }
    return { lo, hi };
    // f hängt nur von `view` ab
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, order, tot, cols, view, maxTot, mid, full]);
  const path = (k: number) => {
    const { lo, hi } = bands;
    let d = `M${x(0).toFixed(1)},${hi[k][0].toFixed(1)}`;
    for (let c = 1; c < cols; c++) d += `L${x(c).toFixed(1)},${hi[k][c].toFixed(1)}`;
    for (let c = cols - 1; c >= 0; c--) d += `L${x(c).toFixed(1)},${lo[k][c].toFixed(1)}`;
    return d + "Z";
  };

  // Datumsachse (an Berliner Mitternacht, ungefähr UTC+1)
  const ticks = useMemo(() => {
    const days = span / 24;
    const every = days > 40 ? 7 : days > 14 ? 3 : days > 4 ? 1 : 0.25;
    const out: { c: number; label: string }[] = [];
    const t0 = start + a * HOUR, t1 = start + b * HOUR, stepMs = every * 24 * HOUR;
    for (let t = Math.ceil((t0 + HOUR) / stepMs) * stepMs - HOUR; t <= t1; t += stepMs) out.push({ c: (t - t0) / HOUR / step, label: every < 1 ? `${dateFmt.format(t)} ${timeFmt.format(t)}` : dateFmt.format(t) });
    return out;
  }, [start, a, b, span, step]);

  // Raids im Ausschnitt: die größten
  const raidMarks = useMemo(() => {
    if (!showRaids || span > RAID_DAYS * 24) return [];
    const k = new Map(list.map((l, i) => [l.id, i]));
    const rest = list.findIndex((l) => !l.id);
    return raids
      .filter(([t]) => t >= start + a * HOUR && t < start + b * HOUR)
      .sort((p, q) => q[3] - p[3])
      .slice(0, RAID_MAX)
      .flatMap(([t, from, to, v]) => {
        const c = Math.min(cols - 1, Math.round(((t - start) / HOUR - a) / step));
        const fi = k.get(from) ?? rest, ti = k.get(to) ?? rest;
        if (fi < 0 || ti < 0) return [];
        const ymid = (i: number) => (bands.lo[i][c] + bands.hi[i][c]) / 2;
        return [{ t, from, to, v, px: L + (c / Math.max(1, cols - 1)) * (W - L - R), y1: ymid(fi), y2: ymid(ti) }];
      });
  }, [showRaids, span, raids, start, a, b, step, cols, list, bands]);
  const nameOf = useMemo(() => new Map(layers.map((l) => [l.id, l.name])), [layers]);

  // Übersicht: Summe über die ganze Staffel
  const overview = useMemo(() => {
    const n = Math.min(MAX_COLS, hours), st = Math.ceil(hours / n), sums: number[] = [];
    for (let c = 0; c * st < hours; c++) {
      let s = 0;
      for (let h = c * st; h < Math.min(hours, (c + 1) * st); h++) for (const v of dense) s += v[h];
      sums.push(Math.sqrt(s / st));
    }
    const m = Math.max(1, ...sums), ox = (c: number) => L + (c / Math.max(1, sums.length - 1)) * (W - L - R);
    return `M${ox(0)},${OV} ${sums.map((v, c) => `L${ox(c).toFixed(1)},${(OV - (v / m) * (OV - 4)).toFixed(1)}`).join(" ")} L${ox(sums.length - 1)},${OV} Z`;
  }, [dense, hours]);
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
    if (Math.abs(h - s) >= 6) setRange([Math.min(s, h), Math.max(s, h)]);
  };
  const onOvUp = () => void (drag.current = null);
  const onMainMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = main.current!.getBoundingClientRect();
    const c = Math.round(((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (cols - 1));
    setHover(c >= 0 && c < cols ? c : null);
  };
  const hoverInfo =
    hover !== null
      ? {
          when: whenFmt.format(start + (a + hover * step) * HOUR),
          tot: tot[hover],
          top: list
            .map((l) => ({ l, v: l.v[hover] }))
            .filter((p) => p.v >= 1)
            .sort((p, q) => q.v - p.v)
            .slice(0, 6),
        }
      : null;
  const presets: [string, [number, number]][] = [
    ["Ganze Staffel", [0, hours]],
    ["Erste Woche", [0, Math.min(hours, 7 * 24)]],
    ["Letzte 7 Tage", [Math.max(0, hours - 7 * 24), hours]],
  ];
  const legend = [...list].sort((p, q) => (p.id ? 0 : 1) - (q.id ? 0 : 1) || q.total - p.total);
  const dimmed = (id: string) => !!focus && focus !== id;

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
          <button type="button" aria-pressed={showRaids} onClick={() => setShowRaids(!showRaids)} title={`Die ${RAID_MAX} größten Raids als Bögen, wenn höchstens ${RAID_DAYS} Tage gezeigt werden`}>
            Raids
          </button>
        </div>
      </div>
      <div className="tides__main">
        <svg ref={main} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Zuschauer je Streamer über die Zeit" onPointerMove={onMainMove} onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t.c}>
              <line className="tides__grid" x1={x(t.c)} x2={x(t.c)} y1={T} y2={H - B} />
              <text className="tides__axis" x={x(t.c) + 3} y={H - 8}>
                {t.label}
              </text>
            </g>
          ))}
          {order.map((k) => (
            <path key={list[k].id || "rest"} d={path(k)} fill={color(list[k].rank)} opacity={dimmed(list[k].id) ? 0.18 : 0.92} onClick={() => setFocus(focus === list[k].id || !list[k].id ? null : list[k].id)} className="tides__layer">
              <title>{`${list[k].name}: ${num(Math.round(list[k].total))} Zuschauerstunden im Ausschnitt`}</title>
            </path>
          ))}
          {raidMarks.map((r, k) => (
            <path key={k} className="tides__raid" d={`M${r.px},${r.y1} Q${r.px + 36},${(r.y1 + r.y2) / 2} ${r.px},${r.y2}`} strokeWidth={Math.max(0.75, Math.min(4, Math.sqrt(r.v) / 40))} opacity={focus && focus !== r.from && focus !== r.to ? 0.12 : 0.75}>
              <title>{`Raid ${nameOf.get(r.from) ?? r.from} → ${nameOf.get(r.to) ?? r.to} · ${num(r.v)} Zuschauer · ${whenFmt.format(r.t)}`}</title>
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
              {hoverInfo.top.map(({ l, v }) => (
                <li key={l.id || "rest"}>
                  <i style={{ background: color(l.rank) }} /> {l.name} {num(Math.round(v))}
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
        {legend.map((l) => (
          <li key={l.id || "rest"}>
            {l.id ? (
              <button type="button" aria-pressed={focus === l.id} onClick={() => setFocus(focus === l.id ? null : l.id)} title={`${num(Math.round(l.total))} Zuschauerstunden im Ausschnitt`}>
                <i style={{ background: color(l.rank) }} /> {l.name}
              </button>
            ) : (
              <span className="tides__other">
                <i style={{ background: color(REST) }} /> {l.name}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
