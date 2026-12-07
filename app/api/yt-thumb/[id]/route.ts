import { connection } from "next/server";
import { getDb } from "@/lib/core/db";
import { serveImage, webImage } from "@/lib/tracker/imageCache";

/**
 * Vorschaubild eines YouTube-Uploads (320×180). Der Server holt es bei i.ytimg.com und legt es im Bild-Zwischenspeicher
 * ab (lib/tracker/imageCache.ts); der Browser verbindet sich dadurch nicht selbst mit YouTube. Nur für Uploads, die in
 * youtube_videos oder youtube_fan_videos (Fan-Kanäle, lib/youtube/youtubeFans.ts) stehen, keine beliebigen IDs.
 */
/** Zusätzlich die drei automatischen Standbilder aus dem Video (YouTube erzeugt sie bei ¼, ½, ¾), 640×480 */
const FRAMES = new Set(["sd1", "sd2", "sd3"]);

export async function GET(req: Request, ctx: RouteContext<"/api/yt-thumb/[id]">) {
  await connection();
  const { id } = await ctx.params;
  if (!/^[\w-]{11}$/.test(id)) return new Response(null, { status: 404 });
  const db = await getDb();
  const known = (await db.query<{ id: string }>(`SELECT id FROM youtube_videos WHERE id = $1 UNION ALL SELECT id FROM youtube_fan_videos WHERE id = $1 LIMIT 1`, [id]).catch(() => ({ rows: [] }))).rows.length > 0;
  if (!known) return new Response(null, { status: 404 });
  const f = new URL(req.url).searchParams.get("f");
  if (f && FRAMES.has(f)) return serveImage([webImage(`yt-thumb:${id}:${f}`, `https://i.ytimg.com/vi/${id}/${f}.jpg`)]);
  return serveImage([webImage(`yt-thumb:${id}`, `https://i.ytimg.com/vi/${id}/mqdefault.jpg`)]);
}
