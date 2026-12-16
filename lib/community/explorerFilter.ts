/**
 * Filter der Verbindungen-Seite (Mindestwerte je Art, wer gezeigt wird, Mindeststärke, gegenseitig) und die
 * Gruppen-Auflösung für die ganze Staffel. Ohne `server-only`: der Server rechnet damit die Auflösung für die
 * Standard-Einstellungen vor (bis zu 18 Louvain-Läufe), der Browser alles andere.
 */
import { applyMins, weigh, type LinkCounts } from "./connectionWeights";
import { resolutionForCount } from "./groups";
import { isMutual } from "./network";
import { sumDays, type DailyNetwork } from "./dailyNetwork";
import type { CommunitySettings } from "./communitySettings";

type NodeLike = { online: boolean; live: boolean };

export function filterEdges(all: LinkCounts[], byId: Map<string, NodeLike>, s: CommunitySettings): LinkCounts[] {
  const visible = (id: string) => {
    const n = byId.get(id);
    return !!n && (s.show === "alle" || (s.show === "online" ? n.online : n.live));
  };
  return all
    .map((e) => applyMins(e, s.mins))
    .filter((e) => {
      if (!visible(e.a) || !visible(e.b)) return false;
      const w = weigh(e, s.weights).weight;
      return w > 0 && w >= s.min && (!s.mutual || isMutual(e, s.weights));
    });
}

/** Gruppen-Auflösung für die ganze Staffel mit diesen Einstellungen (1 ohne Gruppen) */
export function seasonResolution(nodes: (NodeLike & { id: string })[], daily: DailyNetwork, s: CommunitySettings): number {
  const last = daily.days.length - 1;
  if (!s.groups || last < 0) return 1;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return resolutionForCount(filterEdges(sumDays(daily, 0, last), byId, s), s.weights, s.count);
}
