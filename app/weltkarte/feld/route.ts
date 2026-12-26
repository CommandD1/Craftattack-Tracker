import { getCellDetail } from "@/lib/preview/buildSites";

/**
 * Angeklicktes Feld der Ebene „Baustellen“ der Weltkarte (POST, weil der Cache-Server GET-Antworten vorhält):
 * { dim, cx, cz, from?, upTo, only?, players? } → CellDetail (Spieler, Tage, Blockarten im Gebiet)
 */
const headers = { "cache-control": "private, no-store" };
const json = (data: unknown) => Response.json(data, { headers });
const bad = (error = "Ungültige Anfrage") => Response.json({ error }, { status: 400, headers });

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { dim?: unknown; cx?: unknown; cz?: unknown; from?: unknown; upTo?: unknown; only?: unknown; players?: unknown } | null;
  if (!body || typeof body !== "object") return bad();
  const int = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
  if (!int(body.dim, 0, 2) || !int(body.cx, -1e6, 1e6) || !int(body.cz, -1e6, 1e6) || !int(body.upTo, 0, 10_000)) return bad();
  const players = Array.isArray(body.players) ? body.players.filter((p): p is string => typeof p === "string").slice(0, 50) : null;
  // „von“ (Weltkarte) oder früher „nur dieser Tag“
  const from = body.only === true ? (body.upTo as number) : int(body.from, 0, body.upTo as number) ? (body.from as number) : 0;
  const d = await getCellDetail(body.dim as number, body.cx as number, body.cz as number, from, body.upTo as number, players);
  return d ? json(d) : bad("Noch keine Daten");
}
