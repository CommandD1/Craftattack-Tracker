import { readVoicePublicDay } from "@/lib/voiceSummary";

/** Tagesdatei des öffentlichen Voicechat-Zeitstrahls (<tag>.json) */
export async function GET(_req: Request, ctx: RouteContext<"/voicechat/zeitstrahl/tag/[file]">) {
  const { file } = await ctx.params;
  const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(file);
  const text = m ? await readVoicePublicDay(m[1]) : null;
  if (!text) return new Response("Nicht gefunden.", { status: 404 });
  return new Response(text, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=600" } });
}
