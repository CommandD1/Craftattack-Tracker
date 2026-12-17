import "server-only";
import { getDailyNetwork } from "../community/connections";
import { sumDays } from "../community/dailyNetwork";
import { filterEdges } from "../community/explorerFilter";
import { analyzeGroups, resolutionForCount, type Role } from "../community/groups";
import { SETTINGS_DEFAULTS } from "../community/communitySettings";
import { weigh, type LinkKind } from "../community/connectionWeights";
import { processShared } from "../core/processShared";

/**
 * 3D-Netz (Vorschau): dieselben Verbindungen und Gruppen wie auf /verbindungen mit Standard-Einstellungen
 * (Daten „CraftAttack“, ganze Season). Die Anordnung rechnet der Browser.
 */

export interface Net3dNode {
  id: string;
  name: string;
  uuid: string;
  /** Gruppen-Index oder -1 */
  g: number;
  role: Role | null;
}
export interface Net3dGroup {
  color: string;
  leader: string;
  size: number;
}
export interface Net3d {
  nodes: Net3dNode[];
  groups: Net3dGroup[];
  /** [Index a, Index b, Stärke, stärkste Art] */
  edges: [number, number, number, LinkKind][];
  at: number;
}

const cache = processShared("preview/net3d", () => ({ at: -1, value: null as Net3d | null }));

export async function getNet3d(): Promise<Net3d> {
  const { nodes, daily, at } = await getDailyNetwork("einer");
  if (cache.at === at && cache.value) return cache.value;
  const s = SETTINGS_DEFAULTS;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = filterEdges(sumDays(daily, 0, daily.days.length - 1), byId, s);
  const analysis = analyzeGroups(edges, s.weights, resolutionForCount(edges, s.weights, s.count));
  const used = new Set(edges.flatMap((e) => [e.a, e.b]));
  const list = nodes.filter((n) => used.has(n.id));
  const ix = new Map(list.map((n, i) => [n.id, i]));
  const role = new Map(analysis.groups.flatMap((g) => g.members.map((m) => [m.id, m.role] as const)));
  const value: Net3d = {
    nodes: list.map((n) => ({ id: n.id, name: n.name, uuid: n.uuid, g: analysis.groupOf.get(n.id) ?? -1, role: role.get(n.id) ?? null })),
    groups: analysis.groups.map((g) => ({ color: g.color, leader: byId.get(g.leader)?.name ?? g.leader, size: g.members.length })),
    edges: edges
      .map((e) => {
        const { weight, kind } = weigh(e, s.weights);
        return [ix.get(e.a)!, ix.get(e.b)!, Math.round(weight * 100) / 100, kind] as [number, number, number, LinkKind];
      })
      .filter((e) => e[2] > 0)
      .sort((a, b) => b[2] - a[2]),
    at,
  };
  cache.at = at;
  cache.value = value;
  return value;
}
