/**
 * Ingame-Präfixe („[GHG] <Name> …“) – reine Logik für Browser und Server (/vorschau/<key>/praefixe).
 *
 * Auf dem Server gibt es nur wenige feste Präfixe; die Texterkennung liest sie aber oft falsch (GHG → OHO, PTSMT →
 * FTSMT …). Die Seite legt die echten Präfixe als „Standards“ fest (Text + Minecraft-Farbe). Jede gelesene Schreibweise
 * gehört dann zu einem Standard: von Hand (alias), als Rauschen (ignore) oder automatisch über einen Abstand, der
 * typische OCR-Verwechslungen billig macht. Je Spieler und Tag gewinnt der häufigste Standard; Zeiträume von Hand
 * (players[id] = Wechsel ab Tag X) haben Vorrang.
 */
import { momentHref } from "../media/momentHref";

/** Die 16 Chatfarben von Minecraft (Name wie in /tellraw, Code §0–§f) */
export const MC_COLORS = [
  { id: "black", code: "0", hex: "#000000", label: "Schwarz" },
  { id: "dark_blue", code: "1", hex: "#0000AA", label: "Dunkelblau" },
  { id: "dark_green", code: "2", hex: "#00AA00", label: "Dunkelgrün" },
  { id: "dark_aqua", code: "3", hex: "#00AAAA", label: "Türkis" },
  { id: "dark_red", code: "4", hex: "#AA0000", label: "Dunkelrot" },
  { id: "dark_purple", code: "5", hex: "#AA00AA", label: "Lila" },
  { id: "gold", code: "6", hex: "#FFAA00", label: "Gold" },
  { id: "gray", code: "7", hex: "#AAAAAA", label: "Grau" },
  { id: "dark_gray", code: "8", hex: "#555555", label: "Dunkelgrau" },
  { id: "blue", code: "9", hex: "#5555FF", label: "Blau" },
  { id: "green", code: "a", hex: "#55FF55", label: "Grün" },
  { id: "aqua", code: "b", hex: "#55FFFF", label: "Hellblau" },
  { id: "red", code: "c", hex: "#FF5555", label: "Rot" },
  { id: "light_purple", code: "d", hex: "#FF55FF", label: "Pink" },
  { id: "yellow", code: "e", hex: "#FFFF55", label: "Gelb" },
  { id: "white", code: "f", hex: "#FFFFFF", label: "Weiß" },
] as const;

/** Klammern um das Präfix sind auf dem Server grau (§7) */
export const BRACKET_DEFAULT = "gray";

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
export const isColor = (c: unknown): c is string => typeof c === "string" && (HEX_RE.test(c) || MC_COLORS.some((m) => m.id === c));
/** Farbname oder #rrggbb → #rrggbb */
export const colorHex = (c: string) => MC_COLORS.find((m) => m.id === c)?.hex ?? (HEX_RE.test(c) ? c : "#FFFFFF");
/** Schattenfarbe wie im Spiel (¼ Helligkeit) */
export function shadowHex(c: string) {
  const h = colorHex(c);
  const q = (i: number) => Math.floor(parseInt(h.slice(i, i + 2), 16) / 4).toString(16).padStart(2, "0");
  return `#${q(1)}${q(3)}${q(5)}`;
}

export interface PrefixDef {
  id: string;
  text: string;
  /** Farbe des Präfix-Texts: Minecraft-Name (gold, aqua …) oder #rrggbb */
  color: string;
  /** Farbe der eckigen Klammern; fehlt = BRACKET_DEFAULT (auf dem Server grau) */
  bracket?: string;
  bold?: boolean;
  /** Schreibweisen, die von Hand diesem Präfix gehören */
  aliases: string[];
}

/** Ab Tag `from` (JJJJ-MM-TT) trägt der Spieler `prefix` (Standard-ID, null = kein Präfix) */
export interface PrefixSpan {
  from: string;
  prefix: string | null;
}

export interface PrefixLabels {
  at: string | null;
  prefixes: PrefixDef[];
  /** Schreibweisen ohne Bedeutung (Zeichensalat) */
  ignore: string[];
  players: Record<string, PrefixSpan[]>;
}

export interface PrefixData {
  made: string;
  days: string[];
  /** alle gelesenen Schreibweisen; "" = ohne Präfix */
  tags: string[];
  tagTotals: number[];
  /** d[Tagesindex] = [[Schreibweisen-Index, Lesungen, VOD-Index?, Sekunde?], …] absteigend nach Lesungen */
  players: { id: string; name: string; total: number; d: Record<string, DayEntry[]> }[];
  /** Twitch-VOD-IDs der Beispielstellen (nur VODs, die Twitch noch liefert) */
  vods?: string[];
}

