import { REVIEW_DIR } from "../core/reviewDir";
import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";


export type VoiceSummary = {
  made: string;
  scan: { done: number; total: number; reached: string | null; from: string | null };
  totals: { frames: number; framesGroup: number; heads: number; known: number; inferred: number; open: number; groupHours: number; groups: number };
  largest: { ids: string[]; at: string } | null;
  /** [a, b, Stunden] */
  pairs: [string, string, number][];
  groups: { ids: string[]; hours: number; first: string; last: string; open: number }[];
  players: {
    id: string;
    hours: number;
    talk: number | null;
    deaf: number | null;
    partners: [string, number][];
    streamed: number;
    groupShare: number | null;
    muted: number | null;
    deafened: number | null;
  }[];
  days: { day: string; groupHours: number; avgSize: number; players: number }[];
  hours: number[];
  quality: { id: string; frames: number; withGroup: number; heads: number; known: number; inferred: number; open: number }[];
};

export async function loadVoiceSummary(): Promise<VoiceSummary | null> {
  try {
    return JSON.parse(await readFile(join(REVIEW_DIR, "voice-summary.json"), "utf8")) as VoiceSummary;
  } catch {
    return null;
  }
}

/** Alle Spielerpaare: Sekunden gemeinsam in einer Voicechat-Gruppe (export-voice.mjs → voice-pairs.json, ab 1 Minute) */
export type VoicePairs = { made: string; pairs: [string, string, number][] };

export async function loadVoicePairs(): Promise<VoicePairs | null> {
  try {
    return JSON.parse(await readFile(join(REVIEW_DIR, "voice-pairs.json"), "utf8")) as VoicePairs;
  } catch {
    return null;
  }
}

/** Overlay-Karte je Streamer (scripts/chat/overlay-map.mjs → overlays.json + overlays/<streamer>.png) */
export type OverlayInfo = {
  frames: number;
  hudScale: number;
  /** Anteil fester (unveränderlicher) Pixel in den gelesenen HUD-Stellen, % */
  shares: { liste?: number | null; symbol: number | null; chat: number | null; hotbar: number | null };
  /** feste Flächen (480×270-Koordinaten) und welche HUD-Stellen sie berühren */
  overlays: { x: number; y: number; w: number; h: number; fill: number; covers: string[] }[];
  layout: boolean;
};

export async function loadOverlays(): Promise<Record<string, OverlayInfo> | null> {
  try {
    return JSON.parse(await readFile(join(REVIEW_DIR, "overlays.json"), "utf8")) as Record<string, OverlayInfo>;
  } catch {
    return null;
  }
}

/** Overlay-Bild <streamer>.png (oder null) */
export async function readOverlayImage(file: string): Promise<Buffer | null> {
  if (!/^[a-z0-9_]+\.png$/.test(file)) return null;
  try {
    return await readFile(join(REVIEW_DIR, "overlays", file));
  } catch {
    return null;
  }
}

/**
 * Voicechat-Ansicht des Zeitstrahls (/zeitstrahl?ansicht=voicechat, lib/voice/voiceGantt.ts): je Spieltag (06:00–06:00) die Gruppen je Spieler, ohne
 * strittige Minuten (scripts/chat/export-voice-public.mjs → voice-public/). Zeiten in Minuten ab 06:00.
 */
export type VoicePublicSeg = [number, number, number, string | null, number];
export type VoicePublicDay = { day: string; start: number; made: string; rows: Record<string, VoicePublicSeg[]>; colors: number[] };

const PUB = join(REVIEW_DIR, "voice-public");
export const isVoiceDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

export async function readVoicePublicDay(day: string): Promise<string | null> {
  if (!isVoiceDay(day)) return null;
  try {
    return await readFile(join(PUB, `${day}.json`), "utf8");
  } catch {
    return null;
  }
}

/** Tage der Voicechat-Zeitstrahl-Dateien (voice-public/index.json) */
export type VoicePublicIndex = { made: string; days: { day: string; players: number; groups: number; minutes: number }[] };

export async function loadVoicePublicIndex(): Promise<VoicePublicIndex | null> {
  try {
    return JSON.parse(await readFile(join(PUB, "index.json"), "utf8")) as VoicePublicIndex;
  } catch {
    return null;
  }
}
