import { previewPost } from "@/lib/preview/previewRoute";
import { saveGuestDecision } from "@/lib/guests/guestList";

/**
 * Entscheidung zu einem Vorschlag der Gast-Suche speichern (nur POST):
 *   { login, action: "gast" | "nein" | null, name?, note? } → { ok }   null = Entscheidung zurücknehmen
 * Schreibt FACE_REVIEW_DIR/guests.json; der Tracker übernimmt neue Gäste beim nächsten Minuten-Takt.
 */
export const POST = previewPost<{ login?: unknown; action?: unknown; name?: unknown; note?: unknown }>(async (body, { json, bad }) => {
  const login = typeof body.login === "string" && /^[a-z0-9_]{3,25}$/.test(body.login) ? body.login : null;
  const action = body.action === null ? null : body.action === "gast" || body.action === "nein" ? body.action : undefined;
  if (!login || action === undefined) return bad();
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : undefined);
  await saveGuestDecision(login, action, { name: str(body.name), note: str(body.note) });
  return json({ ok: true });
});
