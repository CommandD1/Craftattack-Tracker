import { loadVoicePublicIndex } from "@/lib/voice/voiceSummary";
import { loadTreffpunktDay } from "../data";

const headers = { "cache-control": "private, no-store" };

/**
 * Nächster Spieltag für den Treffpunkt, damit die Animation ohne Neustart weiterläuft: { day } → { data }
 * (POST, weil der Cache-Server GET-Antworten vorhält)
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { day?: unknown } | null;
  const days = (await loadVoicePublicIndex())?.days.map((d) => d.day).sort() ?? [];
  const i = days.indexOf(String(body?.day ?? ""));
  if (i < 0) return Response.json({ error: "Unbekannter Tag" }, { status: 400, headers });
  const data = await loadTreffpunktDay(days[i], days[i + 1] ?? null);
  return data ? Response.json({ data }, { headers }) : Response.json({ error: "Keine Daten für diesen Tag" }, { status: 400, headers });
}
