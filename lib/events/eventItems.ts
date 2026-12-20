import type { TrackerEvent } from "../core/types";

/**
 * Items hinter einem Zähler-Ereignis (aus den Top-10-Listen, lib/tracker/eventItems.ts): gepackt in `meta.items` als
 * „key|Name|Anzahl|m;…“ (m = Mindestwert: das Item kam erst in diesem Abruf in die Top 10), größtes zuerst.
 * Decken die Items mindestens REPLACE_COVER des Zuwachses ab, ersetzen sie im Feed das allgemeine Ereignis
 * („1.800 Stein und 150 Erde abgebaut“ statt „2.000 Blöcke“); sonst stehen sie klein daneben.
 */

export const ITEM_EVENT_TYPES = ["blocksBroken", "mobsKilled", "blocksPlaced", "animalsKilled"] as const;
export const REPLACE_COVER = 0.8;
/** Gezeigt werden Items ab diesem Anteil am Zuwachs, höchstens SHOW_MAX */
const SHOW_SHARE = 0.1;
const SHOW_MAX = 3;

export interface EventItem {
  key: string;
  name: string;
  n: number;
  /** nur Untergrenze bekannt */
  min: boolean;
}

export const packItems = (items: EventItem[]) => items.map((x) => `${x.key}|${x.name.replaceAll(/[|;]/g, " ")}|${x.n}${x.min ? "|m" : ""}`).join(";");

export function unpackItems(s: unknown): EventItem[] {
  if (typeof s !== "string" || !s) return [];
  return s.split(";").flatMap((part) => {
    const [key, name, n, m] = part.split("|");
    const v = Number(n);
    return key && Number.isFinite(v) ? [{ key, name: name || key, n: v, min: m === "m" }] : [];
  });
}

/** Was ein Ereignis an Items zeigt: die größten (ab 10 % Anteil, höchstens 3) und ob sie das Ereignis ersetzen */
export function eventItems(e: Pick<TrackerEvent, "type" | "delta" | "meta">): { items: EventItem[]; replace: boolean; rest: number } | null {
  if (!(ITEM_EVENT_TYPES as readonly string[]).includes(e.type)) return null;
  const all = unpackItems(e.meta?.items);
  const d = Number(e.delta ?? 0);
  // Summe über dem Zuwachs: alter Datensatz aus der ersten Fassung (Stand davor zu alt) – nicht zeigen
  if (!all.length || d <= 0 || all.reduce((s, x) => s + x.n, 0) > d * 1.05 + 1) return null;
  const items = all.filter((x) => x.n / d >= SHOW_SHARE).slice(0, SHOW_MAX);
  if (!items.length) return null;
  const cover = Number(e.meta?.itemsCover ?? 0);
  const shown = items.reduce((s, x) => s + x.n, 0);
  return { items, replace: cover >= REPLACE_COVER, rest: Math.max(0, d - shown) };
}

const VERB: Record<string, string> = { blocksBroken: "abgebaut", mobsKilled: "erledigt", blocksPlaced: "platziert", animalsKilled: "erlegt" };

/** Satz für ein ersetztes Ereignis, z. B. „hat 1.800 Stein und 150 Erde abgebaut“; null = nicht ersetzt */
export function itemSentence(e: Pick<TrackerEvent, "type" | "delta" | "meta">, num: (n: number) => string): string | null {
  const x = eventItems(e);
  if (!x?.replace) return null;
  const parts = x.items.map((i) => `${i.min ? "mind. " : ""}${num(i.n)} ${i.name}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} und ${parts.at(-1)}` : parts[0];
  return `hat ${list}${x.rest > 0 && parts.length ? ` (von ${num(Number(e.delta))})` : ""} ${VERB[e.type]}`;
}
