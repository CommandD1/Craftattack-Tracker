import { previewPost } from "@/lib/preview/previewRoute";
import { savePlayerNames } from "@/lib/players/playerNamesStore";

/**
 * Spitznamen/Abkürzungen eines Spielers speichern (nur POST):
 *   { id, nick: string[], abbr: string[], off: string[], mc: string[] } → { ok, entry }   alles leer = Eintrag löschen
 * mc = Ingame-Namen von Hand (ersetzen den aus dem Feed; 3–16 Zeichen A–Z, 0–9, _).
 * Wörter werden klein geschrieben, 3–40 Zeichen, je Liste höchstens 30.
 */
export const POST = previewPost<{ id?: unknown; nick?: unknown; abbr?: unknown; off?: unknown; mc?: unknown }>(async (body, { json, bad }) => {
  const id = typeof body.id === "string" && /^[\w-]{1,40}$/.test(body.id) ? body.id : null;
  if (!id) return bad();
  const entry = await savePlayerNames(id, body);
  return json({ ok: true, entry });
});
