import { readRoofTile } from "@/lib/world/roofTiles";

/** Kachel der Netherdecke (PNG) */
export async function GET(_req: Request, ctx: RouteContext<"/weltkarte/decke/[name]">) {
  const png = await readRoofTile((await ctx.params).name);
  if (!png) return new Response("Nicht gefunden.", { status: 404 });
  return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
}
