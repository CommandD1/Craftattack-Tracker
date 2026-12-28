import "server-only";
import { getDailyNetwork } from "./connections";
import { computeGroupActivity, type GroupActivity } from "./groupActivity";
import { berlinDay } from "../core/berlin";
import { shiftDay } from "../core/days";
import { processShared } from "../core/processShared";
import { getAllSessions } from "../players/sessions";

// Ein Eintrag: neu gerechnet, sobald das Tagesnetz einen neuen Stand hat
const cache = processShared("community/groupActivity", () => ({ at: -1, value: null as Promise<GroupActivity> | null }));

/** Je Spieler die Tage (Berlin), an denen er auf dem Server war */
async function playedDays(): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  for (const s of await getAllSessions()) {
    const set = out.get(s.player) ?? out.set(s.player, new Set()).get(s.player)!;
    const last = berlinDay(s.end ? Date.parse(s.end) : Date.now());
    for (let d = berlinDay(Date.parse(s.start)); d <= last; d = shiftDay(d, 1)) set.add(d);
  }
  return out;
}

export async function getGroupActivity(): Promise<GroupActivity> {
  const { daily, at } = await getDailyNetwork("einer");
  if (cache.at !== at || !cache.value) {
    cache.at = at;
    const p = playedDays().then((played) => computeGroupActivity(daily, at, played));
    cache.value = p;
    p.catch(() => {
      if (cache.value === p) cache.value = null;
    });
  }
  return cache.value;
}
