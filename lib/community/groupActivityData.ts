import "server-only";
import { getDailyNetwork } from "./connections";
import { computeGroupActivity, type GroupActivity } from "./groupActivity";
import { getPrefixHistory, prefixOn, type PrefixHistory } from "../players/prefixHistory";
import { processShared } from "../core/processShared";

/** Präfixe, die einen Zustand oder die Staffel nennen, keinen Clan */
const NO_CLAN = new Set(["LIVE", "REC", "AFK", "30+", "CA14"]);

// Ein Eintrag: neu gerechnet, sobald das Tagesnetz oder die Präfixe einen neuen Stand haben
const cache = processShared("community/groupActivity", () => ({ at: -1, tags: null as PrefixHistory | null, value: null as Promise<GroupActivity> | null }));

export async function getGroupActivity(): Promise<GroupActivity> {
  const [{ daily, at }, tags] = await Promise.all([getDailyNetwork("einer"), getPrefixHistory()]);
  if (cache.at !== at || cache.tags !== tags || !cache.value) {
    cache.at = at;
    cache.tags = tags;
    const p = computeGroupActivity(daily, at, (id, day) => {
      const t = tags && prefixOn(tags, id, day);
      return t && !NO_CLAN.has(tags.styles[t]?.text) ? t : null;
    });
    cache.value = p;
    p.catch(() => {
      if (cache.value === p) cache.value = null;
    });
  }
  return cache.value;
}
