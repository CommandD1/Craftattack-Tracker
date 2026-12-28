import { connection } from "next/server";
import { getAllSessions } from "@/lib/players/sessions";
import { getBoardTotalsOverTime, getHistoryAll } from "@/lib/stats/totals";
import { getFullBoard } from "@/lib/stats/fullBoard";
import { getTwitchSubscriptionBoard } from "@/lib/twitch/supportStore";
import { getPlayerRates } from "@/lib/players/playerRates";
import { getRankHistory } from "@/lib/stats/rankHistory";
import { getStatsExtras } from "@/lib/stats/statsExtras";
import { getGroupActivity } from "@/lib/community/groupActivityData";
import { getDailyTotals } from "@/lib/community/dailyTotals";

/**
 * Füllt die teuren Zwischenspeicher der Spieler- und Statistikseiten (Rang-Verlauf, Raten, Sessions,
 * Bestenlisten, Statistik-Auswertungen).
 * Wird kurz nach dem Serverstart einmal aufgerufen, damit nicht der erste Besucher darauf wartet.
 * Alle Abfragen sind zwischengespeichert und laufen höchstens einmal gleichzeitig: wiederholte Aufrufe kosten nichts.
 */
export async function GET() {
  await connection();
  const started = Date.now();
  // Nacheinander statt gleichzeitig: schont Speicher und Datenbank auf kleinen Instanzen
  for (const load of [getRankHistory, getPlayerRates, getAllSessions, () => getFullBoard("followers"), getTwitchSubscriptionBoard, getStatsExtras, getHistoryAll, getBoardTotalsOverTime, getGroupActivity, getDailyTotals]) {
    await load();
  }
  return Response.json({ ok: true, ms: Date.now() - started }, { headers: { "cache-control": "no-store" } });
}
