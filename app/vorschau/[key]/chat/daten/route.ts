import { previewPost } from "@/lib/preview/previewRoute";
import { CHAT_SPECIAL, loadChatLabels, loadChatReview, saveChatLabel } from "@/lib/preview/chatReview";

/**
 * Daten der Seite „Ingame-Chat aufräumen“. Nur POST: GET-Antworten hält der Cache-Server bis zu einer Minute vor, POST
 * reicht er immer durch.
 *   { op: "get" } → { labels }
 *   { op: "bundle", key } → { events, hidden }                    Ereignisse eines Namensbündels
 *   { op: "sample" } → { events }                                 Stichprobe automatisch zugeordneter Ereignisse
 *   { op: "set", scope: "names"|"events", id, choice, name?, text? } → { labels }
 *        choice = Spieler-ID, "?" (fremd, name = Name), "x" (Unsinn), "skip" oder null (zurücksetzen)
 */
export const POST = previewPost<{ op?: string; key?: unknown; scope?: unknown; id?: unknown; choice?: unknown; name?: unknown; text?: unknown }>(async (body, { json, bad }) => {
  if (body.op === "get") return json({ labels: await loadChatLabels() });
  const data = await loadChatReview();
  if (!data) return bad("Noch keine Daten vom Scan");
  if (body.op === "bundle") {
    const b = data.bundles.find((x) => x.key === body.key);
    if (!b) return bad("Unbekanntes Bündel");
    return json({ events: b.events, hidden: b.hidden ?? 0 });
  }
  if (body.op === "sample") return json({ events: data.sample });
  if (body.op !== "set") return bad("Unbekannte Aktion");

  const scope = body.scope === "names" || body.scope === "events" ? body.scope : null;
  const id = typeof body.id === "string" ? body.id : "";
  if (!scope || !id || id.length > 80) return bad("Unbekanntes Ziel");
  const known =
    scope === "names"
      ? data.bundles.some((b) => b.key === id)
      : data.bundles.some((b) => b.events.some((e) => e.id === id)) || data.sample.some((e) => e.id === id);
  if (!known) return bad("Unbekanntes Ziel");
  if (body.choice === null) return json({ labels: await saveChatLabel(scope, id, null) });
  const choice = String(body.choice ?? "");
  if (!(CHAT_SPECIAL as readonly string[]).includes(choice) && !data.players[choice]) return bad("Unbekannter Spieler");
  const clean = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const name = choice === "?" ? clean(body.name, 32) : undefined;
  const text = scope === "events" ? clean(body.text, 300) : undefined;
  return json({ labels: await saveChatLabel(scope, id, { choice, name, text }) });
});
