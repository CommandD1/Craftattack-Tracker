import { previewKeyOk } from "@/lib/previewKey";
import { saveGuestDecision } from "@/lib/guestList";

/**
 * Entscheidung zu einem Vorschlag der Gast-Suche speichern (nur POST):
 *   { login, action: "gast" | "nein" | null, name?, note? } → { ok }   null = Entscheidung zurücknehmen
 * Schreibt FACE_REVIEW_DIR/guests.json; der Tracker übernimmt neue Gäste beim nächsten Minuten-Takt.
 */
export async function POST(req: Request, ctx: RouteContext<"/vorschau/[key]/gaeste/daten">) {
  const { key } = await ctx.params;
  let ok = false;
  try {
    ok = previewKeyOk(decodeURIComponent(key));
  } catch {
    ok = false;
  }
  if (!ok) return new Response("Nicht gefunden.", { status: 404 });
  const headers = { "cache-control": "private, no-store" };
  let body: { login?: unknown; action?: unknown; name?: unknown; note?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  }
  const login = typeof body.login === "string" && /^[a-z0-9_]{3,25}$/.test(body.login) ? body.login : null;
  const action = body.action === null ? null : body.action === "gast" || body.action === "nein" ? body.action : undefined;
  if (!login || action === undefined) return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : undefined);
  await saveGuestDecision(login, action, { name: str(body.name), note: str(body.note) });
  return Response.json({ ok: true }, { headers });
}
