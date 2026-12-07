import { previewPost } from "@/lib/preview/previewRoute";
import { FACE_SPECIAL, loadFaceLabels, loadFaceReview, saveFaceLabel } from "@/lib/preview/faceReview";

/**
 * Zuordnungen der Seite „Gesichter zuordnen“ lesen und speichern. Nur POST: GET-Antworten hält der Cache-Server
 * bis zu einer Minute vor, POST reicht er immer durch.
 *   { op: "get" } → { labels }
 *   { op: "set", id, choice } → { labels }   choice = Spieler-ID, "-", "?", "skip" oder null (zurücksetzen)
 */
export const POST = previewPost<{ op?: string; id?: unknown; choice?: unknown }>(async (body, { json, bad }) => {
  if (body.op === "get") return json({ labels: await loadFaceLabels() });
  if (body.op !== "set") return bad("Unbekannte Aktion");
  const data = await loadFaceReview();
  const id = Number(body.id);
  const choice = body.choice === null ? null : String(body.choice ?? "");
  if (!data || !data.groups.some((g) => g.id === id)) return bad("Unbekannte Gruppe");
  if (choice !== null && !(FACE_SPECIAL as readonly string[]).includes(choice) && !data.players[choice])
    return bad("Unbekannter Spieler");
  return json({ labels: await saveFaceLabel(id, choice) });
});
