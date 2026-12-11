import { connection } from "next/server";
import { publicWorld } from "@/lib/world/worldMap";

/** Punkte der öffentlichen Weltkarte (verzögert) als gzip-Datei; der Browser entpackt selbst (der Cache-Server lässt content-encoding weg) */
export async function GET() {
  await connection();
  const w = await publicWorld();
  if (!w) return new Response("Keine Daten.", { status: 404 });
  return new Response(new Uint8Array(w.gz), { headers: { "content-type": "application/octet-stream", "cache-control": "public, max-age=3600" } });
}
