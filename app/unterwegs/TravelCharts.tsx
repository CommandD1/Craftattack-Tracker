import Link from "next/link";
import { dec, headUrl, num } from "@/lib/ui/format";
import { FAR_STEPS, Y_MIN, Y_STEP } from "@/lib/world/worldTravel";

/**
 * Diagramme auf /unterwegs (Server, reines SVG mit <title> als Tooltip): Tageszeit und Staffel je Dimension,
 * Höhenprofil der Oberwelt, Entfernung von der Basis, Tempo gegen gesehene Zeit.
 */

export const DIMS = ["Oberwelt", "Nether", "End"] as const;
export const DIM_COLORS = ["var(--grass)", "var(--redstone)", "var(--amethyst)"];

const hText = (h: number) => (h >= 10 ? `${num(Math.round(h))} h` : h >= 1 ? `${dec(h, 1)} h` : `${num(Math.round(h * 60))} Min`);
const pct = (v: number, t: number) => `${t ? Math.round((v / t) * 100) : 0} %`;
const niceTop = (max: number) => {
  const step = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => max / s <= 4) ?? 10_000;
  return { step, top: Math.max(step, Math.ceil(max / step) * step) };
};

function DimLegend() {
  return (
    <p className="uw-legend">
      {DIMS.map((d, i) => (
        <span key={d}>
          <i style={{ background: DIM_COLORS[i] }} aria-hidden="true" /> {d}
        </span>
      ))}
    </p>
  );
}

