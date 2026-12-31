import { connection } from "next/server";
import { getPrefixHistory, prefixGroups } from "@/lib/players/prefixHistory";

/** Präfixe für die Suche im Seitenkopf (components/layout/HeadSearch.tsx): Text, Farbe, aktuelle Mitglieder */
export async function GET() {
  await connection();
  const h = await getPrefixHistory();
  if (!h) return Response.json([]);
  const list = [...prefixGroups(h)]
    .filter(([id]) => h.styles[id])
    .map(([id, m]) => ({ id, text: h.styles[id].text, color: h.styles[id].color, now: m.filter((x) => x.now).length }))
    .sort((a, b) => b.now - a.now);
  return Response.json(list, { headers: { "cache-control": "public, max-age=600" } });
}
