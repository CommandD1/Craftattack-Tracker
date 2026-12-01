import { previewKeyOk } from "@/lib/previewKey";
import { saveCaReview } from "@/lib/youtubeCaReview";

/**
 * Entscheidung der Seite „YouTube prüfen“ speichern (nur POST, siehe Gesichter-Route):
 *   { id, ca: true | false | null } → { reviews }   null = Entscheidung zurücknehmen
 */
export async function POST(req: Request, ctx: RouteContext<"/vorschau/[key]/youtube-pruefung/daten">) {
  const { key } = await ctx.params;
  let ok = false;
  try {
    ok = previewKeyOk(decodeURIComponent(key));
  } catch {
    ok = false;
  }
  if (!ok) return new Response("Nicht gefunden.", { status: 404 });
  const headers = { "cache-control": "private, no-store" };
  let body: { id?: unknown; ca?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  }
  const id = typeof body.id === "string" && /^[\w-]{11}$/.test(body.id) ? body.id : null;
  if (!id || !(body.ca === true || body.ca === false || body.ca === null)) return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  return Response.json({ reviews: await saveCaReview(id, body.ca) }, { headers });
}
