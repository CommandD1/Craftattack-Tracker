import { loadTracker } from "@/lib/core/data";
import { getFeedFilter } from "@/lib/events/feedThresholds";

/** Was ist neu seit ?seit= (ISO, höchstens 14 Tage zurück): Anzahlen einiger Ereignisarten für die Startseite (components/SinceVisit.tsx) */
const KINDS = {
  tode: ["death"],
  spieler: ["first_join"],
  videos: ["youtube_video", "youtube_short"],
  clips: ["clip"],
  fortschritte: ["achievement"],
} as const;

export async function GET(req: Request) {
  const seit = Date.parse(new URL(req.url).searchParams.get("seit") ?? "");
  const { events, now } = await loadTracker();
  if (!Number.isFinite(seit)) return Response.json({ error: "seit fehlt" }, { status: 400 });
  const from = Math.max(seit, now - 14 * 86400_000);
  const isShown = await getFeedFilter();
  const counts: Record<string, number> = Object.fromEntries(Object.keys(KINDS).map((k) => [k, 0]));
  const kindOf = new Map<string, string>(Object.entries(KINDS).flatMap(([k, types]) => types.map((t) => [t, k] as const)));
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (Date.parse(e.at) < from) break;
    const k = kindOf.get(e.type);
    if (k && isShown(e)) counts[k] += e.type === "death" ? Math.max(1, e.delta ?? 1) : 1;
  }
  return Response.json({ from: new Date(from).toISOString(), counts }, { headers: { "cache-control": "private, max-age=60" } });
}
