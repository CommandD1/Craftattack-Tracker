import "server-only";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { getDb } from "./db";
import type { ShortClipPair, ShortClips } from "./shortClips";

/**
 * Handprüfung der Fan-Uploads ohne sicheres Clip-Paar (/vorschau/<key>/short-clips): „nicht zuordenbar“, „mehrere
 * Clips“ oder von Hand eingetragene Clips (Twitch-Clip-Links). Entscheidungen in FACE_REVIEW_DIR/short-clips-review.json;
 * eingetragene Clips erscheinen sofort als Paar mit method „hand“ (Clip-Daten aus twitch_clips, sonst nur der Link).
 */
const DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");
const FILE = join(DIR, "short-clips-review.json");

export type ShortReviewStatus = "keiner" | "mehrere" | "clip";
export interface ShortReview {
  status: ShortReviewStatus;
  clips: string[];
  at: string;
}

export async function loadShortReview(): Promise<Record<string, ShortReview>> {
  try {
    return JSON.parse(await readFile(FILE, "utf8")) as Record<string, ShortReview>;
  } catch {
    return {};
  }
}

let chain: Promise<unknown> = Promise.resolve();
export function saveShortReview(id: string, value: { status: ShortReviewStatus; clips: string[] } | null): Promise<void> {
  const run = chain.then(async () => {
    const all = await loadShortReview();
    if (value === null) delete all[id];
    else all[id] = { ...value, at: new Date().toISOString() };
    const tmp = `${FILE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(all, null, 1));
    await rename(tmp, FILE);
  });
  chain = run.catch(() => {});
  return run;
}

/** Clip-Kennung aus einem Link (clips.twitch.tv/<slug>, twitch.tv/<kanal>/clip/<slug>) oder der Kennung selbst */
export function clipSlug(s: string): string | null {
  const t = s.trim();
  const m = /(?:clips\.twitch\.tv\/(?:embed\?clip=)?|twitch\.tv\/\w+\/clip\/)([\w-]+)/i.exec(t) ?? /^([\w-]{8,120})$/.exec(t);
  return m ? m[1] : null;
}

/** Paare aus der Handprüfung (für Uploads aus data.open, deren Daten dort stehen) */
export async function handPairs(data: ShortClips, review: Record<string, ShortReview>): Promise<ShortClipPair[]> {
  const items = (data.open ?? []).filter((o) => (review[o.s.id]?.clips.length ?? 0) > 0);
  const slugs = items.flatMap((o) => review[o.s.id].clips);
  if (!slugs.length) return [];
  const db = await getDb();
  const { rows } = await db.query<{ id: string; player: string; title: string; view_count: number; created_at: Date; creator_name: string | null; url: string; thumb: boolean }>(
    `SELECT id, player, title, view_count, created_at, creator_name, url, thumbnail IS NOT NULL AS thumb FROM twitch_clips WHERE id = ANY($1)`,
    [slugs],
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return items.flatMap((o) =>
    review[o.s.id].clips.map((slug): ShortClipPair => {
      const c = byId.get(slug);
      return {
        short: o.s.id,
        clip: slug,
        method: "hand",
        score: null,
        second: null,
        s: { id: o.s.id, title: o.s.title, channel: o.s.channel, ch: o.s.ch, at: o.s.at, format: o.s.format, views: o.s.views },
        c: c
          ? { id: c.id, player: c.player, title: c.title, views: c.view_count, at: c.created_at.toISOString(), creator: c.creator_name, url: c.url, thumb: c.thumb }
          : { id: slug, player: "", title: "(Clip nicht in der Datenbank)", views: 0, at: o.s.at, creator: null, url: `https://clips.twitch.tv/${slug}`, thumb: false },
      };
    }),
  );
}