/** Gestapelte Säulen je Dimension; `cols[i]` = [Oberwelt, Nether, End] in Stunden */
function Stacked({ cols, label, tick, tip, H = 150 }: { cols: [number, number, number][]; label: string; tick: (i: number) => string | null; tip: (i: number) => string; H?: number }) {
  const W = 600, L = 40, B = 18;
  const max = Math.max(0.01, ...cols.map((c) => c[0] + c[1] + c[2]));
  const { step, top } = niceTop(max);
  const bw = (W - L) / cols.length;
  const y = (v: number) => H - (v / top) * H;
  return (
    <svg className="uw-chart" viewBox={`0 0 ${W} ${H + B}`} role="img" aria-label={label}>
      {Array.from({ length: Math.round(top / step) + 1 }, (_, k) => k * step).map((v) => (
        <g key={v} className="uw-grid">
          <line x1={L} x2={W} y1={y(v)} y2={y(v)} />
          <text x={L - 6} y={y(v) + 4} textAnchor="end">{v ? `${num(v)} h` : "0"}</text>
        </g>
      ))}
      {cols.map((c, i) => {
        let acc = 0;
        const t = tick(i);
        return (
          <g key={i}>
            <title>{tip(i)}</title>
            <rect x={L + i * bw} y={0} width={bw} height={H} className="uw-hit" />
            {c.map((v, d) => {
              if (v <= 0) return null;
              const h = (v / top) * H;
              acc += h;
              return <rect key={d} x={L + i * bw + (bw > 6 ? 1 : 0)} y={H - acc} width={Math.max(1, bw - (bw > 6 ? 2 : 0))} height={Math.max(0.5, h)} style={{ fill: DIM_COLORS[d] }} />;
            })}
            {t && (
              <text x={L + i * bw + bw / 2} y={H + 14} textAnchor="middle" className="uw-tick">
                {t}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function HourChart({ hourDims }: { hourDims: number[] }) {
  const cols = Array.from({ length: 24 }, (_, h) => [hourDims[h * 3], hourDims[h * 3 + 1], hourDims[h * 3 + 2]] as [number, number, number]);
  return (
    <>
      <DimLegend />
      <Stacked
        cols={cols}
        label="Gesehene Stunden je Uhrzeit und Dimension"
        tick={(h) => (h % 3 === 0 ? `${h}` : null)}
        tip={(h) => {
          const c = cols[h], t = c[0] + c[1] + c[2];
          return `${h}–${h + 1} Uhr: ${hText(t)} · ${DIMS.map((d, i) => `${d} ${pct(c[i], t)}`).join(" · ")}`;
        }}
      />
    </>
  );
}

export function SeasonChart({ dayDims, from }: { dayDims: number[]; from: number }) {
  const n = Math.floor(dayDims.length / 3);
  const cols = Array.from({ length: n }, (_, d) => [dayDims[d * 3], dayDims[d * 3 + 1], dayDims[d * 3 + 2]] as [number, number, number]);
  const day0 = Math.floor(from / 86_400) * 86_400_000;
  const date = (i: number) => new Date(day0 + i * 86_400_000 + 43_200_000);
  return (
    <>
      <DimLegend />
      <Stacked
        cols={cols}
        label="Gesehene Stunden je Tag und Dimension"
        tick={(i) => {
          const d = date(i).getUTCDate();
          return d === 1 || d === 15 ? `${d}.${date(i).getUTCMonth() + 1}.` : null;
        }}
        tip={(i) => {
          const c = cols[i], t = c[0] + c[1] + c[2];
          return `${date(i).toLocaleDateString("de-DE", { timeZone: "UTC", weekday: "short", day: "numeric", month: "numeric" })}: ${hText(t)}${t ? ` · ${DIMS.map((d, k) => `${d} ${pct(c[k], t)}`).join(" · ")}` : ""}`;
        }}
      />
    </>
  );
}

/** Marken im Höhenprofil (Minecraft 1.21) */
const Y_MARKS: { y: number; label: string }[] = [
  { y: -59, label: "Diamanten" },
  { y: 0, label: "Tiefenschiefer" },
  { y: 63, label: "Meeresspiegel" },
  { y: 120, label: "Berge" },
];

export function HeightChart({ yHist }: { yHist: number[] }) {
  const total = yHist.reduce((a, b) => a + b, 0) || 1;
  // Oben abschneiden, wo nichts mehr kommt (mindestens bis Y 160)
  let last = yHist.length - 1;
  while (last > 28 && yHist[last] < total * 0.001) last--;
  const rows = yHist.slice(0, last + 1);
  const RH = 7, W = 600, L = 46, R = 110;
  const H = rows.length * RH;
  const max = Math.max(...rows) || 1;
  const yPos = (yy: number) => H - ((yy - Y_MIN) / Y_STEP) * RH;
  return (
    <svg className="uw-chart" viewBox={`0 0 ${W} ${H + 8}`} role="img" aria-label="Gesehene Zeit in der Oberwelt je Höhe">
      {rows.map((v, i) => {
        const lo = Y_MIN + i * Y_STEP;
        const w = (v / max) * (W - L - R);
        return (
          <g key={i}>
            <title>{`Y ${lo} bis ${lo + Y_STEP - 1}: ${hText(v)} (${pct(v, total)})`}</title>
            <rect x={L} y={H - (i + 1) * RH} width={W - L - R} height={RH} className="uw-hit" />
            {v > 0 && <rect x={L} y={H - (i + 1) * RH + 1} width={Math.max(1, w)} height={RH - 2} rx={2} className={lo < 0 ? "uw-y uw-y--deep" : lo < 50 ? "uw-y uw-y--cave" : lo < 100 ? "uw-y" : "uw-y uw-y--high"} />}
          </g>
        );
      })}
      {[-64, 0, 64, 128, 192, 256, 320].filter((v) => (v - Y_MIN) / Y_STEP <= rows.length).map((v) => (
        <g key={v} className="uw-grid">
          <line x1={L - 4} x2={L} y1={yPos(v)} y2={yPos(v)} />
          <text x={L - 8} y={yPos(v) + 4} textAnchor="end">{`Y ${v}`}</text>
        </g>
      ))}
      {Y_MARKS.filter((m) => (m.y - Y_MIN) / Y_STEP < rows.length).map((m) => (
        <g key={m.label} className="uw-mark">
          <line x1={L} x2={W - R + 6} y1={yPos(m.y)} y2={yPos(m.y)} />
          <text x={W - R + 10} y={yPos(m.y) + 4}>{m.label}</text>
        </g>
      ))}
    </svg>
  );
}

const FAR_LABELS = [...FAR_STEPS.map((s, i) => (i === 0 ? `bis ${num(s)}` : `${num(FAR_STEPS[i - 1])}–${num(s)}`)), `über ${num(FAR_STEPS[FAR_STEPS.length - 1])}`];

export function FarChart({ far }: { far: number[] }) {
  const total = far.reduce((a, b) => a + b, 0) || 1;
  const max = Math.max(...far) || 1;
  return (
    <ol className="uw-far" aria-label="Gesehene Zeit in der Oberwelt nach Entfernung von der Basis">
      {far.map((v, i) => (
        <li key={i} title={`${FAR_LABELS[i]} Blöcke von der Basis: ${hText(v)}`}>
          <span className="uw-far__label">{FAR_LABELS[i]}</span>
          <span className="uw-far__bar">
            <i style={{ width: `${(v / max) * 100}%`, opacity: 1 - i * 0.1 }} />
          </span>
          <b>{pct(v, total)}</b>
        </li>
      ))}
    </ol>
  );
}

export type TempoPoint = { id: string; name: string; uuid?: string; hours: number; kmh: number; sel: boolean; href: string };

/** Tempo (Kilometer je gesehener Stunde) gegen gesehene Zeit, Köpfe als Punkte; x als Wurzel, damit die vielen Kleinen nicht kleben */
export function TempoScatter({ points }: { points: TempoPoint[] }) {
  const W = 720, H = 360, L = 50, B = 30, T = 10, R = 14;
  const maxH = Math.max(1, ...points.map((p) => p.hours));
  const maxK = Math.max(0.1, ...points.map((p) => p.kmh));
  const xt = niceTop(maxH), yt = niceTop(maxK);
  const X = (h: number) => L + Math.sqrt(h / xt.top) * (W - L - R);
  const Y = (k: number) => T + (1 - k / yt.top) * (H - T - B);
  const xTicks = [0, 1, 5, 10, 25, 50, 100, 200, 400, 800].filter((v) => v <= xt.top);
  const avg = points.reduce((s, p) => s + p.kmh * p.hours, 0) / Math.max(1, points.reduce((s, p) => s + p.hours, 0));
  const ordered = [...points].sort((a, b) => Number(a.sel) - Number(b.sel));
  return (
    <svg className="uw-chart uw-scatter" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Tempo gegen gesehene Zeit je Spieler">
      {Array.from({ length: Math.round(yt.top / yt.step) + 1 }, (_, k) => k * yt.step).map((v) => (
        <g key={`y${v}`} className="uw-grid">
          <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} />
          <text x={L - 6} y={Y(v) + 4} textAnchor="end">{dec(v, yt.step < 1 ? 1 : 0)}</text>
        </g>
      ))}
      {xTicks.map((v) => (
        <g key={`x${v}`} className="uw-grid">
          <line x1={X(v)} x2={X(v)} y1={T} y2={H - B} />
          <text x={X(v)} y={H - B + 16} textAnchor="middle">{`${num(v)} h`}</text>
        </g>
      ))}
      <text x={L + 4} y={T + 12} className="uw-axislabel">km je Stunde</text>
      <g className="uw-mark">
        <line x1={L} x2={W - R} y1={Y(avg)} y2={Y(avg)} />
        <text x={W - R - 4} y={Y(avg) - 4} textAnchor="end">{`Schnitt ${dec(avg, 1)} km/h`}</text>
      </g>
      {ordered.map((p) => {
        const s = p.sel ? 26 : 16;
        return (
          <Link key={p.id} href={p.href}>
            <title>{`${p.name}: ${dec(p.kmh, 1)} km je Stunde, ${hText(p.hours)} gesehen`}</title>
            <rect x={X(p.hours) - s / 2 - 1} y={Y(p.kmh) - s / 2 - 1} width={s + 2} height={s + 2} className={p.sel ? "uw-dot uw-dot--sel" : "uw-dot"} />
            <image href={headUrl(p.uuid, 32, p.id)} x={X(p.hours) - s / 2} y={Y(p.kmh) - s / 2} width={s} height={s} style={{ imageRendering: "pixelated" }} />
          </Link>
        );
      })}
    </svg>
  );
}
