import { BUILD_CATS, CAT_UNKNOWN, MINE } from "@/lib/preview/buildSitesShared";
import type { Claim, TerritoryData } from "@/lib/preview/territories";
import type { BuildLayer } from "@/lib/world/buildLayer";
import type { ClipPin } from "@/lib/world/worldClips";
import { TOUR, TOUR_ROUTE, TOUR_STOPS } from "@/lib/world/serverTour";
import { BUILDINGS, buildingArea, buildingCenter } from "@/lib/world/buildings";

/** Reihenfolge der Schilder: große Bauwerke zuerst (kleine weichen bei Überlappung) */
const LABEL_ORDER = BUILDINGS.map((b, i) => [i, buildingArea(b)] as const).sort((a, b) => b[1] - a[1]).map(([i]) => i);
import type { View } from "./worldDraw";

/**
 * Zuschaltbare Ebenen der Weltkarte (?ebene=gebiete,baustellen): Gebiete der Spieler mit den Bauplätzen vom 10.10.
 * (früher /gebiete) und Baustellen (früher /baustellen). Nur Rechnen und Zeichnen; Daten kommen über /weltkarte/ebene.
 */
export type LayerKey = "gebiete" | "baustellen" | "clips" | "tour" | "pfade" | "bauwerke";
export const LAYER_KEYS: LayerKey[] = ["gebiete", "baustellen", "clips", "tour", "pfade", "bauwerke"];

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

/** Eine Zelle der Ansicht: gebaut/abgebaut, mittlere Höhe beim Bauen/Abbau, Blöcke je Kategorie (Index in BUILD_CATS), Lage */
export type BuildCell = { p: number; b: number; yp: number | null; yb: number | null; v: number[]; cx: number; cz: number };
/** Zellen der Ansicht „cx,cz“; Tage als Index in `b.days`. Gebaut und abgebaut werden nach den Anteilen der Blockarten im Gebiet (MINE) auf die Kategorien verteilt. */
export function buildCells(b: BuildLayer, dim: number, d0: number, d1: number): Map<string, BuildCell> {
  // Zahl statt Text als Schlüssel beim Zusammenzählen (viele Tausend Einträge)
  const m = new Map<number, [number, number, number, number, number, number]>();
  const c = b.cells;
  for (let i = 0; i < c.length; i += 8) {
    if (c[i + 1] !== dim || c[i] < d0 || c[i] > d1) continue;
    const key = (c[i + 2] + 32768) * 65536 + (c[i + 3] + 32768);
    let e = m.get(key);
    if (!e) m.set(key, (e = [0, 0, 0, 0, c[i + 2], c[i + 3]]));
    e[0] += c[i + 4];
    e[1] += c[i + 5];
    e[2] += c[i + 4] * c[i + 6];
    e[3] += c[i + 5] * c[i + 7];
  }
  const out = new Map<string, BuildCell>();
  for (const [p, br, yp, yb, cx, cz] of m.values()) {
    if (!p && !br) continue;
    const share = b.cats[`${dim},${Math.floor((cx * b.cell) / MINE)},${Math.floor((cz * b.cell) / MINE)}`] ?? [];
    const v = new Array<number>(BUILD_CATS.length).fill(0);
    for (const [side, n] of [["p", p], ["b", br]] as const) {
      if (!n) continue;
      let got = 0;
      for (let j = 0; j < share.length; j += 2)
        if (BUILD_CATS[share[j]].side === side) {
          v[share[j]] += (n * share[j + 1]) / 1000;
          got += share[j + 1];
        }
      // Rest (kleine Blockarten unter 1 ‰) oder gar nichts bekannt
      if (got < 1000) v[got ? catOther(side) : CAT_UNKNOWN[side]] += (n * (1000 - got)) / 1000;
    }
    out.set(`${cx},${cz}`, { p, b: br, yp: p ? Math.round(yp / p) : null, yb: br ? Math.round(yb / br) : null, v, cx, cz });
  }
  return out;
}
const catOther = (side: "p" | "b") => BUILD_CATS.findIndex((c) => c.key === `${side}-sonst`);
const RGB = BUILD_CATS.map((c) => [1, 3, 5].map((i) => parseInt(c.color.slice(i, i + 2), 16)));
/** Wert (Blöcke der eingeschalteten Kategorien) und Mischfarbe je Zelle */
export type ShownCell = { val: number; rgb: number[]; cx: number; cz: number };
export function shownCells(cells: Map<string, BuildCell>, off: ReadonlySet<number>): Map<string, ShownCell> {
  const out = new Map<string, ShownCell>();
  for (const [key, cell] of cells) {
    // Gewicht n² statt n: die stärkste Kategorie überwiegt, sonst mitteln sich viele Farben zu Grau
    let val = 0, wsum = 0;
    const rgb = [0, 0, 0];
    cell.v.forEach((n, ci) => {
      if (!n || off.has(ci)) return;
      val += n;
      wsum += n * n;
      for (let j = 0; j < 3; j++) rgb[j] += RGB[ci][j] * n * n;
    });
    if (val >= 0.5) out.set(key, { val, rgb: saturate(rgb.map((x) => x / wsum)), cx: cell.cx, cz: cell.cz });
  }
  return out;
}

