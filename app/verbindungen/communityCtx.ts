import type { GraphEdge, GraphNode } from "@/components/ConnectionGraph";
import type { LinkCounts, Weights } from "@/lib/community/connectionWeights";
import type { CommunitySettings } from "@/lib/community/communitySettings";
import type { GroupAnalysis } from "@/lib/community/groups";

/** Was alle Ansichten der Verbindungs-Seite gemeinsam bekommen: dieselben gefilterten Daten und Einstellungen */
export interface CommunityCtx {
  nodes: GraphNode[];
  byId: Map<string, GraphNode>;
  name: (id: string) => string;
  /** Verbindungen nach Zeitraum, Spieler-Filter, Mindeststärke und „gegenseitig“ */
  counts: LinkCounts[];
  /** Dieselben mit Punkten nach der Gewichtung */
  weighted: GraphEdge[];
  weights: Weights;
  analysis: GroupAnalysis;
  /** Gruppenfarbe je Spieler (CSS-Variable) */
  groupColor: (id: string) => string | null;
  s: CommunitySettings;
  set: (patch: Partial<CommunitySettings>) => void;
  /** Gewählter Spieler oder leer (allgemeine Ansicht) */
  focus: string;
  select: (id: string) => void;
  /** Kurz hervorgehobener Spieler (z. B. beim Überfahren einer Mitglieder-Zeile) */
  hover: string | null;
  setHover: (id: string | null) => void;
}
