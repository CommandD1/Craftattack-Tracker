import { previewPost } from "@/lib/previewRoute";
import { saveCaReview } from "@/lib/youtubeCaReview";

/**
 * Entscheidung der Seite „YouTube prüfen“ speichern (nur POST, siehe Gesichter-Route):
 *   { id, ca: true | false | null } → { reviews }   null = Entscheidung zurücknehmen
 */
export const POST = previewPost<{ id?: unknown; ca?: unknown }>(async (body, { json, bad }) => {
  const id = typeof body.id === "string" && /^[\w-]{11}$/.test(body.id) ? body.id : null;
  if (!id || !(body.ca === true || body.ca === false || body.ca === null)) return bad();
  return json({ reviews: await saveCaReview(id, body.ca) });
});
