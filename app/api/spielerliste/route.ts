import { connection } from "next/server";
import { getState } from "@/lib/core/store";

/** Kleine Spielerliste für die Suche im Seitenkopf (components/layout/HeadSearch.tsx): Name, Kopf, Twitch-Login, online */
export async function GET() {
  await connection();
  const state = await getState();
  const players = Object.values(state.players)
    .map((p) => ({ id: p.id, name: p.name, uuid: p.uuid ?? null, alias: p.twitchLogin ?? null, online: Boolean(p.online) }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  return Response.json(players, { headers: { "cache-control": "public, max-age=300" } });
}