/** Größter Wert einer Zelle (Farbskala) */
export const topValue = (cells: Map<string, ShownCell>) => {
  let t = 1;
  for (const c of cells.values()) t = Math.max(t, c.val);
  return t;
};

/** Zellen einmal als Bild (1 Bildpunkt je Zelle); beim Zeichnen wird es nur noch skaliert statt jede Zelle einzeln gemalt */
export type BuildRaster = { img: HTMLCanvasElement; cx0: number; cz0: number };
export function buildRaster(cells: Map<string, ShownCell>, top: number): BuildRaster | null {
  if (!cells.size || typeof document === "undefined") return null;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const c of cells.values()) {
    if (c.cx < x0) x0 = c.cx;
    if (c.cx > x1) x1 = c.cx;
    if (c.cz < z0) z0 = c.cz;
    if (c.cz > z1) z1 = c.cz;
  }
  const W = x1 - x0 + 1, H = z1 - z0 + 1;
  if (W * H > 16e6) return null;
  const img = document.createElement("canvas");
  img.width = W;
  img.height = H;
  const g = img.getContext("2d");
  if (!g) return null;
  const px = g.createImageData(W, H), ref = Math.log1p(top);
  for (const { val, rgb, cx, cz } of cells.values()) {
    const o = ((cz - z0) * W + (cx - x0)) * 4, f = Math.min(1, Math.log1p(val) / ref);
    px.data[o] = rgb[0];
    px.data[o + 1] = rgb[1];
    px.data[o + 2] = rgb[2];
    px.data[o + 3] = Math.round((0.3 + f * 0.65) * 255);
  }
  g.putImageData(px, 0, 0);
  return { img, cx0: x0, cz0: z0 };
}

/** Mischfarbe kräftig halten: Sättigung (HSL) mindestens 65 %, Helligkeit 35–65 % */
function saturate([r, g, b]: number[]): number[] {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, l = (mx + mn) / 2, d = mx - mn;
  if (d < 0.02) return [r, g, b].map(Math.round);
  const s0 = d / (1 - Math.abs(2 * l - 1));
  const R = r / 255, G = g / 255, B = b / 255;
  let hue = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
  hue = (hue * 60 + 360) % 360;
  const s = Math.max(0.65, s0), L = Math.min(0.65, Math.max(0.35, l));
  const c = (1 - Math.abs(2 * L - 1)) * s, x = c * (1 - Math.abs(((hue / 60) % 2) - 1)), m = L - c / 2;
  const [a, bb, cc] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return [a, bb, cc].map((v) => Math.round((v + m) * 255));
}

