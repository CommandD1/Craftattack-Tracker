/** Filter der Verbindungen-Seite: Mindestwerte je Art, wer gezeigt wird, Mindeststärke, gegenseitig */
import { applyMins, weigh, type LinkCounts } from "./connectionWeights";
import { isMutual } from "./network";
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
