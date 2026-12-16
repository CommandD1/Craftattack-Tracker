/** Tagesnetz für Zeitreisen (ohne `server-only`: der Browser summiert die Zeitfenster) */
import { emptyLink, type LinkCounts } from "./connectionWeights";

/**
 * Netz je Tag (Berlin) für Zeitreisen im Browser: kompakt als Zahlen-Tupel, der Browser summiert beliebige
 * Zeitfenster daraus. Zeile: [Tag, a, b, raidsAB, raidsBA, chats, chatSeconds, titleAB, titleBA, msgsAB, msgsBA, voiceSeconds, costreamSeconds]
 * mit Indizes in `days` und `ids` (a < b alphabetisch). `now`: Paare, die gerade im geteilten Chat sind.
 */
export interface DailyNetwork {
  days: string[];
  ids: string[];
  rows: number[][];
  now: [number, number][];
  /** Twitch-Regal (aktueller Stand, kein Tageswert): [a, b, a empfiehlt b, b empfiehlt a], gilt für jedes Zeitfenster */
  shelf?: [number, number, number, number, number?][];
}

/** Zeitfenster [from, to] (Tag-Indizes, einschließlich) aus dem Tagesnetz zu Verbindungen zusammenfassen */
export function sumDays(daily: DailyNetwork, from: number, to: number): LinkCounts[] {
  const pairs = new Map<string, LinkCounts>();
  for (const r of daily.rows) {
    if (r[0] < from || r[0] > to) continue;
    const a = daily.ids[r[1]];
    const b = daily.ids[r[2]];
    const k = `${a}|${b}`;
    const e = pairs.get(k) ?? pairs.set(k, emptyLink(a, b)).get(k)!;
    e.raidsAB += r[3];
    e.raidsBA += r[4];
    e.chats += r[5];
    e.chatSeconds += r[6];
    e.titleAB += r[7];
    e.titleBA += r[8];
    e.msgsAB += r[9];
    e.msgsBA += r[10];
    e.voiceSeconds = (e.voiceSeconds ?? 0) + (r[11] ?? 0);
    e.costreamSeconds = (e.costreamSeconds ?? 0) + (r[12] ?? 0);
  }
  for (const [x, y, ab, ba, since] of daily.shelf ?? []) {
    // ein Regal ist ein Zustand, keine Ereignisse: zählt, wenn der Zeitraum bis zum ersten bekannten Tag reicht
    if (to < (since ?? 0)) continue;
    const a = daily.ids[x];
    const b = daily.ids[y];
    const k = `${a}|${b}`;
    const e = pairs.get(k) ?? pairs.set(k, emptyLink(a, b)).get(k)!;
    e.shelfAB = ab;
    e.shelfBA = ba;
  }
  if (to === daily.days.length - 1)
    for (const [x, y] of daily.now) {
      const e = pairs.get(`${daily.ids[x]}|${daily.ids[y]}`);
      if (e) e.now = true;
    }
  return [...pairs.values()];
}

/** Tagesnetz für die Übertragung an den Browser: Zeilen als ein Text statt verschachtelter Arrays (ein Bruchteil der Größe, schnell zu lesen) */
export interface PackedDailyNetwork {
  days: string[];
  ids: string[];
  /** Zeilen durch „;“, Werte durch „,“ getrennt, Nullen am Ende weggelassen */
  rows: string;
  now: [number, number][];
  shelf?: [number, number, number, number, number?][];
}

export function packDaily(d: DailyNetwork): PackedDailyNetwork {
  const rows = d.rows
    .map((r) => {
      let n = r.length;
      while (n > 3 && !r[n - 1]) n--;
      return r.slice(0, n).join(",");
    })
    .join(";");
  return { days: d.days, ids: d.ids, rows, now: d.now, shelf: d.shelf };
}

export function unpackDaily(p: PackedDailyNetwork): DailyNetwork {
  const rows = p.rows
    ? p.rows.split(";").map((line) => {
        const r = new Array<number>(13).fill(0);
        const v = line.split(",");
        for (let i = 0; i < v.length; i++) r[i] = Number(v[i]);
        return r;
      })
    : [];
  return { days: p.days, ids: p.ids, rows, now: p.now, shelf: p.shelf };
}
