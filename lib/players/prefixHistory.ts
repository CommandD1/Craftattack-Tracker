import "server-only";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "../core/reviewDir";
import { processShared } from "../core/processShared";
import { loadPrefixData, loadPrefixLabels } from "../preview/prefixes";
import { BRACKET_DEFAULT, colorHex, makeResolver, playerDays, spansFromAuto, type PrefixDef } from "../preview/prefixModel";

/**
 * Präfixe im Ingame-Chat ([GHG], [TITAN] …) als öffentliche Daten: welcher Spieler wann welches trug.
 * Quelle: Lesungen aus dem VOD-Scan (chat-prefixes.json) und die Standards/Zeiträume von Hand der Vorschau-Seite
 * /vorschau/<key>/praefixe (chat-prefix-labels.json). Logik wie dort (lib/preview/prefixModel.ts): Zeiträume von Hand
 * vor dem automatischen Verlauf; ein Wechsel zählt erst nach zwei Spieltagen in Folge.
 *
 * Bekannt sind nur Tage, an denen der Spieler in einem gescannten Stream geschrieben hat; dazwischen gilt das letzte
 * gelesene Präfix weiter (Zeitraum `from`–`to`, `to` = letzter Tag vor dem nächsten Wechsel bzw. letzter gelesener Tag).
 */

export interface PrefixStyle {
  id: string;
  text: string;
  /** #rrggbb */
  color: string;
  bracket: string;
  bold: boolean;
}

export interface PrefixPeriod {
  /** Standard-ID; null = ohne Präfix */
  prefix: string | null;
  /** JJJJ-MM-TT (Berlin) */
  from: string;
  to: string;
  /** Tage mit Lesungen in diesem Zeitraum */
  seen: number;
  /** erste Lesung am Tag `from` im VOD: [Twitch-VOD-ID, Sekunde] (falls bekannt) */
  vod?: [string, number];
}

export interface PrefixHistory {
  styles: Record<string, PrefixStyle>;
  /** je Spieler die Zeiträume, ältester zuerst */
  players: Record<string, PrefixPeriod[]>;
  /** letzter Tag mit Daten */
  until: string | null;
}

/** Präfixe, die einen Zustand oder die Staffel nennen, keinen Clan */
const NO_CLAN = new Set(["LIVE", "REC", "AFK", "30+", "CA14"]);
export const isClan = (text: string) => !NO_CLAN.has(text);

const DATA = join(REVIEW_DIR, "chat-prefixes.json");
const LABELS = join(REVIEW_DIR, "chat-prefix-labels.json");
const M = processShared("players/prefixHistory", () => ({ key: "", value: null as PrefixHistory | null }));

const styleOf = (p: PrefixDef): PrefixStyle => ({ id: p.id, text: p.text, color: colorHex(p.color), bracket: colorHex(p.bracket ?? BRACKET_DEFAULT), bold: !!p.bold });

export async function getPrefixHistory(): Promise<PrefixHistory | null> {
  const key = (await Promise.all([DATA, LABELS].map((f) => stat(f).then((s) => s.mtimeMs, () => 0)))).join("|");
  if (M.key === key && M.value) return M.value;
  const [data, labels] = await Promise.all([loadPrefixData(), loadPrefixLabels()]);
  if (!data || !labels.prefixes.length) return null;
  const resolve = makeResolver(labels);
  const known = new Set(labels.prefixes.map((p) => p.id));
  const players: Record<string, PrefixPeriod[]> = {};
  for (const p of data.players) {
    const manual = labels.players[p.id];
    const cells = playerDays(p, data, resolve, manual);
    const seenDays = cells.flatMap((c, i) => (c && c.auto !== null ? [i] : []));
    if (!seenDays.length && !manual?.length) continue;
    const spans = manual?.length ? [...manual].sort((a, b) => a.from.localeCompare(b.from)) : spansFromAuto(cells, data.days);
    if (!spans.length) continue;
    const firstSeen = data.days[seenDays[0] ?? 0];
    const lastSeen = data.days[seenDays.at(-1) ?? data.days.length - 1];
    const out: PrefixPeriod[] = [];
    spans.forEach((s, k) => {
      const from = k === 0 && !manual?.length ? firstSeen : s.from;
      const nextFrom = spans[k + 1]?.from;
      const lastIdx = nextFrom ? data.days.findIndex((d) => d >= nextFrom) - 1 : data.days.indexOf(lastSeen);
      const to = data.days[Math.max(data.days.indexOf(from), lastIdx)] ?? from;
      const prefix = s.prefix && known.has(s.prefix) ? s.prefix : null;
      const seen = seenDays.filter((i) => data.days[i] >= from && data.days[i] <= to).length;
      // gleiche Zeiträume hintereinander zusammenfassen
      const prev = out.at(-1);
      if (prev && prev.prefix === prefix) {
        prev.to = to;
        prev.seen += seen;
      } else {
        // Stelle im VOD, an der das Präfix an seinem ersten Tag gelesen wurde (frühste Sekunde)
        const di = data.days.indexOf(from);
        const hit = (p.d[di] ?? [])
          .filter((e): e is [number, number, number, number] => e.length === 4 && (resolve(data.tags[e[0]]).target || null) === prefix && !!data.vods?.[e[2]])
          .sort((x, y) => x[3] - y[3])[0];
        out.push({ prefix, from, to, seen, ...(hit ? { vod: [data.vods![hit[2]], hit[3]] as [string, number] } : {}) });
      }
    });
    if (out.some((x) => x.prefix)) players[p.id] = out;
  }
  const value: PrefixHistory = { styles: Object.fromEntries(labels.prefixes.map((p) => [p.id, styleOf(p)])), players, until: data.days.at(-1) ?? null };
  M.key = key;
  M.value = value;
  return value;
}

/** Präfix eines Spielers an einem Tag (JJJJ-MM-TT); null = keins bekannt */
export function prefixOn(h: PrefixHistory, player: string, day: string): string | null {
  for (const s of h.players[player] ?? []) if (s.from <= day && day <= s.to) return s.prefix;
  return null;
}

/** Aktuelles (zuletzt gelesenes) Präfix */
export const currentPrefix = (h: PrefixHistory, player: string): string | null => h.players[player]?.at(-1)?.prefix ?? null;

/** Mitglieder je Präfix: Spieler mit Tagen (gesehen) und Zeitraum */
export function prefixGroups(h: PrefixHistory) {
  const out = new Map<string, { player: string; from: string; to: string; seen: number; now: boolean }[]>();
  for (const [player, list] of Object.entries(h.players))
    list.forEach((s, i) => {
      if (!s.prefix) return;
      const arr = out.get(s.prefix) ?? out.set(s.prefix, []).get(s.prefix)!;
      arr.push({ player, from: s.from, to: s.to, seen: s.seen, now: i === list.length - 1 });
    });
  return out;
}

/** JJJJ-MM-TT → „20.10.“ */
export const dayDm = (d: string) => `${Number(d.slice(8, 10))}.${Number(d.slice(5, 7))}.`;

/** Länge eines Zeitraums in Kalendertagen (beide Enden mitgezählt) */
export const periodDays = (s: Pick<PrefixPeriod, "from" | "to">) => Math.round((Date.parse(`${s.to}T12:00:00Z`) - Date.parse(`${s.from}T12:00:00Z`)) / 86_400_000) + 1;
