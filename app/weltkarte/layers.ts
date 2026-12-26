import { MINE, MINE_RATIO, RESOURCE } from "@/lib/preview/buildSitesShared";
import type { Claim, TerritoryData } from "@/lib/preview/territories";
import type { BuildLayer } from "@/lib/world/buildLayer";
import type { View } from "./worldDraw";

/**
 * Zuschaltbare Ebenen der Weltkarte (?ebene=gebiete,baustellen): Gebiete der Spieler mit den Bauplätzen vom 10.10.
 * (früher /gebiete) und Baustellen (früher /baustellen). Nur Rechnen und Zeichnen; Daten kommen über /weltkarte/ebene.
 */
export type LayerKey = "gebiete" | "baustellen";
export const LAYER_KEYS: LayerKey[] = ["gebiete", "baustellen"];
export type BuildWhat = "p" | "b" | "m";
/** „Nur Abbau“: je Feld mindestens so viel abgebaut */
const MINE_MIN = 150;

/* ---------- Gebiete ---------- */

/** Farbe je Spieler (stabil aus der ID) */
export function hueOf(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}
type Geo = TerritoryData["geo"];
/** Liegt der Weltpunkt im Umriss? (Zeilen-Läufe im Bild der Bauplatz-Karte) */
export function inClaim(c: Claim, geo: Geo, x: number, z: number) {
  if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) return false;
  const u = x / geo.s + geo.ox, v = Math.floor(z / geo.s + geo.oy);
  for (let i = 0; i < c.r.length; i += 3) if (c.r[i] === v && u >= c.r[i + 1] && u < c.r[i + 2] + 1) return true;
  return false;
}
export type ClaimImage = { cv: HTMLCanvasElement; u0: number; v0: number };
/** Alle Umrisse als Bild (1 Bildpunkt = 1 Pixel der Bauplatz-Karte): Fläche durchscheinend, Rand kräftig; markiert = heller */
export function claimImage(claims: Claim[], mark: string | null): ClaimImage | null {
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const c of claims)
    for (let i = 0; i < c.r.length; i += 3) [u0, u1, v0, v1] = [Math.min(u0, c.r[i + 1]), Math.max(u1, c.r[i + 2]), Math.min(v0, c.r[i]), Math.max(v1, c.r[i])];
  if (!Number.isFinite(u0)) return null;
  const w = u1 - u0 + 3, h = v1 - v0 + 3, cv = document.createElement("canvas");
  [cv.width, cv.height] = [w, h];
  const g = cv.getContext("2d");
  if (!g) return null;
  const img = g.createImageData(w, h), m = new Int16Array(w * h);
  claims.forEach((c, n) => {
    for (let i = 0; i < c.r.length; i += 3) for (let u = c.r[i + 1]; u <= c.r[i + 2]; u++) m[(c.r[i] - v0 + 1) * w + u - u0 + 1] = n + 1;
  });
  for (let i = w; i < w * h - w; i++) {
    const n = m[i];
    if (!n) continue;
    const edge = m[i - 1] !== n || m[i + 1] !== n || m[i - w] !== n || m[i + w] !== n, on = claims[n - 1].n === mark;
    img.data.set(edge ? (on ? [255, 255, 255, 255] : [255, 59, 59, 255]) : on ? [255, 90, 90, 110] : [255, 59, 59, 30], i * 4);
  }
  g.putImageData(img, 0, 0);
  return { cv, u0: u0 - 1, v0: v0 - 1 };
}
const PLACE: Record<string, string> = { o: "#ffffff", e: "#ffd966", n: "#ff9b9b" };

function label(g: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, col: string, weight = 600, align: CanvasTextAlign = "center") {
  g.font = `${weight} ${size}px system-ui, sans-serif`;
  g.textAlign = align;
  g.lineJoin = "round";
  g.lineWidth = 4;
  g.strokeStyle = "rgb(0 0 0 / 0.85)";
  g.strokeText(t, x, y);
  g.fillStyle = col;
  g.fillText(t, x, y);
  g.textAlign = "left";
}

