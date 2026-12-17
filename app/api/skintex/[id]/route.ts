import { connection } from "next/server";
import { cachedAny, serveImage, webImage } from "@/lib/tracker/imageCache";

/**
 * Rohe Skin-Textur (64×64 PNG, Kopf mit zweiter Ebene) für das 3D-Netz der Vorschau.
 * Mojang-Skin über mc-heads.net anhand der UUID, ersatzweise minotar.net, zuletzt die gespeicherte Textur. Der
 * Browser lädt nur von hier, nie direkt von diesen Diensten.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/skintex/[id]">) {
  await connection();
  await ctx.params;
  const uuid = new URL(req.url).searchParams.get("u") ?? "";
  const target = /^[0-9a-f-]{32,36}$/i.test(uuid) ? uuid.replace(/-/g, "").toLowerCase() : "MHF_Steve";
  return serveImage([
    webImage(`mc-skin:${target}`, `https://mc-heads.net/skin/${target}`),
    // mc-heads.net sperrt diesen Server teils (Cloudflare)
    webImage(`minotar-skin:${target}`, `https://minotar.net/skin/${target}`),
    cachedAny([`mc-skin:${target}`, `minotar-skin:${target}`]),
  ]);
}
