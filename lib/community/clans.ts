import "server-only";
import { getPrefixHistory } from "../players/prefixHistory";
import type { ClanDays } from "./dailyNetwork";

/** Präfixe, die einen Zustand oder die Staffel nennen, keinen Clan */
const NO_CLAN = new Set(["LIVE", "REC", "AFK", "30+", "CA14"]);

/** Clantags (Präfix im Ingame-Chat) als Zeiträume in `days` (sortiert), nur Clans mit mindestens zwei Trägern */
export async function clanDays(ids: string[], days: string[]): Promise<ClanDays[]> {
  const h = await getPrefixHistory().catch(() => null);
  if (!h || !days.length) return [];
  const ix = new Map(ids.map((id, i) => [id, i]));
  const by = new Map<string, ClanDays>();
  for (const [player, periods] of Object.entries(h.players)) {
    const i = ix.get(player);
    if (i == null) continue;
    for (const p of periods) {
      const tag = p.prefix && h.styles[p.prefix]?.text;
      if (!tag || NO_CLAN.has(tag)) continue;
      const from = days.findIndex((d) => d >= p.from);
      const to = days.findLastIndex((d) => d <= p.to);
      if (from < 0 || to < from) continue;
      (by.get(tag) ?? by.set(tag, { tag, members: [] }).get(tag)!).members.push([i, from, to]);
    }
  }
  return [...by.values()].filter((c) => new Set(c.members.map((m) => m[0])).size > 1);
}