/** Gebiete (Felder je Spieler), Viertel, Bauplätze vom 10.10. (Bild aus claimImage) und bekannte Orte */
export function drawTerritory(
  g: CanvasRenderingContext2D,
  d: TerritoryData,
  v: View,
  w: number,
  h: number,
  o: { only: ReadonlySet<string> | null; hover: string | null; claims: ClaimImage | null; name: (id: string) => string },
) {
  const X = (x: number) => (x - v.x) * v.k + w / 2, Z = (z: number) => (z - v.z) * v.k + h / 2;
  g.setLineDash([7, 5]);
  g.lineWidth = 1.5;
  g.strokeStyle = "rgb(255 255 255 / 0.45)";
  for (const [, x0, z0, x1, z1] of d.viertel) g.strokeRect(X(x0), Z(z0), (x1 - x0) * v.k, (z1 - z0) * v.k);
  g.setLineDash([]);
  const s = d.cell * v.k;
  for (const [x, z, p] of d.cells) {
    if (o.only && !o.only.has(p)) continue;
    const px = X(x), pz = Z(z);
    if (px + s < 0 || pz + s < 0 || px > w || pz > h) continue;
    const hue = hueOf(p);
    // weit weg kräftiger, sonst gehen die kleinen Felder unter
    g.fillStyle = `hsl(${hue} 85% 55% / ${o.hover === p ? 0.8 : v.k < 0.25 ? 0.6 : 0.4})`;
    g.fillRect(px, pz, s, s);
    if (s > 6) {
      g.strokeStyle = `hsl(${hue} 90% 65% / 0.9)`;
      g.lineWidth = 1;
      g.strokeRect(px + 0.5, pz + 0.5, s - 1, s - 1);
    }
  }
  if (o.claims) {
    const geo = d.geo, smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    g.drawImage(o.claims.cv, X((o.claims.u0 - geo.ox) * geo.s), Z((o.claims.v0 - geo.oy) * geo.s), o.claims.cv.width * geo.s * v.k, o.claims.cv.height * geo.s * v.k);
    g.imageSmoothingEnabled = smooth;
    for (const c of d.claims) if ((c.x1 - c.x0) * v.k > 60) label(g, c.n, X((c.x0 + c.x1) / 2), Z((c.z0 + c.z1) / 2) + 4, 12, "#ffb3b3", 700);
  }
  // Beschriftung: je Spieler das größte Gebiet groß, weitere klein (erst näher dran)
  const best = new Map<string, number>();
  for (const r of d.regions) best.set(r.p, Math.max(best.get(r.p) ?? 0, r.pts));
  for (const r of d.regions) {
    if (r.pts < 60 || (o.only && !o.only.has(r.p))) continue;
    const main = best.get(r.p) === r.pts;
    if ((main && v.k >= 0.1) || v.k > 0.3) label(g, o.name(r.p), X(r.x), Z(r.z) + 5, main ? 14 : 11, `hsl(${hueOf(r.p)} 90% 78%)`, main ? 700 : 500);
  }
  for (const [n, x, z, k] of d.places) {
    g.beginPath();
    g.arc(X(x), Z(z), 3.5, 0, Math.PI * 2);
    g.fillStyle = PLACE[k] ?? "#fff";
    g.fill();
    if (v.k > 0.25) label(g, n, X(x), Z(z) - 8, 11, PLACE[k] ?? "#fff", 600);
  }
  if (v.k < 0.1) for (const [n, x0, z0] of d.viertel) label(g, n, X(x0) + 4, Z(z0) + 15, 13, "#e8f0ff", 700, "left");
}

/** Gebiet oder Bauplatz unter dem Weltpunkt: Spieler-ID bzw. „c:<Bauplatz>“ */
export function territoryAt(d: TerritoryData, owner: Map<string, string>, x: number, z: number, claims: boolean, only: ReadonlySet<string> | null): string | null {
  const own = owner.get(`${Math.floor(x / d.cell) * d.cell},${Math.floor(z / d.cell) * d.cell}`);
  if (own && (!only || only.has(own))) return own;
  const cl = claims ? d.claims.find((k) => inClaim(k, d.geo, x, z)) : undefined;
  return cl ? `c:${cl.n}` : null;
}

/* ---------- Baustellen ---------- */