/** Schreibweise an einem Tag: [Index in tags, Lesungen] und, falls es ein VOD gibt, [VOD-Index, Sekunde] */
export type DayEntry = [number, number] | [number, number, number, number];

/** Link ins VOD zur Beispielstelle eines Eintrags (null = kein VOD mehr) */
export function entryVod(data: PrefixData, e: DayEntry | undefined): string | null {
  if (!e || e.length !== 4) return null;
  const [, , vi, s] = e as [number, number, number, number];
  const id = data.vods?.[vi];
  if (!id) return null;
  return momentHref(id, s);
}

export const EMPTY_LABELS: PrefixLabels = { at: null, prefixes: [], ignore: [], players: {} };

// --- Abstand mit OCR-Verwechslungen -------------------------------------------------------------------------------

/** Zeichen, die die Texterkennung in der Minecraft-Schrift oft vertauscht */
const GROUPS = ["OGDQC0356896B", "PFR", "IL1TJ!|", "MNHW", "EF", "VYWU", "SZ52", "AR4", "KX"];
// eslint-disable-next-line no-restricted-syntax -- feste Tabelle
const GROUP_OF = new Map<string, number[]>();
GROUPS.forEach((g, i) => [...g].forEach((ch) => GROUP_OF.set(ch, [...(GROUP_OF.get(ch) ?? []), i])));
const similar = (a: string, b: string) => {
  const ga = GROUP_OF.get(a);
  const gb = GROUP_OF.get(b);
  return !!ga && !!gb && ga.some((x) => gb.includes(x));
};
const subCost = (a: string, b: string) => (a === b ? 0 : a === "~" || b === "~" ? 0.3 : similar(a, b) ? 0.35 : 1);
const gapCost = (c: string) => (c === "~" ? 0.4 : 1);

/** gewichteter Levenshtein-Abstand (Großschreibung egal) */
export function tagDistance(raw: string, text: string) {
  const a = raw.toUpperCase();
  const b = text.toUpperCase();
  let prev = [0];
  for (let j = 1; j <= b.length; j++) prev[j] = prev[j - 1] + gapCost(b[j - 1]);
  for (let i = 1; i <= a.length; i++) {
    const cur = [prev[0] + gapCost(a[i - 1])];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + gapCost(a[i - 1]), cur[j - 1] + gapCost(b[j - 1]), prev[j - 1] + subCost(a[i - 1], b[j - 1]));
    prev = cur;
  }
  return prev[b.length];
}
/** bis zu welchem Abstand eine Lesung automatisch zu einem Präfix dieser Länge zählt */
export const maxDistance = (len: number) => Math.max(1, len * 0.34);

// --- Zuordnung Lesung → Standard ----------------------------------------------------------------------------------

/** Ergebnis für eine Schreibweise: Standard-ID, "" = kein Präfix, "~" = Rauschen, null = unbekannt */
export type TagTarget = string | null;
export interface TagResolution {
  target: TagTarget;
  how: "leer" | "genau" | "hand" | "rauschen" | "auto" | "offen";
  dist?: number;
}

export function makeResolver(labels: PrefixLabels) {
  const exact = new Map<string, string>();
  for (const p of labels.prefixes) exact.set(p.text.toUpperCase(), p.id);
  const hand = new Map<string, string>();
  for (const p of labels.prefixes) for (const a of p.aliases) hand.set(a, p.id);
  const ignore = new Set(labels.ignore);
  const cache = new Map<string, TagResolution>();
  return (raw: string): TagResolution => {
    const hit = cache.get(raw);
    if (hit) return hit;
    let r: TagResolution;
    if (raw === "") r = { target: "", how: "leer" };
    else if (hand.has(raw)) r = { target: hand.get(raw)!, how: "hand" };
    else if (ignore.has(raw)) r = { target: "~", how: "rauschen" };
    else if (exact.has(raw.toUpperCase())) r = { target: exact.get(raw.toUpperCase())!, how: "genau" };
    else {
      let best: { id: string; d: number } | null = null;
      for (const p of labels.prefixes) {
        const d = tagDistance(raw, p.text);
        if (d <= maxDistance(p.text.length) && (!best || d < best.d)) best = { id: p.id, d };
      }
      r = best ? { target: best.id, how: "auto", dist: Math.round(best.d * 100) / 100 } : { target: null, how: "offen" };
    }
    cache.set(raw, r);
    return r;
  };
}

