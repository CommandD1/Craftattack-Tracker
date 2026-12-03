import { previewKeyOk } from "@/lib/previewKey";
import { clipSlug, saveShortReview, type ShortReviewStatus } from "@/lib/shortClipReview";

/**
 * Entscheidung der Handprüfung „Clip → Short“ speichern (nur POST):
 *   { id, status: "keiner" | "mehrere" | "clip" | null, clips?: string[] } → { ok, clips }   null = zurücknehmen
 * clips = Twitch-Clip-Links oder -Kennungen (höchstens 20), gespeichert werden nur die Kennungen.
 */
const STATUS = new Set<ShortReviewStatus>(["keiner", "mehrere", "clip"]);

export async function POST(req: Request, ctx: RouteContext<"/vorschau/[key]/short-clips/daten">) {
  const { key } = await ctx.params;
  let ok = false;
  try {
    ok = previewKeyOk(decodeURIComponent(key));
  } catch {
    ok = false;
  }
  if (!ok) return new Response("Nicht gefunden.", { status: 404 });
  const headers = { "cache-control": "private, no-store" };
  let body: { id?: unknown; status?: unknown; clips?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  }
  const id = typeof body.id === "string" && /^[\w-]{11}$/.test(body.id) ? body.id : null;
  const status = body.status === null ? null : STATUS.has(body.status as ShortReviewStatus) ? (body.status as ShortReviewStatus) : undefined;
  const raw = Array.isArray(body.clips) ? body.clips.filter((c): c is string => typeof c === "string").slice(0, 20) : [];
  const clips = [...new Set(raw.map(clipSlug).filter((c): c is string => !!c))];
  if (!id || status === undefined) return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  if (status === "clip" && !clips.length) return Response.json({ error: "Kein gültiger Clip-Link" }, { status: 400, headers });
  await saveShortReview(id, status === null ? null : { status, clips });
  return Response.json({ ok: true, clips }, { headers });
}
