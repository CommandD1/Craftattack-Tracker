import { previewKeyOk } from "@/lib/previewKey";
import { loadChatNames } from "@/lib/chatNames";
import { saveChatLabel } from "@/lib/chatReview";
import { loadTracker } from "@/lib/data";

/**
 * Namensregel der Seite „Ingame-Namen“ setzen (nur POST, wie „Ingame-Chat aufräumen“):
 *   { nk, choice } → { ok }   choice = Spieler-ID, "?" (fremd), "x" (Unsinn) oder null (Regel löschen)
 */
export async function POST(req: Request, ctx: RouteContext<"/vorschau/[key]/chat/namen/daten">) {
  const { key } = await ctx.params;
  let ok = false;
  try {
    ok = previewKeyOk(decodeURIComponent(key));
  } catch {
    ok = false;
  }
  if (!ok) return new Response("Nicht gefunden.", { status: 404 });
  const headers = { "cache-control": "private, no-store" };
  const bad = (error: string) => Response.json({ error }, { status: 400, headers });
  let body: { nk?: unknown; choice?: unknown };
  try {
    body = await req.json();
  } catch {
    return bad("Ungültige Anfrage");
  }
  const data = await loadChatNames();
  const nk = typeof body.nk === "string" ? body.nk : "";
  if (!data || !nk || !data.players.some((p) => p.names.some((n) => n.nk === nk))) return bad("Unbekannter Name");
  if (body.choice === null) {
    await saveChatLabel("names", nk, null);
    return Response.json({ ok: true }, { headers });
  }
  const choice = String(body.choice ?? "");
  const { state } = await loadTracker();
  if (choice !== "?" && choice !== "x" && !state.players[choice]) return bad("Unbekannter Spieler");
  await saveChatLabel("names", nk, { choice });
  return Response.json({ ok: true }, { headers });
}
