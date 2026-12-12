import { readWorldTile } from "@/lib/world/worldTiles";

/** Kachel der rekonstruierten Oberwelt (PNG) */
export async function GET(_req: Request, ctx: RouteContext<"/weltkarte/kachel/[name]">) {
  const png = await readWorldTile((await ctx.params).name);
  if (!png) return new Response("Nicht gefunden.", { status: 404 });
  return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
}
