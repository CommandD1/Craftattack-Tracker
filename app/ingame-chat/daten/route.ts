import { appendFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "@/lib/core/reviewDir";
import { loadChatDay } from "@/lib/chat/ingameChat";

const headers = { "cache-control": "private, no-store" };
const REPORTS = join(REVIEW_DIR, "ingame-chat", "gemeldet.jsonl");

/**
 * { tag } → Chat eines Tages (POST, weil der Cache-Server GET-Antworten vorhält und die VOD-Links täglich wegfallen);
 * { melden } → Nachricht als falsch gelesen vormerken (nur die ID, ohne Angaben zum Meldenden; Datei höchstens 1 MB)
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { tag?: unknown; melden?: unknown } | null;
  if (typeof body?.melden === "string" && /^chat:\d{1,12}$/.test(body.melden)) {
    const size = await stat(REPORTS).then((s) => s.size, () => 0);
    if (size < 1_000_000) await appendFile(REPORTS, `${JSON.stringify({ id: body.melden, at: new Date().toISOString() })}\n`);
    return Response.json({ ok: true }, { headers });
  }
  const entries = await loadChatDay(body?.tag);
  return entries ? Response.json({ entries }, { headers }) : Response.json({ error: "Für diesen Tag gibt es keinen Chat." }, { status: 400, headers });
}
