import { previewPost } from "@/lib/preview/previewRoute";
import { addVoiceFix, isDay, loadVoiceFixes, loadVoiceIndex, removeVoiceFix, type VoiceFix } from "@/lib/voice/voiceDays";

/**
 * Korrekturen des Voicechat-Zeitstrahls lesen und speichern. Nur POST (der Cache-Server reicht POST immer durch).
 *   { op: "get", day } → { fixes }            Korrekturen dieses Tages
 *   { op: "add", fix } → { fixes }            fix ohne id/at
 *   { op: "del", id, day } → { fixes }
 */
export const POST = previewPost<{ op?: string; day?: unknown; id?: unknown; fix?: Partial<VoiceFix> }>(async (body, { json, bad }) => {
  const ofDay = (all: VoiceFix[], day: string) => ({ fixes: all.filter((f) => f.day === day) });
  if (body.op === "get" && isDay(body.day)) return json(ofDay(await loadVoiceFixes(), body.day));
  if (body.op === "del" && isDay(body.day) && typeof body.id === "string") return json(ofDay(await removeVoiceFix(body.id), body.day));
  if (body.op !== "add" || !body.fix) return bad("Unbekannte Aktion");
  const f = body.fix;
  const index = await loadVoiceIndex();
  const known = (id: unknown) => typeof id === "string" && Boolean(index?.players[id]);
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  if (!isDay(f.day) || !known(f.streamer) || !num(f.from) || !num(f.until) || !num(f.slot) || (f.scope !== "run" && f.scope !== "day")) return bad("Unvollständige Korrektur");
  if (!f.was || (f.was.i !== null && !known(f.was.i)) || (f.was.u !== null && !num(f.was.u)) || (f.was.i === null && f.was.u === null)) return bad("Unbekannter Kopf");
  if (f.to !== "-" && f.to !== "?" && !known(f.to)) return bad("Unbekannter Spieler");
  const all = await addVoiceFix({ day: f.day, streamer: f.streamer!, from: f.from!, until: f.until!, to: f.to!, scope: f.scope, slot: f.slot!, was: { i: f.was.i, u: f.was.u } } as Omit<VoiceFix, "id" | "at">);
  return json(ofDay(all, f.day));
});