/** Zellen einfärben: das vorbereitete Bild (buildRaster) skaliert, darüber Rahmen für Auswahl und Maus */
export function drawBuild(
  g: CanvasRenderingContext2D,
  b: BuildLayer,
  raster: BuildRaster | null,
  v: View,
  w: number,
  h: number,
  o: { hover: { x: number; z: number } | null; pick: { x: number; z: number } | null },
) {
  const fade = v.k >= 1 ? 0.55 : v.k >= 0.4 ? 0.8 : 1;
  const s = b.cell * v.k;
  const X = (cx: number) => (cx * b.cell - v.x) * v.k + w / 2, Z = (cz: number) => (cz * b.cell - v.z) * v.k + h / 2;
  if (raster) {
    g.save();
    g.imageSmoothingEnabled = false;
    g.globalAlpha = fade;
    g.drawImage(raster.img, X(raster.cx0), Z(raster.cz0), raster.img.width * s, raster.img.height * s);
    g.restore();
  }
  for (const [c, col, lw] of [[o.pick, "#ffd23f", 3], [o.hover, "#fff", 2]] as const) {
    if (!c) continue;
    g.strokeStyle = col;
    g.lineWidth = lw;
    g.strokeRect(X(c.x), Z(c.z), Math.max(1.5, s), Math.max(1.5, s));
  }
}

/* ---------- Clips ---------- */

/** Clips in Dimension, Zeitraum und Spielerauswahl, wenig gesehene zuerst (die meistgesehenen liegen oben) */
export function shownClips(clips: ClipPin[], dim: number, from: number, until: number, only: ReadonlySet<string> | null): number[] {
  const out: number[] = [];
  clips.forEach((c, i) => {
    if (c[5] === dim && c[2] >= from && c[2] < until && (!only || only.has(c[1]))) out.push(i);
  });
  return out.sort((a, b) => clips[a][7] - clips[b][7]);
}
/** Kantenlänge in Bildpunkten nach Aufrufen: 8 … 18 */
export const clipSize = (views: number) => Math.min(18, 8 + 2.5 * Math.log10(views + 1));

