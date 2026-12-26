import { loadBuildLayer } from "@/lib/world/buildLayer";
import { loadTerritories } from "@/lib/preview/territories";
import { loadClipLayer } from "@/lib/world/worldClips";

const headers = { "cache-control": "private, no-store" };
const bad = (error = "Ungültige Anfrage") => Response.json({ error }, { status: 400, headers });

/**
 * Daten einer zuschaltbaren Ebene der Weltkarte, erst beim Einschalten geladen: { ebene: "baustellen" | "gebiete" | "clips",
 * spieler?: string[] } → Daten der Ebene (POST, weil der Cache-Server GET-Antworten vorhält)
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { ebene?: unknown; spieler?: unknown } | null;
  const spieler = Array.isArray(body?.spieler) ? body.spieler.filter((p): p is string => typeof p === "string").slice(0, 50) : [];
  if (body?.ebene === "baustellen") {
    const d = await loadBuildLayer(spieler);
    return d ? Response.json(d, { headers }) : bad("Noch keine Daten");
  }
  if (body?.ebene === "gebiete") {
    const d = await loadTerritories();
    return d ? Response.json(d, { headers }) : bad("Noch keine Daten");
  }
  if (body?.ebene === "clips") {
    const d = await loadClipLayer(spieler);
    return d ? Response.json(d, { headers }) : bad("Noch keine Daten");
  }
  return bad();
}
