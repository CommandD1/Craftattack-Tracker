import { previewKeyOk } from "@/lib/previewKey";
import { saveFanReview, type FanStatus } from "@/lib/youtubeFanReview";

/**
 * Entscheidung der Seite „Fan-Kanäle prüfen“ speichern (nur POST):
 *   { id, status: "fan" | "nein" | "spieler" | null } → { ok }   null = Entscheidung zurücknehmen
 */
const STATUS = new Set<FanStatus>(["fan", "nein", "spieler"]);

export async function POST(req: Request, ctx: RouteContext<"/vorschau/[key]/fan-pruefung/daten">) {
  const { key } = await ctx.params;
  let ok = false;
  try {
    ok = previewKeyOk(decodeURIComponent(key));
  } catch {
    ok = false;
  }
  if (!ok) return new Response("Nicht gefunden.", { status: 404 });
  const headers = { "cache-control": "private, no-store" };
  let body: { id?: unknown; status?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  }
  const id = typeof body.id === "string" && /^UC[\w-]{22}$/.test(body.id) ? body.id : null;
  const status = body.status === null ? null : STATUS.has(body.status as FanStatus) ? (body.status as FanStatus) : undefined;
  if (!id || status === undefined) return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  await saveFanReview(id, status);
  return Response.json({ ok: true }, { headers });
}