/** Clips als kleine Filmklappen in der Farbe des Spielers; markierter Clip mit Unsicherheitskreis */
export function drawClips(g: CanvasRenderingContext2D, clips: ClipPin[], shown: number[], v: View, w: number, h: number, color: (id: string) => string, mark: number) {
  const X = (x: number) => (x - v.x) * v.k + w / 2, Z = (z: number) => (z - v.z) * v.k + h / 2;
  const one = (i: number, hi: boolean) => {
    const c = clips[i], px = X(c[3]), pz = Z(c[4]), s = clipSize(c[7]) * (hi ? 1.3 : 1);
    if (px < -s || pz < -s || px > w + s || pz > h + s) return;
    g.fillStyle = color(c[1]);
    g.strokeStyle = hi ? "#ffd23f" : "#fff";
    g.lineWidth = hi ? 3 : 1.5;
    g.beginPath();
    g.roundRect(px - s / 2, pz - s / 2, s, s, 2);
    g.fill();
    g.stroke();
    // Abspielzeichen
    g.fillStyle = "#fff";
    g.beginPath();
    g.moveTo(px - s * 0.18, pz - s * 0.24);
    g.lineTo(px + s * 0.26, pz);
    g.lineTo(px - s * 0.18, pz + s * 0.24);
    g.closePath();
    g.fill();
  };
  for (const i of shown) if (i !== mark) one(i, false);
  if (mark >= 0) {
    const c = clips[mark];
    if (c[6] > 0) {
      g.save();
      g.setLineDash([4, 4]);
      g.strokeStyle = "#ffd23f";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(X(c[3]), Z(c[4]), Math.max(6, c[6] * v.k), 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    one(mark, true);
  }
}

/** Clip unter dem Mauszeiger (Bildpunkte), der meistgesehene bei Überlappung */
export function clipAt(clips: ClipPin[], shown: number[], v: View, w: number, h: number, px: number, py: number): number {
  let best = -1;
  for (const i of shown) {
    const c = clips[i], s = clipSize(c[7]) / 2 + 3;
    if (Math.abs((c[3] - v.x) * v.k + w / 2 - px) <= s && Math.abs((c[4] - v.z) * v.k + h / 2 - py) <= s) best = i;
  }
  return best;
}

/* ---------- Servertour (Base-Marker von EinfachGustafs Weltkarte) ---------- */

const SW = 14, SH = 15, TIP = 6;
/** Heller Marker: Buchstabe dunkel */
const light = (hex: string) => parseInt(hex.slice(1, 3), 16) * 0.3 + parseInt(hex.slice(3, 5), 16) * 0.59 + parseInt(hex.slice(5, 7), 16) * 0.11 > 170;

/** Route in Reihenfolge des Videos und Schild-Marker wie auf Gustafs Karte (Spitze = Ort); unsicher = gestrichelter Rand, offen = blass */
export function drawTour(g: CanvasRenderingContext2D, v: View, w: number, h: number, mark: number) {
  const X = (x: number) => (x - v.x) * v.k + w / 2, Z = (z: number) => (z - v.z) * v.k + h / 2;
  g.save();
  g.setLineDash([6, 6]);
  g.lineWidth = 2;
  g.strokeStyle = "rgb(255 255 255 / 0.55)";
  g.beginPath();
  TOUR_ROUTE.forEach(([x, z], n) => (n ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
  g.stroke();
  g.restore();
  // Halte ohne Marker: Ring (Ort aus Positionen) bzw. gestrichelter Ring (nur Bauplatz)
  TOUR_STOPS.forEach(([, x, z, , src], j) => {
    const px = X(x), pz = Z(z), hi = mark === TOUR.length + j, r = hi ? 8 : 6;
    if (px < -10 || pz < -10 || px > w + 10 || pz > h + 10) return;
    g.beginPath();
    g.arc(px, pz, r, 0, Math.PI * 2);
    g.fillStyle = "rgb(20 20 30 / 0.75)";
    g.fill();
    g.setLineDash(src === "bau" ? [3, 2] : []);
    g.lineWidth = hi ? 2.5 : 2;
    g.strokeStyle = hi ? "#ffd23f" : "#fff";
    g.stroke();
    g.setLineDash([]);
  });
  const s = v.k < 0.12 ? 0.75 : 1;
  const one = (i: number, hi: boolean) => {
    const [l, col, x, z, , sure] = TOUR[i], px = X(x), pz = Z(z), k = s * (hi ? 1.35 : 1);
    if (px < -30 || pz < -40 || px > w + 30 || pz > h + 10) return;
    const hw = (SW / 2) * k, top = pz - (SH + TIP) * k;
    g.globalAlpha = sure || hi ? 1 : 0.6;
    g.beginPath();
    g.moveTo(px - hw, top);
    g.lineTo(px + hw, top);
    g.lineTo(px + hw, top + SH * k);
    g.lineTo(px, pz);
    g.lineTo(px - hw, top + SH * k);
    g.closePath();
    g.fillStyle = col;
    g.fill();
    g.setLineDash(sure === 2 || hi ? [] : [3, 2]);
    g.lineWidth = hi ? 2.5 : 1.5;
    g.strokeStyle = hi ? "#ffd23f" : light(col) ? "rgb(0 0 0 / 0.6)" : "#fff";
    g.stroke();
    g.setLineDash([]);
    g.font = `700 ${Math.round(11 * k)}px ui-monospace, monospace`;
    g.textAlign = "center";
    g.fillStyle = light(col) ? "#111" : "#fff";
    g.fillText(l, px, top + SH * k * 0.78);
    g.textAlign = "left";
    g.globalAlpha = 1;
  };
  TOUR.forEach((_, i) => i !== mark && one(i, false));
  if (mark >= 0 && mark < TOUR.length) one(mark, true);
}

/** Marker (Index in TOUR) oder Halt (TOUR.length + Index in TOUR_STOPS) unter dem Mauszeiger (Bildpunkte) */
export function tourAt(v: View, w: number, h: number, px: number, py: number): number {
  let best = -1, bd = Infinity;
  const near = (x: number, z: number, lift: number, i: number) => {
    const d = Math.hypot((x - v.x) * v.k + w / 2 - px, (z - v.z) * v.k + h / 2 - lift - py);
    if (d < 13 && d < bd) [best, bd] = [i, d];
  };
  TOUR.forEach(([, , x, z], i) => near(x, z, (SH + TIP) / 2, i));
  TOUR_STOPS.forEach(([, x, z], j) => near(x, z, 0, TOUR.length + j));
  return best;
}

/* ---------- Trampelpfade ---------- */

/** Wie lib/preview/trails.ts: je Linie [Spieler (Median), x, z, dx, dz, …] in halben Rasterzellen */
export type TrailLines = { lines: number[][]; maxPlayers: number; minPlayers: number };
export type TrailData = { g: number; ow: TrailLines | null; nether: TrailLines | null };
const TRAIL_STEPS = 6;
const TRAIL_COLORS = ["#7a6420", "#9c7f22", "#bf9a24", "#dcb22a", "#f5ca3a", "#fff0a8"];
const trailCache = new WeakMap<TrailLines, Path2D[]>();
/** Je Stufe (Spielerzahl) ein Pfad in Weltkoordinaten, einmal gebaut */
function trailPaths(L: TrailLines, g: number) {
  let ps = trailCache.get(L);
  if (ps) return ps;
  ps = Array.from({ length: TRAIL_STEPS }, () => new Path2D());
  const span = Math.max(1, L.maxPlayers - L.minPlayers), f = g / 2;
  for (const l of L.lines) {
    const b = Math.min(TRAIL_STEPS - 1, Math.floor(Math.sqrt(Math.max(0, l[0] - L.minPlayers) / span) * TRAIL_STEPS));
    let x = l[1], z = l[2];
    ps[b].moveTo(x * f, z * f);
    for (let i = 3; i + 1 < l.length; i += 2) {
      x += l[i];
      z += l[i + 1];
      ps[b].lineTo(x * f, z * f);
    }
  }
  trailCache.set(L, ps);
  return ps;
}
/** Trampelpfade der Dimension (0 Oberwelt, 1 Nether); dicker und heller, je mehr Spieler den Weg nehmen */
export function drawTrails(g: CanvasRenderingContext2D, d: TrailData, dim: number, v: View, w: number, h: number) {
  const L = dim === 0 ? d.ow : dim === 1 ? d.nether : null;
  if (!L) return;
  const ps = trailPaths(L, d.g);
  g.save();
  g.translate(w / 2 - v.x * v.k, h / 2 - v.z * v.k);
  g.scale(v.k, v.k);
  g.lineCap = "round";
  g.lineJoin = "round";
  // dunkler Rand, damit die Wege auf heller Landschaft lesbar bleiben
  for (let b = 0; b < TRAIL_STEPS; b++) {
    const px = 1.6 + b * 0.9;
    g.strokeStyle = "rgb(0 0 0 / 0.55)";
    g.lineWidth = (px + 2) / v.k;
    g.stroke(ps[b]);
  }
  for (let b = 0; b < TRAIL_STEPS; b++) {
    g.strokeStyle = TRAIL_COLORS[b];
    g.lineWidth = (1.6 + b * 0.9) / v.k;
    g.stroke(ps[b]);
  }
  g.restore();
}

/* ---------- Bauwerke (lib/world/buildings.ts) ---------- */

export type LabelBox = { i: number; x: number; y: number; w: number; h: number };

/** Umrisse (gestrichelt, leicht gefüllt) und Namensschilder; gibt die Schilder zum Anklicken zurück */
export function drawBuildings(g: CanvasRenderingContext2D, v: View, w: number, h: number, mark: number): LabelBox[] {
  const X = (x: number) => (x - v.x) * v.k + w / 2, Z = (z: number) => (z - v.z) * v.k + h / 2;
  const boxes: LabelBox[] = [];
  g.save();
  BUILDINGS.forEach((b, i) => {
    const hi = i === mark;
    g.beginPath();
    for (let j = 0; j < b.poly.length; j += 2) (j ? g.lineTo : g.moveTo).call(g, X(b.poly[j]), Z(b.poly[j + 1]));
    g.closePath();
    // Durchgezogen = Umriss bekannt, gestrichelt = nach Laufwegen, gepunktet ohne Fläche = nur die Stelle
    g.fillStyle = hi ? "rgb(255 210 63 / 0.25)" : "rgb(255 210 63 / 0.1)";
    if (b.rough !== "ort") g.fill();
    g.setLineDash(b.rough === "ort" ? [2, 5] : b.rough === "form" ? [8, 5] : []);
    g.lineWidth = (hi ? 3 : 2) - (b.rough === "ort" ? 0.5 : 0);
    g.strokeStyle = hi ? "#ffd23f" : "rgb(255 210 63 / 0.85)";
    g.stroke();
  });
  g.setLineDash([]);
  // Schilder erst ab etwas Nähe; gewähltes zuerst, dann große vor kleinen, überlappende fallen weg
  g.font = "600 12px system-ui, sans-serif";
  const order = mark >= 0 ? [mark, ...LABEL_ORDER.filter((i) => i !== mark)] : LABEL_ORDER;
  for (const i of order) {
    const b = BUILDINGS[i], hi = i === mark;
    if (v.k < 0.2 && !hi) continue;
    const [cx, cz] = buildingCenter(b), px = X(cx), py = Z(cz);
    const tw = g.measureText(b.name).width + 14, th = 20;
    if (px + tw / 2 < 0 || px - tw / 2 > w || py < -th || py > h + th) continue;
    const bx = px - tw / 2, by = py - th / 2;
    if (!hi && boxes.some((o) => bx < o.x + o.w + 4 && bx + tw + 4 > o.x && by < o.y + o.h + 2 && by + th + 2 > o.y)) continue;
    g.fillStyle = hi ? "#ffd23f" : "rgb(20 17 28 / 0.85)";
    g.fillRect(bx, by, tw, th);
    g.fillStyle = "#ffd23f";
    g.fillRect(bx, by, 3, th);
    g.fillStyle = hi ? "#14111c" : "#fff";
    g.fillText(b.name, bx + 9, by + 14);
    boxes.push({ i, x: bx, y: by, w: tw, h: th });
  }
  g.restore();
  return boxes;
}

/** Schild unter dem Zeiger, sonst Umriss, in dem der Punkt (Weltkoordinaten) liegt; -1 = keins */
export function buildingAt(boxes: LabelBox[], px: number, py: number, wx: number, wz: number): number {
  const lb = boxes.find((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
  if (lb) return lb.i;
  // Liegt eines im anderen (Bank in der Post), zählt das kleinere
  const area = (p: number[]) => Math.abs(p.reduce((s, v, i) => (i % 2 ? s : s + v * p[(i + 3) % p.length] - p[(i + 2) % p.length] * p[i + 1]), 0));
  let best = -1;
  BUILDINGS.forEach((b, n) => {
    let inside = false;
    for (let i = 0, j = b.poly.length - 2; i < b.poly.length; j = i, i += 2) {
      const xi = b.poly[i], zi = b.poly[i + 1], xj = b.poly[j], zj = b.poly[j + 1];
      if (zi > wz !== zj > wz && wx < ((xj - xi) * (wz - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside && (best < 0 || area(b.poly) < area(BUILDINGS[best].poly))) best = n;
  });
  return best;
}

/** Nur das Schild (für Klicks, damit die Fläche darunter klickbar bleibt) */
export function buildingLabelAt(boxes: LabelBox[], px: number, py: number): number {
  return boxes.find((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h)?.i ?? -1;
}