// --- Verlauf je Spieler -------------------------------------------------------------------------------------------

export interface DayCell {
  /** Wert aus den Lesungen: Standard-ID, "" = ohne Präfix, null = nichts Verwertbares */
  auto: string | null;
  /** Anteil der verwertbaren Lesungen, die für `auto` sprechen */
  share: number;
  /** verwertbare / alle Lesungen */
  used: number;
  reads: number;
  /** von Hand festgelegt (undefined = kein Zeitraum gilt) */
  manual?: string | null;
}

/** Tageswerte eines Spielers; Index = Tagesindex (fehlende Tage = keine Lesungen) */
export function playerDays(p: PrefixData["players"][number], data: PrefixData, resolve: (raw: string) => TagResolution, spans: PrefixSpan[] | undefined) {
  const cells: (DayCell | null)[] = data.days.map(() => null);
  for (const [k, list] of Object.entries(p.d)) {
    const votes = new Map<string, number>();
    let reads = 0;
    let used = 0;
    for (const [ti, n] of list) {
      reads += n;
      const t = resolve(data.tags[ti] ?? "").target;
      if (t === null || t === "~") continue;
      used += n;
      votes.set(t, (votes.get(t) ?? 0) + n);
    }
    let auto: string | null = null;
    let top = 0;
    for (const [t, n] of votes) if (n > top) [auto, top] = [t, n];
    cells[Number(k)] = { auto, share: used ? top / used : 0, used, reads };
  }
  if (spans?.length) {
    const sorted = [...spans].sort((a, b) => a.from.localeCompare(b.from));
    data.days.forEach((day, i) => {
      let m: PrefixSpan | undefined;
      for (const s of sorted) if (s.from <= day) m = s;
      if (!m) return;
      cells[i] = { ...(cells[i] ?? { auto: null, share: 0, used: 0, reads: 0 }), manual: m.prefix };
    });
  }
  return cells;
}

/** Endwert eines Tages: von Hand vor automatisch */
export const cellValue = (c: DayCell | null) => (c ? (c.manual !== undefined ? c.manual : c.auto) : null);

/**
 * Automatischen Verlauf in Zeiträume fassen. Ein Wechsel zählt erst, wenn der neue Wert an mindestens `minDays`
 * Spieltagen in Folge gewinnt (einzelne verlesene Tage ändern nichts).
 */
export function spansFromAuto(cells: (DayCell | null)[], days: string[], minDays = 2): PrefixSpan[] {
  const seq = cells.flatMap((c, i) => (c && c.auto !== null && c.share >= 0.5 ? [{ i, v: c.auto }] : []));
  const out: PrefixSpan[] = [];
  let cur: string | null | undefined;
  for (let k = 0; k < seq.length; k++) {
    const v = seq[k].v;
    if (v === cur) continue;
    const run = seq.slice(k, k + minDays);
    const stable = run.length === minDays ? run.every((x) => x.v === v) : k === 0 || run.every((x) => x.v === v);
    if (cur === undefined || stable) {
      out.push({ from: days[seq[k].i], prefix: v === "" ? null : v });
      cur = v;
    }
  }
  if (out.length) out[0] = { ...out[0], from: days[0] };
  return out;
}

// --- Vorschläge für Standards -------------------------------------------------------------------------------------

/** Häufige, gut lesbare Schreibweisen, die keiner häufigeren ähneln (Startpunkt, solange nichts festgelegt ist) */
export function suggestPrefixes(data: PrefixData, labels: PrefixLabels, minReads = 100): { text: string; reads: number }[] {
  const taken = labels.prefixes.map((p) => p.text.toUpperCase());
  const resolve = makeResolver(labels);
  const out: { text: string; reads: number }[] = [];
  data.tags.forEach((t, i) => {
    const n = data.tagTotals[i] ?? 0;
    if (n < minReads || !/^[A-Z0-9+]{2,10}$/.test(t)) return;
    if (resolve(t).target !== null) return;
    const near = [...taken, ...out.map((o) => o.text)].some((x) => tagDistance(t, x) <= maxDistance(x.length));
    if (!near) out.push({ text: t, reads: n });
  });
  return out;
}

export const newPrefixId = (text: string, taken: string[]) => {
  const base = text.toLowerCase().replace(/[^a-z0-9]+/g, "") || "p";
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}${i}`;
  return id;
};
