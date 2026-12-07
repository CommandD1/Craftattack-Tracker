import { previewPost } from "@/lib/preview/previewRoute";
import { loadChatNames } from "@/lib/preview/chatNames";
import { saveChatLabel } from "@/lib/preview/chatReview";
import { loadTracker } from "@/lib/core/data";

/**
 * Namensregel der Seite „Ingame-Namen“ setzen (nur POST, wie „Ingame-Chat aufräumen“):
 *   { nk, choice } → { ok }   choice = Spieler-ID, "?" (fremd), "x" (Unsinn) oder null (Regel löschen)
 */
export const POST = previewPost<{ nk?: unknown; choice?: unknown }>(async (body, { json, bad }) => {
  const data = await loadChatNames();
  const nk = typeof body.nk === "string" ? body.nk : "";
  if (!data || !nk || !data.players.some((p) => p.names.some((n) => n.nk === nk))) return bad("Unbekannter Name");
  if (body.choice === null) {
    await saveChatLabel("names", nk, null);
    return json({ ok: true });
  }
  const choice = String(body.choice ?? "");
  const { state } = await loadTracker();
  if (choice !== "?" && choice !== "x" && !state.players[choice]) return bad("Unbekannter Spieler");
  await saveChatLabel("names", nk, { choice });
  return json({ ok: true });
});
