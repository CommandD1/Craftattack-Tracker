import { dayTimeFmt, timeFmt } from "./dateFormats";

/** 1.234,567 */
export const numberFmt = new Intl.NumberFormat("de-DE");
/** höchstens eine Nachkommastelle */
export const dec1Fmt = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
/** höchstens zwei Nachkommastellen */
export const dec2Fmt = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
/** ohne Nachkommastellen */
export const dec0Fmt = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
/** Zahl mit höchstens d Nachkommastellen */
export const dec = (v: number, d = 1) => v.toLocaleString("de-DE", { maximumFractionDigits: d });
/** Anteil 0–1 als „42 %“ */
export const percent = (v: number) => `${Math.round(v * 100)} %`;
/** Stunden, „3,5 h“ */
export const hoursText = (v: number) => `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} h`;
/** Prozentwert 0–100, fehlend „–“ */
export const percentText = (v: number | null | undefined) => (v == null ? "–" : `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`);
/** Link auf ein Video oder Short */
export const youtubeUrl = (id: string, format: string) => (format === "short" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`);


export const num = (n: number) => numberFmt.format(Math.round(n));
/** Große Zahl in Wert und Einheit getrennt (für Kacheln): „1,2“ „Mio.“, „34“ „Tsd.“, darunter ausgeschrieben */
export const bigParts = (n: number): [string, string | undefined] => (n >= 1e6 ? [dec(n / 1e6), "Mio."] : n >= 10_000 ? [dec(n / 1000, 0), "Tsd."] : [num(n), undefined]);
/** Große Zahl am Stück: „1,2 Mio.“ */
export const bigNum = (n: number) => bigParts(n).filter(Boolean).join(" ");
const ef = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
/** Euro ohne Cent, z. B. „1.234 €“ */
export const eur = (n: number) => ef.format(n);
/** Euro-Spanne in einer Einheit (nach dem oberen Wert): „90–370 Tsd. €“, „1,2–4,8 Mio. €“, „12–48 €“ */
export function eurRange(lo: number, hi: number): string {
  if (hi >= 1e6) return `${dec(lo / 1e6)}–${dec(hi / 1e6)} Mio. €`;
  if (hi >= 10_000) return `${dec(lo / 1000, 0)}–${dec(hi / 1000, 0)} Tsd. €`;
  return `${num(lo)}–${num(hi)} €`;
}
export const hearts = (damage: number) => dec1Fmt.format(damage / 20);

export function duration(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d} T ${h} Std`;
  if (h > 0) return `${h} Std ${m} Min`;
  return `${m} Min`;
}

export function distance(m: number) {
  const r = Math.round(m);
  return r >= 1000 ? `${numberFmt.format(Math.round(r / 100) / 10)} km` : `${r} m`;
}

export function ago(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "–";
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (Number.isNaN(s)) return "–";
  if (s < 90) return "gerade eben";
  const m = Math.round(s / 60);
  if (m < 60) return `vor ${m} Min`;
  const h = Math.round(s / 3600);
  if (h < 24) return `vor ${h} Std`;
  return `vor ${Math.round(s / 86400)} T`;
}

export const dateTime = (iso: string) => dayTimeFmt.format(new Date(iso));
export const time = (iso: string) => timeFmt.format(new Date(iso));

/** Wert und Einheit getrennt, damit die Einheit in engen Listen kleiner gesetzt werden kann */
export function boardParts(key: string, v: number): { value: string; unit: string | null } {
  if (key === "damageDealt") return { value: hearts(v), unit: "Herzen" };
  return { value: boardValue(key, v), unit: null };
}

export function boardValue(key: string, v: number) {
  switch (key) {
    case "playtimeSeconds":
      return duration(v);
    case "distance":
      return distance(v);
    case "damageDealt":
      return `${hearts(v)} Herzen`;
    default:
      return num(v);
  }
}

/** Kopf-Bild über unseren Proxy: kuratierter Kopf von craftattack.one, sonst Mojang-Skin per UUID. */
export const headUrl = (uuid: string | undefined, size = 32, id?: string) =>
  `/api/head/${encodeURIComponent(id ?? "_")}?u=${encodeURIComponent(uuid ?? "")}&s=${size}`;

/** Ganzkörper-Render (3D) über unseren Proxy: kuratiert von craftattack.one, sonst Mojang-Skin per UUID. */
export const skinUrl = (uuid: string | undefined, size = 256, id?: string) =>
  `/api/skin/${encodeURIComponent(id ?? "_")}?u=${encodeURIComponent(uuid ?? "")}&s=${size}`;
