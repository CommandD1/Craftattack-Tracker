import { previewPost } from "@/lib/preview/previewRoute";
import { clipSlug, saveShortReview, type ShortReviewStatus } from "@/lib/preview/shortClipReview";

/**
 * Entscheidung der Handprüfung „Clip → Short“ speichern (nur POST):
 *   { id, status: "keiner" | "mehrere" | "clip" | null, clips?: string[] } → { ok, clips }   null = zurücknehmen
 * clips = Twitch-Clip-Links oder -Kennungen (höchstens 20), gespeichert werden nur die Kennungen.
 */
const STATUS = new Set<ShortReviewStatus>(["keiner", "mehrere", "clip"]);

export const POST = previewPost<{ id?: unknown; status?: unknown; clips?: unknown }>(async (body, { json, bad }) => {
  const id = typeof body.id === "string" && /^[\w-]{11}$/.test(body.id) ? body.id : null;
  const status = body.status === null ? null : STATUS.has(body.status as ShortReviewStatus) ? (body.status as ShortReviewStatus) : undefined;
  const raw = Array.isArray(body.clips) ? body.clips.filter((c): c is string => typeof c === "string").slice(0, 20) : [];
  const clips = [...new Set(raw.map(clipSlug).filter((c): c is string => !!c))];
  if (!id || status === undefined) return bad();
  if (status === "clip" && !clips.length) return bad("Kein gültiger Clip-Link");
  await saveShortReview(id, status === null ? null : { status, clips });
  return json({ ok: true, clips });
});
