import { previewPost } from "@/lib/preview/previewRoute";
import { loadVoicePublicIndex } from "@/lib/voice/voiceSummary";
import { loadWabernDay } from "../data";

/** Nächster Spieltag für Wabern, damit die Animation ohne Neustart weiterläuft: { day } → { data } */
export const POST = previewPost<{ day?: unknown }>(async (body, { json, bad }) => {
  const days = (await loadVoicePublicIndex())?.days.map((d) => d.day).sort() ?? [];
  const i = days.indexOf(String(body.day ?? ""));
  if (i < 0) return bad("Unbekannter Tag");
  const data = await loadWabernDay(days[i], days[i + 1] ?? null);
  return data ? json({ data }) : bad("Keine Daten für diesen Tag");
});
