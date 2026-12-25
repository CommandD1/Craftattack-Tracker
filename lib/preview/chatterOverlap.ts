import { REVIEW_DIR } from "../core/reviewDir";
import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { processShared } from "@/lib/core/processShared";

/**
 * Gemeinsame Chatter und Abonnenten zwischen den Spieler-Kanälen (/vorschau/<key>/chatter), NUR Summen. Erzeugt im
 * Videoprojekt aus dem Zuschauerchat-Archiv (VOD-Chats): `scripts/chat/export-chatter-overlap.mjs` →
 * FACE_REVIEW_DIR/chatter-overlap.json. Abonnent = im Zeitraum mindestens eine Nachricht mit Sub-Abzeichen im Kanal.
 * Geteilter Chat: Twitch legt die Nachrichten einer gemeinsamen Sitzung in jedes beteiligte VOD; der Export zählt sie
 * einmal und ordnet sie einem Kanal zu (oder lässt sie offen), siehe `shared`.
 */
const FILE = join(REVIEW_DIR, "chatter-overlap.json");

export interface OverlapChannel {
  id: string;
  chatters: number;
  msgs: number;
  subs: number;
  sub_msgs: number;
  staff: number;
  gifters: number;
  /** schreibt in keinem anderen Spieler-Kanal */
  exclusive: number;
  one_msg: number;
  avg_channels: number;
  /** kein Abo hier, aber in einem anderen Spieler-Kanal */
  sub_elsewhere: number;
  /** Abo hier und in mindestens einem weiteren Kanal */
  sub_multi: number;
  median_msgs: number;
}

export interface OverlapPair {
  a: string;
  b: string;
  shared: number;
  shared_subs: number;
  a_sub_only: number;
  b_sub_only: number;
}

export interface ChatterOverlap {
  made: string;
  range: { from: string; to: string; vods: number };
  total: { chatters: number; subs: number; msgs: number };
  channels: OverlapChannel[];
  pairs: OverlapPair[];
  dist: { b: string; chatters: number; msgs: number }[];
  subDist: { b: string; n: number }[];
  activity: { sub: boolean; b: string; chatters: number; msgs: number }[];
  /** Verlauf je Woche (Mo–So); die letzte Woche läuft noch */
  time?: {
    weeks: string[];
    partialLast: boolean;
    channels: { id: string; chatters: number[]; msgs: number[]; neu: number[]; ret: number[]; neuGlobal: number[] }[];
    totals: { active: number; avgCh: number; multi: number; msgs: number; neu: number }[];
    /** [erste Woche][k Wochen später] = noch aktive Chatter (irgendwo) */
    cohorts: number[][];
    /** Neue im Kanal, die 1–4 Wochen später dort wieder schreiben */
    retention: { id: string; cohort: number[]; back: number[] }[];
    pairs: { a: string; b: string; shared: number[]; minc: number[] }[];
    /** erster Kanal im Archiv → Kanäle, in denen der Chatter erst später schreibt */
    flows: { a: string; b: string; n: number }[];
    flowBase: Record<string, number>;
  };
  shared?: {
    /** Nachrichten aus geteiltem Chat (einmal gezählt) und ihre Kopien in den VODs */
    groups: number;
    copies: number;
    /** Zuordnung je entscheidender Stufe: abo (höchste Abo-Stufe), gifter, mod, vip, tag (dort am selben Tag), solo (dort sonst), offen */
    rules: Partial<Record<"abo" | "gifter" | "mod" | "vip" | "tag" | "solo" | "offen", number>>;
    /** Abgleich mit der Live-Herkunft der Spieler→Spieler-Nachrichten: geprüft, richtig, offen */
    check?: { n: number; ok: number; open: number; in_group?: number };
    combos: { channels: string[]; msgs: number; chatters: number; open: number; from: string; to: string; split: Record<string, number> }[];
  };
}

const M = processShared("preview/chatterOverlap", () => ({ cache: null as { mtime: number; data: ChatterOverlap } | null }));

export async function loadChatterOverlap(): Promise<ChatterOverlap | null> {
  const s = await stat(FILE).catch(() => null);
  if (!s) return null;
  if (M.cache?.mtime === s.mtimeMs) return M.cache.data;
  try {
    const data = JSON.parse(await readFile(FILE, "utf8")) as ChatterOverlap;
    M.cache = { mtime: s.mtimeMs, data };
    return data;
  } catch {
    return M.cache?.data ?? null;
  }
}
