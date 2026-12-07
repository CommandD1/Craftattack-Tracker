import { open, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { previewKeyOk } from "@/lib/previewKey";

const DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");

/** Code-Netz (scripts/code-graph.mjs): ohne Parameter das Netz, mit ?von=&n= ein Stück Quelltext (Byte-Bereich) */
export async function GET(req: Request, ctx: RouteContext<"/vorschau/[key]/projekt/code/daten">) {
  const { key } = await ctx.params;
  let ok = false;
  try {
    ok = previewKeyOk(decodeURIComponent(key));
  } catch {
    ok = false;
  }
  const none = () => new Response("Nicht gefunden.", { status: 404 });
  if (!ok) return none();
  const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
  const q = new URL(req.url).searchParams;
  try {
    if (!q.has("von")) return new Response(await readFile(join(DIR, "code-graph.json")), { headers: { ...headers, "content-type": "application/json" } });
    const from = Number(q.get("von"));
    const n = Number(q.get("n"));
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(n) || from < 0 || n < 1 || n > 60_000) return none();
    const f = await open(join(DIR, "code-graph.src"));
    try {
      const buf = Buffer.alloc(n);
      const { bytesRead } = await f.read(buf, 0, n, from);
      return new Response(buf.subarray(0, bytesRead), { headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
    } finally {
      await f.close();
    }
  } catch {
    return none();
  }
}
