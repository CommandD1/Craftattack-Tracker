import { previewPost } from "@/lib/preview/previewRoute";
import { getSectionDetail } from "@/lib/preview/trails";

/** Einzelheiten eines Trampelpfad-Abschnitts: { dim: 0 | 1, line } → SectionDetail (POST, am Cache-Server vorbei) */
export const POST = previewPost<{ dim?: unknown; line?: unknown }>(async (body, { json, bad }) => {
  const dim = body.dim === 1 ? 1 : body.dim === 0 ? 0 : -1;
  const line = typeof body.line === "number" && Number.isInteger(body.line) && body.line >= 0 ? body.line : -1;
  if (dim === -1 || line < 0) return bad();
  const d = await getSectionDetail(dim, line);
  return d ? json(d) : bad("Unbekannter Abschnitt");
});
