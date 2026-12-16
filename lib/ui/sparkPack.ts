import type { SparkPoint } from "@/lib/players/sparkSeries";

/**
 * Verlaufskurven kompakt zum Browser schicken: höchstens zwei Punkte (kleinster und größter Wert) je Pixel-Spalte,
 * dazu immer erster und letzter Punkt – die Kurve sieht gleich aus. Übertragen als Text
 * „Start in Sekunden;Abstand,Wert;…“ statt Objekten mit ISO-Zeit (ein Bruchteil der Größe).
 */
export function packSpark(points: SparkPoint[], width: number): string {
  if (points.length === 0) return "";
  const ts = points.map((p) => Math.round(Date.parse(p.at) / 1000));
  const keep = thin(ts, points, Math.max(1, Math.round(width)));
  let prev = ts[keep[0]];
  const out = [String(prev)];
  for (const i of keep) {
    out.push(`${ts[i] - prev},${Number(points[i].v.toPrecision(10))}`);
    prev = ts[i];
  }
  return out.join(";");
}

function thin(ts: number[], points: SparkPoint[], cols: number): number[] {
  const n = points.length;
  if (n <= cols * 2) return points.map((_, i) => i);
  const t0 = ts[0];
  const span = Math.max(1, ts[n - 1] - t0);
  const keep: number[] = [0];
  let col = -1;
  let lo = -1;
  let hi = -1;
  const flush = () => {
    if (lo < 0) return;
    if (lo === hi) keep.push(lo);
    else keep.push(Math.min(lo, hi), Math.max(lo, hi));
  };
  for (let i = 1; i < n - 1; i++) {
    const c = Math.floor(((ts[i] - t0) / span) * cols);
    if (c !== col) {
      flush();
      col = c;
      lo = hi = i;
    } else {
      if (points[i].v < points[lo].v) lo = i;
      if (points[i].v > points[hi].v) hi = i;
    }
  }
  flush();
  keep.push(n - 1);
  return keep;
}

export function unpackSpark(data: string): SparkPoint[] {
  if (!data) return [];
  const parts = data.split(";");
  let t = Number(parts[0]);
  const out: SparkPoint[] = [];
  for (let i = 1; i < parts.length; i++) {
    const c = parts[i].indexOf(",");
    t += Number(parts[i].slice(0, c));
    out.push({ at: new Date(t * 1000).toISOString(), v: Number(parts[i].slice(c + 1)) });
  }
  return out;
}
