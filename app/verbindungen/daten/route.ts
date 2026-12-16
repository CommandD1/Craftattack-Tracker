import { getDailyNetwork } from "@/lib/community/connections";
import { packDaily } from "@/lib/community/dailyNetwork";
import { CA_MODES, type CaMode } from "@/lib/players/onlineSpans";

const headers = { "cache-control": "private, no-store" };

/**
 * Tagesnetz eines anderen Datenmodus nachladen ({ ca } → { daily }), damit die Seite nur den gewählten mitschickt
 * (POST, weil der Cache-Server GET-Antworten vorhält)
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { ca?: unknown } | null;
  const ca = CA_MODES.find((m) => m === body?.ca) as CaMode | undefined;
  if (!ca) return Response.json({ error: "Unbekannter Modus" }, { status: 400, headers });
  const { daily } = await getDailyNetwork(ca);
  return Response.json({ daily: packDaily(daily) }, { headers });
}
