import "server-only";
import { StoreError } from "../core/jsonStore";
import { previewParamOk } from "./previewKey";

const headers = { "cache-control": "private, no-store" };
const json = (data: unknown) => Response.json(data, { headers });
const bad = (error = "Ungültige Anfrage") => Response.json({ error }, { status: 400, headers });

export const notFoundResponse = () => new Response("Nicht gefunden.", { status: 404 });

/**
 * POST-Route einer versteckten Seite: prüft den Schlüssel der Adresse und liest den JSON-Text. Auch zum Lesen POST
 * nehmen, denn GET-Antworten hält der Cache-Server bis zu einer Minute vor.
 */
export function previewPost<B extends object>(handle: (body: B, reply: { json: typeof json; bad: typeof bad }) => Promise<Response>) {
  return async (req: Request, ctx: { params: Promise<{ key: string }> }): Promise<Response> => {
    if (!previewParamOk((await ctx.params).key)) return notFoundResponse();
    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return bad();
    try {
      return await handle(body as B, { json, bad });
    } catch (e) {
      // Datei unlesbar oder inzwischen geändert: Grund auf der Seite zeigen statt „Fehler 500“
      if (e instanceof StoreError) return Response.json({ error: e.message }, { status: 409, headers });
      throw e;
    }
  };
}
