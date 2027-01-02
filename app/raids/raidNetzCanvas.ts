import type { RaidNetzData } from "@/lib/community/raidNetwork";

/** Zeichnen und Treffertest des Raid-Netzes. Reine Funktionen, den Zustand hält `RaidNetz.tsx`. */

export const TOP = 34;
export const HEIGHT = 600;

/** Was unter dem Zeiger liegt: Raider-Knoten, Geraideten-Knoten, Raid-Kante oder Stream-Strich */
export type Hit = { kind: "from" | "to" | "raid"; raid: number } | { kind: "stream"; player: number };

type Raid = { k: number; x: number; ya: number; yb: number; bend: number; w: number; pa: number; pb: number; from: boolean; to: boolean };
export type Geo = {
  width: number;
  r0: number;
  wide: boolean;
  days: [x: number, w: number][];
  ticks: { x: number; label: string | null; bold: boolean }[];
  streams: { x1: number; x2: number; y: number; p: number }[];
  raids: Raid[];
  names: { x: number; y: number; p: number; text: string }[];
};

type Scale = { X: (t: number) => number; Y: (r: number) => number; a: number; b: number; pad: number; rowH: number; left: number; width: number; r0: number; wide: boolean; peak: number };

/** Sichtbare Formen in Bildschirm-Koordinaten (Raster kommt fertig vom Aufrufer) */
export function layout(data: RaidNetzData, spans: [number, number][], s: Scale, grid: Pick<Geo, "days" | "ticks">): Geo {
  const { nodes, pieces, raids, links } = data;
  const { X, Y } = s;
  const row = (n: number) => pieces[nodes[n][1]][0];
  const player = (n: number) => pieces[nodes[n][1]][1];
  const seen = (y: number) => y > TOP - 20 && y < HEIGHT + 20;
  const geo: Geo = { ...grid, width: s.width, r0: s.r0, wide: s.wide, streams: [], raids: [], names: [] };
  for (const [a, b] of links) {
    const [ta, tb, y] = [nodes[a][0], nodes[b][0], Y(row(a))];
    if (tb < s.a - s.pad || ta > s.b + s.pad || !seen(y)) continue;
    geo.streams.push({ x1: X(ta), x2: X(tb), y, p: player(a) });
  }
  raids.forEach(([a, b, v], k) => {
    const t = nodes[a][0];
    if (t < s.a - s.pad || t > s.b + s.pad) return;
    const [ya, yb] = [Y(row(a)), Y(row(b))];
    const [from, to] = [seen(ya), seen(yb)];
    if (!from && !to && Math.sign(ya - TOP) === Math.sign(yb - TOP)) return;
    geo.raids.push({ k, x: X(t), ya, yb, bend: Math.min(40, Math.abs(yb - ya) * 0.2), w: 1 + Math.sqrt(v / s.peak) * Math.max(3, s.rowH * 0.5), pa: player(a), pb: player(b), from, to });
  });
  if (s.rowH >= 14)
    spans.forEach(([a, b], piece) => {
      const [r, p] = pieces[piece];
      const y = Y(r);
      if (!seen(y) || X(b) - X(a) < 110 || b < s.a || a > s.b) return;
      geo.names.push({ x: Math.max(X(a), s.left) + s.r0 + 4, y: y - s.r0 - 3, p, text: data.players[p].name });
    });
  return geo;
}

export type Look = { ink: string; paper: string; raid: string; font: string };