/** Zellen der Ansicht: „cx,cz“ → Wert (gebaut, abgebaut oder bei „Nur Abbau“ abgebaut, wo kaum gebaut wurde); Tage als Index in `b.days` */
export function buildCells(b: BuildLayer, dim: number, what: BuildWhat, d0: number, d1: number): Map<string, number> {
  const m = new Map<string, [number, number]>();
  const c = b.cells;
  for (let i = 0; i < c.length; i += 8) {
    if (c[i + 1] !== dim || c[i] < d0 || c[i] > d1) continue;
    const key = `${c[i + 2]},${c[i + 3]}`;
    const e = m.get(key) ?? m.set(key, [0, 0]).get(key)!;
    e[0] += c[i + 4];
    e[1] += c[i + 5];
  }
  const out = new Map<string, number>();
  for (const [key, [p, br]] of m) {
    const val = what === "p" ? p : what === "b" ? br : br >= MINE_MIN && p <= br * MINE_RATIO ? br : 0;
    if (val) out.set(key, val);
  }
  return out;
}
/** Mittlere Höhe je Zelle der Ansicht (beim Bauen bzw. beim Abbau), für den Tooltip */
export function buildHeights(b: BuildLayer, dim: number, what: BuildWhat, d0: number, d1: number): Map<string, number> {
  const m = new Map<string, [number, number]>();
  const c = b.cells, k = what === "p" ? 4 : 5;
  for (let i = 0; i < c.length; i += 8) {
    if (c[i + 1] !== dim || c[i] < d0 || c[i] > d1 || !c[i + k]) continue;
    const key = `${c[i + 2]},${c[i + 3]}`;
    const e = m.get(key) ?? m.set(key, [0, 0]).get(key)!;
    e[0] += c[i + k] * c[i + k + 2];
    e[1] += c[i + k];
  }
  return new Map([...m].map(([key, [s, n]]) => [key, Math.round(s / n)]));
}
export const kindAt = (b: BuildLayer, dim: number, cx: number, cz: number) => b.kinds[`${dim},${Math.floor((cx * b.cell) / MINE)},${Math.floor((cz * b.cell) / MINE)}`] as number | undefined;

/** Zellen einfärben: gebaut gelb, abgebaut blau, „Nur Abbau“ nach Ressource (unbekannt grau); `top` = Wert für volle Farbe */
export function drawBuild(
  g: CanvasRenderingContext2D,
  b: BuildLayer,
  cells: Map<string, number>,
  v: View,
  w: number,
  h: number,
  o: { what: BuildWhat; dim: number; top: number; hover: { x: number; z: number } | null; pick: { x: number; z: number } | null },
) {
  const fade = v.k >= 1 ? 0.55 : v.k >= 0.4 ? 0.8 : 1;
  const s = Math.max(1.5, b.cell * v.k), hue = o.what === "p" ? 38 : 190, ref = Math.log1p(o.top);
  const X = (cx: number) => (cx * b.cell - v.x) * v.k + w / 2, Z = (cz: number) => (cz * b.cell - v.z) * v.k + h / 2;
  for (const [key, val] of cells) {
    const [cx, cz] = key.split(",").map(Number);
    const px = X(cx), pz = Z(cz);
    if (px + s < 0 || pz + s < 0 || px > w || pz > h) continue;
    const f = Math.min(1, Math.log1p(val) / ref);
    const rk = o.what === "m" ? kindAt(b, o.dim, cx, cz) : undefined;
    g.fillStyle =
      o.what === "m"
        ? `hsl(${rk === undefined ? 0 : RESOURCE[rk].hue} ${rk === undefined ? 0 : 85}% ${35 + f * 35}% / ${(0.3 + f * 0.6) * fade})`
        : `hsl(${hue} 95% ${35 + f * 35}% / ${(0.3 + f * 0.6) * fade})`;
    g.fillRect(px, pz, s, s);
  }
  for (const [c, col, lw] of [[o.pick, "#ffd23f", 3], [o.hover, "#fff", 2]] as const) {
    if (!c) continue;
    g.strokeStyle = col;
    g.lineWidth = lw;
    g.strokeRect(X(c.x), Z(c.z), s, s);
  }
}
