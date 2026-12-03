import { previewKeyOk } from "@/lib/previewKey";
import { savePlayerNames } from "@/lib/playerNamesStore";

/**
 * Spitznamen/Abkürzungen eines Spielers speichern (nur POST):
 *   { id, nick: string[], abbr: string[], off: string[], mc: string[] } → { ok, entry }   alles leer = Eintrag löschen
 * mc = Ingame-Namen von Hand (ersetzen den aus dem Feed; 3–16 Zeichen A–Z, 0–9, _).
 * Wörter werden klein geschrieben, 3–40 Zeichen, je Liste höchstens 30.
 */
export async function POST(req: Request, ctx: RouteContext<"/vorschau/[key]/namen/daten">) {
  const { key } = await ctx.params;
  let ok = false;
  try {
    ok = previewKeyOk(decodeURIComponent(key));
  } catch {
    ok = false;
  }
  if (!ok) return new Response("Nicht gefunden.", { status: 404 });
  const headers = { "cache-control": "private, no-store" };
  let body: { id?: unknown; nick?: unknown; abbr?: unknown; off?: unknown; mc?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  }
  const id = typeof body.id === "string" && /^[\w-]{1,40}$/.test(body.id) ? body.id : null;
  if (!id) return Response.json({ error: "Ungültige Anfrage" }, { status: 400, headers });
  const entry = await savePlayerNames(id, body);
  return Response.json({ ok: true, entry }, { headers });
}
