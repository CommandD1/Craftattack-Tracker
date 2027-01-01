import type { ComponentType, SVGProps } from "react";
import {
  Award, ChartColumn, ChartLine, CircleHelp, Clapperboard, Eye, Film, Footprints, GanttChart, Group, Headphones, Heart, History, ListOrdered,
  Map, MapPin, MessageCircle, MessagesSquare, Network, PartyPopper, Play, Radio, Scale, Shapes, Skull, Sparkles, Sun, Swords, Tag, TrendingUp,
  Trophy, Tv, Users, UsersRound,
} from "lucide-react";
import { HUBS, hubOf } from "@/lib/ui/hubs";

/** Symbole der Seiten (Name in lib/ui/hubs.ts → lucide). Überall gleich: Menü, Reiter, Suche, Seitenkopf */
export const PAGE_ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  Award, ChartColumn, ChartLine, CircleHelp, Clapperboard, Eye, Film, Footprints, GanttChart, Group, Headphones, Heart, History, ListOrdered,
  Map, MapPin, MessageCircle, MessagesSquare, Network, PartyPopper, Play, Radio, Scale, Shapes, Skull, Sparkles, Sun, Swords, Tag, TrendingUp,
  Trophy, Tv, Users, UsersRound,
};

const BY_HREF = new globalThis.Map(HUBS.flatMap((h) => h.tabs.map((t) => [t.href, t.icon] as const)));

/** Symbol einer Seite: über `href` (genau der Reiter) oder `path` (beliebige Adresse, z. B. Unterseite) oder `name` */
export function PageIcon({ href, path, name, size = 16, className = "picon" }: { href?: string; path?: string; name?: string; size?: number; className?: string }) {
  const n = name ?? (href ? BY_HREF.get(href) : path ? hubOf(path)?.tab.icon : undefined);
  const I = n ? PAGE_ICONS[n] : undefined;
  if (!I) return null;
  return <I className={className} width={size} height={size} aria-hidden="true" />;
}
