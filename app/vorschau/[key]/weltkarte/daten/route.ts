import { previewParamOk } from "@/lib/preview/previewKey";
import { notFoundResponse } from "@/lib/preview/previewRoute";
import { readWorldPoints } from "@/lib/preview/worldMap";

/** Alle Punkte der Weltkarte als gzip-Datei; ohne content-encoding (der Cache-Server lässt ihn weg), der Browser entpackt selbst */
export async function GET(_req: Request, ctx: RouteContext<"/vorschau/[key]/weltkarte/daten">) {
  const data = previewParamOk((await ctx.params).key) ? await readWorldPoints() : null;
  if (!data) return notFoundResponse();
  return new Response(new Uint8Array(data), { headers: { "content-type": "application/octet-stream", "cache-control": "private, max-age=60" } });
}
