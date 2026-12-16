import Link from "next/link";
import { ChartGantt, Map as MapIcon, MessageSquare, Users } from "lucide-react";
import { dayDmFmt } from "@/lib/ui/dateFormats";

/**
 * Derselbe Tag (und dieselben Spieler) auf den passenden Seiten: Zeitstrahl, Weltkarte, Ingame-Chat, Treffpunkt.
 * Die aufrufende Seite wählt, welche passen – sich selbst lässt sie weg, und Seiten ohne Daten für den Tag auch.
 */
export type DayLinkKind = "zeitstrahl" | "weltkarte" | "chat" | "treffpunkt";

const KINDS: Record<DayLinkKind, { label: string; title: string; Icon: typeof MapIcon }> = {
  zeitstrahl: { label: "Zeitstrahl", title: "Wer wann online und live war", Icon: ChartGantt },
  weltkarte: { label: "Karte", title: "Wo gespielt wurde", Icon: MapIcon },
  chat: { label: "Chat", title: "Ingame-Chat", Icon: MessageSquare },
  treffpunkt: { label: "Treffpunkt", title: "Was sich Spieler im Twitch-Chat geschrieben haben", Icon: Users },
};

/** Adresse einer Seite für einen Tag (YYYY-MM-DD, Berlin) und Spieler; `at` = Blockkoordinaten für die Weltkarte */
export function dayHref(kind: DayLinkKind, day: string, players: string[] = [], at?: { x: number; z: number; dim?: number }): string {
  const q = new URLSearchParams({ tag: day });
  if (kind === "chat" && players.length) q.set("spieler", players.join(","));
  else if (players[0]) q.set("spieler", players[0]);
  if (kind === "weltkarte" && at) {
    q.set("x", String(at.x));
    q.set("z", String(at.z));
    if (at.dim) q.set("dim", String(at.dim));
  }
  const path = { zeitstrahl: "/zeitstrahl", weltkarte: "/weltkarte", chat: "/ingame-chat", treffpunkt: "/treffpunkt" }[kind];
  return `${path}?${q}${kind === "chat" ? "#chat" : ""}`;
}

export function DayLinks({ day, players = [], kinds, at, labels = true }: { day: string; players?: string[]; kinds: DayLinkKind[]; at?: { x: number; z: number; dim?: number }; labels?: boolean }) {
  const when = dayDmFmt.format(new Date(`${day}T12:00:00Z`));
  return (
    <span className="day-links">
      {kinds.map((k) => {
        const { label, title, Icon } = KINDS[k];
        return (
          <Link key={k} href={dayHref(k, day, players, at)} prefetch={false} title={`${title} am ${when}`} aria-label={labels ? undefined : `${label} am ${when}`}>
            <Icon size={14} aria-hidden />
            {labels && <span>{label}</span>}
          </Link>
        );
      })}
    </span>
  );
}
