import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "../core/reviewDir";
import { processShared } from "@/lib/core/processShared";

/** Stelle im Upload (s), Stelle im Twitch-VOD (s), Punkte */
export type AudioHit = [number, number, number];
export type AudioUploads = Record<string, { vods: { vod: string; hits: AudioHit[] }[] }>;

export const AUDIO_FILE = join(REVIEW_DIR, "youtube-vods.json");
const FILE = AUDIO_FILE;
const M = processShared("youtube/youtubeAudio", () => ({
  cached: null as { mtime: number; uploads: AudioUploads } | null,
}));

/** Uploads, deren Ton zu Twitch-VODs passt (~/craftattack-stats, scripts/youtube/vod-fp.mjs --result); leer ohne Datei */
export async function getAudioUploads(): Promise<AudioUploads> {
  try {
    const { mtimeMs } = await stat(FILE);
    if (M.cached?.mtime !== mtimeMs) M.cached = { mtime: mtimeMs, uploads: (JSON.parse(await readFile(FILE, "utf8")) as { uploads: AudioUploads }).uploads };
    return M.cached.uploads;
  } catch {
    return {};
  }
}
