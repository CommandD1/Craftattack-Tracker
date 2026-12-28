import "server-only";
import { getDailyNetwork } from "./connections";
import { computeGroupActivity, type GroupActivity } from "./groupActivity";
import { berlinDay } from "../core/berlin";
import { shiftDay } from "../core/days";
import { createSwrCache } from "../core/swrCache";
import { getAllSessions } from "../players/sessions";

// Die Rechnung dauert mehrere Sekunden, und die Gruppen ändern sich in Minuten kaum: höchstens alle 30 Minuten neu,
// solange gilt der alte Stand. Fast alle Community-Seiten lesen ihn, deshalb bleibt er einen Tag liegen.
const cached = createSwrCache("community/groupActivity", { maxEntries: 1, idleMs: 24 * 60 * 60_000 });

/** Je Spieler die Tage (Berlin), an denen er auf dem Server war */
export async function playedDays(): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  for (const s of await getAllSessions()) {
    const set = out.get(s.player) ?? out.set(s.player, new Set()).get(s.player)!;
    const last = berlinDay(s.end ? Date.parse(s.end) : Date.now());
    for (let d = berlinDay(Date.parse(s.start)); d <= last; d = shiftDay(d, 1)) set.add(d);
  }
  return out;
}

export const getGroupActivity = (): Promise<GroupActivity> =>
  cached("einer", 30 * 60_000, async () => {
    const [{ daily, at }, played] = await Promise.all([getDailyNetwork("einer"), playedDays()]);
    return computeGroupActivity(daily, at, played);
  });

/** Mitglieder der festen Gruppen; leer, solange es keine Daten gibt */
export const getFixedGroups = (): Promise<string[][]> => getGroupActivity().then((v) => v.groups.map((g) => g.members), () => []);