export function draw(g: CanvasRenderingContext2D, geo: Geo, colors: string[], look: Look, active: number | null, hot: Hit | null) {
  const { r0, width } = geo;
  const dim = (...ps: number[]) => (active === null || ps.includes(active) ? 1 : 0.12);
  const isHot = (kind: Hit["kind"], k: number) => hot !== null && hot.kind === kind && hot.kind !== "stream" && hot.raid === k;
  g.clearRect(0, 0, width, HEIGHT);
  g.save();
  g.beginPath();
  g.rect(0, TOP, width, HEIGHT - TOP);
  g.clip();

  g.fillStyle = look.ink;
  g.globalAlpha = 0.035;
  for (const [x, w] of geo.days) g.fillRect(x, TOP, w, HEIGHT - TOP);
  g.globalAlpha = 0.1;
  for (const t of geo.ticks) g.fillRect(t.x - 0.5, TOP, 1, HEIGHT - TOP);

  g.lineCap = "round";
  g.lineWidth = Math.max(2, r0 * 0.8);
  for (const s of geo.streams) {
    g.globalAlpha = 0.8 * dim(s.p);
    g.strokeStyle = colors[s.p];
    g.beginPath();
    g.moveTo(s.x1, s.y);
    g.lineTo(s.x2, s.y);
    g.stroke();
  }

  g.lineCap = "butt";
  g.strokeStyle = look.raid;
  for (const r of geo.raids) {
    g.globalAlpha = isHot("raid", r.k) ? 1 : (geo.wide ? 0.4 : 0.65) * dim(r.pa, r.pb);
    g.lineWidth = r.w;
    g.beginPath();
    g.moveTo(r.x, r.ya);
    g.quadraticCurveTo(r.x + r.bend, (r.ya + r.yb) / 2, r.x, r.yb);
    g.stroke();
  }

  g.font = `600 11px ${look.font}`;
  g.lineJoin = "round";
  g.lineWidth = 3;
  g.strokeStyle = look.paper;
  for (const n of geo.names) {
    g.globalAlpha = dim(n.p);
    g.fillStyle = colors[n.p];
    g.strokeText(n.text, n.x, n.y);
    g.fillText(n.text, n.x, n.y);
  }

  const node = (x: number, y: number, fill: string, stroke: string, w: number, alpha: number) => {
    g.globalAlpha = alpha;
    g.fillStyle = fill;
    g.strokeStyle = stroke;
    g.lineWidth = w;
    g.beginPath();
    g.arc(x, y, r0, 0, 7);
    g.fill();
    g.stroke();
  };
  for (const r of geo.raids) {
    if (r.from) node(r.x, r.ya, look.paper, isHot("from", r.k) ? look.ink : colors[r.pa], 2, dim(r.pa));
    if (r.to) node(r.x, r.yb, colors[r.pb], isHot("to", r.k) ? look.ink : look.paper, isHot("to", r.k) ? 2 : 1, dim(r.pb));
  }
  g.restore();

  g.fillStyle = look.ink;
  g.globalAlpha = 0.75;
  for (const t of geo.ticks) {
    if (!t.label) continue;
    g.font = `${t.bold ? 700 : 400} 11px ${look.font}`;
    g.fillText(t.label, t.x + 3, TOP - 10);
  }
  g.globalAlpha = 1;
}

/** Nächste Form unter dem Zeiger; Knoten vor Raids vor Streams wie in der Zeichenreihenfolge. `slack` = Spielraum in px */
export function hitAt(geo: Geo, x: number, y: number, slack: number): Hit | null {
  if (y < TOP) return null;
  let best: Hit | null = null;
  let near = geo.r0 + slack;
  for (const r of geo.raids) {
    const a = r.from ? Math.hypot(x - r.x, y - r.ya) : Infinity;
    const b = r.to ? Math.hypot(x - r.x, y - r.yb) : Infinity;
    if (a <= near) [near, best] = [a, { kind: "from", raid: r.k }];
    if (b <= near) [near, best] = [b, { kind: "to", raid: r.k }];
  }
  if (best) return best;
  near = Infinity;
  for (const r of geo.raids) {
    // Die Kurve läuft in y gleichmäßig, also gehört zu jeder Höhe genau eine Stelle
    const s = (y - r.ya) / (r.yb - r.ya);
    if (!(s >= 0 && s <= 1)) continue;
    const d = Math.abs(x - r.x - 2 * s * (1 - s) * r.bend);
    if (d <= r.w / 2 + slack && d < near) [near, best] = [d, { kind: "raid", raid: r.k }];
  }
  if (best) return best;
  near = Math.max(2, geo.r0 * 0.8) / 2 + slack;
  for (const s of geo.streams) {
    const d = Math.abs(y - s.y);
    if (d <= near && x >= s.x1 - 1 && x <= s.x2 + 1) [near, best] = [d, { kind: "stream", player: s.p }];
  }
  return best;
}
