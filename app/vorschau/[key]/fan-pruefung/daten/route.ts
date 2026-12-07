import { previewPost } from "@/lib/preview/previewRoute";
import { saveFanReview, type FanStatus } from "@/lib/youtube/youtubeFanReview";

/**
 * Entscheidung der Seite „Fan-Kanäle prüfen“ speichern (nur POST):
 *   { id, status: "fan" | "nein" | "spieler" | null } → { ok }   null = Entscheidung zurücknehmen
 */
const STATUS = new Set<FanStatus>(["fan", "nein", "spieler"]);

export const POST = previewPost<{ id?: unknown; status?: unknown }>(async (body, { json, bad }) => {
  const id = typeof body.id === "string" && /^UC[\w-]{22}$/.test(body.id) ? body.id : null;
  const status = body.status === null ? null : STATUS.has(body.status as FanStatus) ? (body.status as FanStatus) : undefined;
  if (!id || status === undefined) return bad();
  await saveFanReview(id, status);
  return json({ ok: true });
});
