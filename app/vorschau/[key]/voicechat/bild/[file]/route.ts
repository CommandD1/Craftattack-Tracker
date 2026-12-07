import { previewParamOk } from "@/lib/preview/previewKey";
import { readOverlayImage } from "@/lib/voice/voiceSummary";

/** Overlay-Karte eines Streamers (Mittelbild + feste Bereiche) für die Voicechat-Vorschau */
export async function GET(_req: Request, ctx: RouteContext<"/vorschau/[key]/voicechat/bild/[file]">) {
  const { key, file } = await ctx.params;
  const ok = previewParamOk(key);
  const png = ok ? await readOverlayImage(file) : null;
  if (!png) return new Response("Nicht gefunden.", { status: 404 });
  return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "private, max-age=600" } });
}
