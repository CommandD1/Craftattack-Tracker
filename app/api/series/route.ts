import { NextResponse, connection } from "next/server";
import { getItemSeries, getSeries, SERIES_METRICS, type SeriesMetric } from "@/lib/stats/series";
import { getAnySeries } from "@/lib/stats/spanSeries";
import { getRankSeries } from "@/lib/stats/rankHistory";
import { METRICS, parseItemMetric, rankKeyOf } from "@/lib/stats/graphQuery";
import { getLevelSeries, isLevelMetric } from "@/lib/stats/levelSeries";

const BUCKETS = new Set([1, 5, 15, 30, 60, 180, 360, 720, 1440]);

/**
 * Zeitreihen für den Graphen: ?metric=&spieler=a,b&von=<ms>&bis=<ms>&raster=<min>&modus=wert|zuwachs
 * `metric` ist eine Kennzahl, `rank:<Liste>` (Platz über die Zeit) oder `item:<Kategorie>|<Item>` (einzelner Block/Mob).
 */
export async function GET(req: Request) {
  await connection();
  const sp = new URL(req.url).searchParams;
  const raw = sp.get("metric") ?? "";
  const players = [...new Set((sp.get("spieler") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))].slice(0, 12);
  const n = (k: string) => {
    const v = Number(sp.get(k));
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  const raster = n("raster");
  const base = { players, from: n("von"), to: n("bis"), bucketMinutes: raster !== null && BUCKETS.has(raster) ? raster : null, mode: sp.get("modus") === "zuwachs" ? ("zuwachs" as const) : ("wert" as const) };
  const headers = { "cache-control": "private, max-age=30" };
  // Platz in einer Bestenliste (Rang-Verlauf) und einzelne Blöcke/Mobs aus den Top-Listen
  const rank = rankKeyOf(raw);
  if (rank) return NextResponse.json(await getRankSeries({ key: rank, players, from: base.from, to: base.to }), { headers });
  const item = parseItemMetric(raw);
  if (item) return NextResponse.json(await getItemSeries({ ...base, category: item.category, key: item.key }), { headers });
  // Graph-Quellen der Bestenlisten ohne eigene Zeitreihe (YouTube, Zuschauerstunden)
  if (isLevelMetric(raw)) return NextResponse.json(await getLevelSeries(raw, base, METRICS[raw].counter), { headers });
  const metric = raw as SeriesMetric;
  if (!SERIES_METRICS.includes(metric)) return NextResponse.json({ error: "unbekannte Kennzahl" }, { status: 400 });
  // AFK-, Online- und Stream-Zeit kommen nicht aus einer Spalte, sondern aus aufsummierten Abschnitten
  if (metric === "afkSeconds" || metric === "afkMobsSeconds" || metric === "afkBlocksSeconds" || metric === "trackedSeconds" || metric === "streamSeconds")
    return NextResponse.json(await getAnySeries(metric, base), { headers });
  const data = await getSeries({
    metric,
    players,
    from: n("von"),
    to: n("bis"),
    bucketMinutes: raster !== null && BUCKETS.has(raster) ? raster : null,
    mode: sp.get("modus") === "zuwachs" ? "zuwachs" : "wert",
  });
  return NextResponse.json(data, { headers: { "cache-control": "private, max-age=30" } });
}
