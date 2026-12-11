import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "@/lib/core/reviewDir";
import { loadChatDay } from "@/lib/preview/ingameChat";
import { previewPost } from "@/lib/preview/previewRoute";

/** { tag } → Chat eines Tages; { melden } → Nachricht als falsch gelesen vormerken (ingame-chat/gemeldet.jsonl) */
export const POST = previewPost<{ tag?: unknown; melden?: unknown }>(async (body, { json, bad }) => {
  if (typeof body.melden === "string" && /^chat:\d{1,12}$/.test(body.melden)) {
    await appendFile(join(REVIEW_DIR, "ingame-chat", "gemeldet.jsonl"), `${JSON.stringify({ id: body.melden, at: new Date().toISOString() })}\n`);
    return json({ ok: true });
  }
  const entries = await loadChatDay(body.tag);
  return entries ? json({ entries }) : bad("Für diesen Tag gibt es keinen Chat.");
});
