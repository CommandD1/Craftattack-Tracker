import { previewPost } from "@/lib/preview/previewRoute";
import { getCellDetail } from "@/lib/preview/buildSites";

/**
 * Angeklicktes Feld der Baustellen-Karte (nur POST, s. previewPost):
 * { dim, cx, cz, upTo, only, players? } → CellDetail (Spieler, Tage, Blockarten im Gebiet)
 */
export const POST = previewPost<{ dim?: unknown; cx?: unknown; cz?: unknown; upTo?: unknown; only?: unknown; players?: unknown }>(async (body, { json, bad }) => {
  const int = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
  if (!int(body.dim, 0, 2) || !int(body.cx, -1e6, 1e6) || !int(body.cz, -1e6, 1e6) || !int(body.upTo, 0, 10_000)) return bad();
  const players = Array.isArray(body.players) ? body.players.filter((p): p is string => typeof p === "string").slice(0, 50) : null;
  const d = await getCellDetail(body.dim as number, body.cx as number, body.cz as number, body.upTo as number, body.only === true, players);
  return d ? json(d) : bad("Noch keine Daten");
});
