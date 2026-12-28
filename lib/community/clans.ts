import "server-only";
import { getPrefixHistory, isClan } from "../players/prefixHistory";
import type { ClanDays } from "./dailyNetwork";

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
      if (!tag || !isClan(tag)) continue;
      const from = days.findIndex((d) => d >= p.from);
      const to = days.findLastIndex((d) => d <= p.to);
      if (from < 0 || to < from) continue;
      (by.get(tag) ?? by.set(tag, { tag, members: [] }).get(tag)!).members.push([i, from, to]);
    }
  }
  return [...by.values()].filter((c) => new Set(c.members.map((m) => m[0])).size > 1);
}
