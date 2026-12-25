import { NextResponse, connection } from "next/server";
import { getTrackerGaps } from "@/lib/players/sessions";

/** Datenlücken des Trackers als [von, bis] in ms; die Diagramme zeichnen sie gestrichelt (components/DataGaps.tsx) */
export async function GET() {
  await connection();
  const gaps = await getTrackerGaps();
  return NextResponse.json({ gaps: gaps.map((g) => [g.from, g.to]) }, { headers: { "cache-control": "public, max-age=300" } });
}
