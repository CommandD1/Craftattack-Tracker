import type { NextRequest } from "next/server";
import { loadBuildLayer } from "@/lib/world/buildLayer";
import { loadTerritories } from "@/lib/preview/territories";
import { loadClipLayer } from "@/lib/world/worldClips";
import { getTrails, type TrailLayer } from "@/lib/preview/trails";

const headers = { "cache-control": "public, max-age=300" };
const bad = (error = "Ungültige Anfrage") => Response.json({ error }, { status: 400, headers: { "cache-control": "no-store" } });

/**
 * Daten einer zuschaltbaren Ebene der Weltkarte, erst beim Einschalten geladen:
 * ?ebene=baustellen|gebiete|clips|pfade&v=<Kartenstand>[&spieler=<id>&spieler=…]. `v` macht die Adresse nach jedem
 * Export neu, damit der Seiten-Cache und der Browser die Antwort behalten dürfen.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams, ebene = q.get("ebene");
  const spieler = q.getAll("spieler").slice(0, 50);
  if (ebene === "baustellen") {
    const d = await loadBuildLayer(spieler);
    return d ? Response.json(d, { headers }) : bad("Noch keine Daten");
  }
  if (ebene === "gebiete") {
    const d = await loadTerritories();
    return d ? Response.json(d, { headers }) : bad("Noch keine Daten");
  }
  if (ebene === "clips") {
    const d = await loadClipLayer(spieler);
    return d ? Response.json(d, { headers }) : bad("Noch keine Daten");
  }
  if (ebene === "pfade") {
    // Trampelpfade ohne Flüge und Portale (Weltkarte, Nutzer 30.12.)
    const t = await getTrails();
    const lean = (L: TrailLayer | null) => L && { lines: L.lines, maxPlayers: L.maxPlayers, minPlayers: L.minPlayers };
    return t ? Response.json({ g: t.g, ow: lean(t.ow), nether: lean(t.nether) }, { headers }) : bad("Noch keine Daten");
  }
  return bad();
}
