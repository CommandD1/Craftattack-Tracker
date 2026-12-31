import Link from "next/link";
import type { ComponentType, SVGProps } from "react";
import {
  Award, ChartColumn, ChartLine, CircleHelp, Clapperboard, Eye, Film, Footprints, GanttChart, Group, Headphones, Heart, History, ListOrdered,
  Map, MapPin, MessageCircle, MessagesSquare, Network, PartyPopper, Play, Radio, Scale, Shapes, Skull, Sparkles, Sun, Swords, Tag, TrendingUp,
  Trophy, Tv, Users, UsersRound,
} from "lucide-react";
import type { Hub } from "@/lib/ui/hubs";

export const HUB_ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  Award, ChartColumn, ChartLine, CircleHelp, Clapperboard, Eye, Film, Footprints, GanttChart, Group, Headphones, Heart, History, ListOrdered,
  Map, MapPin, MessageCircle, MessagesSquare, Network, PartyPopper, Play, Radio, Scale, Shapes, Skull, Sparkles, Sun, Swords, Tag, TrendingUp,
  Trophy, Tv, Users, UsersRound,
};

/**
 * Menü beim Überfahren eines Bereichs (nur mit Maus, ab Tablet-Breite): alle Seiten des Bereichs als Kacheln mit
 * Symbol und Stichwort – auch die unter „Mehr“. Reines CSS (:hover/:focus-within), kein Zustand.
 */
export function HubMenu({ hub }: { hub: Hub }) {
  return (
    <div className="hubmenu" data-src={hub.src}>
      <ul className="hubmenu__grid">
        {hub.tabs.map((t) => {
          const I = t.icon ? HUB_ICONS[t.icon] : undefined;
          return (
            <li key={t.href}>
              <Link href={t.href} prefetch={false} className="hubmenu__tile">
                {I && <I className="hubmenu__ic" aria-hidden="true" width={18} height={18} />}
                <span className="hubmenu__label">{t.label}</span>
                {t.hint && <span className="hubmenu__hint">{t.hint}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
