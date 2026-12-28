import "server-only";
import { getDailyNetwork } from "./connections";
import { computeGroupActivity, type GroupActivity } from "./groupActivity";
import { processShared } from "../core/processShared";

// Ein Eintrag: neu gerechnet, sobald das Tagesnetz einen neuen Stand hat
const cache = processShared("community/groupActivity", () => ({ at: -1, value: null as Promise<GroupActivity> | null }));

export async function getGroupActivity(): Promise<GroupActivity> {
  const { daily, at } = await getDailyNetwork("einer");
  if (cache.at !== at || !cache.value) {
    cache.at = at;
    const p = computeGroupActivity(daily, at);
    cache.value = p;
    p.catch(() => {
      if (cache.value === p) cache.value = null;
    });
  }
  return cache.value;
}
