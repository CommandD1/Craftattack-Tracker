import "server-only";
import { getDailyNetwork } from "../community/connections";
import { sumDays } from "../community/dailyNetwork";
import { filterEdges } from "../community/explorerFilter";
import { analyzeGroups, resolutionForCount } from "../community/groups";
import { SETTINGS_DEFAULTS } from "../community/communitySettings";
import { GROUP_COLORS } from "../community/network";
import { processShared } from "../core/processShared";

/**
 * Gruppen-Entwicklung (Vorschau): dieselben Gruppen wie auf /verbindungen (Louvain, Standard-Einstellungen,
 * Daten „CraftAttack“), aber je Woche einzeln berechnet. Gruppen zweier Wochen gelten als dieselbe „Linie“, wenn
 * sie sich die meisten Mitglieder teilen (mindestens 30 % Überlappung); so behält eine Gruppe ihre Farbe.
 */

export interface FlowGroup {
  /** Linie über die Wochen (Farbe) */
  line: number;
  color: string;
  leader: string;
  members: string[];
}
export interface FlowWeek {
  from: string;
  to: string;
  groups: FlowGroup[];
}
export interface GroupFlow {
  weeks: FlowWeek[];
  at: number;
}

const DAYS_PER_STEP = 7;
const cache = processShared("preview/groupFlow", () => ({ at: -1, value: null as GroupFlow | null }));

export async function getGroupFlow(): Promise<GroupFlow> {
  const [{ nodes }, { daily, at }] = await Promise.all([getDailyNetwork(), getDailyNetwork("einer")]);
  if (cache.at === at && cache.value) return cache.value;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const s = SETTINGS_DEFAULTS;
  const weeks: FlowWeek[] = [];
  let lines = 0;
  let prev: FlowGroup[] = [];
  for (let a = 0; a < daily.days.length; a += DAYS_PER_STEP) {
    const b = Math.min(daily.days.length - 1, a + DAYS_PER_STEP - 1);
    // Letzte angebrochene Woche nur mit mindestens 3 Tagen
    if (b - a < 2 && weeks.length) break;
    const edges = filterEdges(sumDays(daily, a, b), byId, s);
    if (edges.length === 0) continue;
    const analysis = analyzeGroups(edges, s.weights, resolutionForCount(edges, s.weights, s.count));
    const taken = new Set<number>();
    const groups = analysis.groups
      .filter((g) => g.members.length >= 2)
      .map((g) => {
        const ids = g.members.map((m) => m.id);
        const set = new Set(ids);
        // Vorgänger mit der größten Überlappung (Jaccard)
        let best: FlowGroup | null = null;
        let bestJ = 0.3;
        for (const p of prev) {
          if (taken.has(p.line)) continue;
          const inter = p.members.filter((m) => set.has(m)).length;
          const j = inter / (p.members.length + ids.length - inter);
          if (j >= bestJ) {
            best = p;
            bestJ = j;
          }
        }
        const line = best ? best.line : lines++;
        taken.add(line);
        return { line, color: GROUP_COLORS[line % GROUP_COLORS.length], leader: g.leader, members: ids };
      });
    weeks.push({ from: daily.days[a], to: daily.days[b], groups });
    prev = groups;
  }
  const value = { weeks, at };
  cache.at = at;
  cache.value = value;
  return value;
}
