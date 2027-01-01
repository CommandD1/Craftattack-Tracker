import { previewPost } from "@/lib/preview/previewRoute";
import { checkLabels, loadPrefixData, savePrefixLabels } from "@/lib/preview/prefixes";

/**
 * Stand der Seite „Ingame-Präfixe“ speichern (nur POST): { labels } → { ok, at }
 * Die Seite schickt immer den ganzen Stand (Standards, Zuordnungen, Zeiträume); er ersetzt die Datei. `labels.at` ist
 * der Stand, auf dem sie aufbaut: Hat ihn inzwischen jemand geändert, wird nichts gespeichert (409).
 */
export const POST = previewPost<{ labels?: unknown }>(async (body, { json, bad }) => {
  const data = await loadPrefixData();
  if (!data) return bad("Noch keine Präfix-Daten");
  if (JSON.stringify(body.labels ?? null).length > 400_000) return bad("Zu groß");
  const labels = checkLabels(body.labels, new Set(data.players.map((p) => p.id)));
  if (typeof labels === "string") return bad(labels);
  const { at } = body.labels as { at?: unknown };
  await savePrefixLabels(labels, typeof at === "string" ? at : null);
  return json({ ok: true, at: labels.at });
});
