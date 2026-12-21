import Link from "next/link";
import type { ReactNode } from "react";
import { playerHref } from "@/lib/ui/playerHref";
import { BoardValLink } from "./BoardValLink";
import { Head } from "./Head";
import { Icon } from "./Icons";

/** Bestenliste als Karte: Symbol, Titel (mit `href` als Link zur ganzen Liste), Untertitel und Plätze */
export function Board({ id, tone, icon, title, name, href, sub, full, empty, children }: {
  id: string;
  tone?: string;
  icon: keyof typeof Icon;
  title: ReactNode;
  /** Titel als Text für den Hinweis am Link */
  name?: string;
  href?: string;
  sub: string;
  /** Ganze Liste auf /bestenlisten statt Top 10 */
  full?: boolean;
  /** Text, solange es keine Plätze gibt */
  empty: ReactNode;
  children: ReactNode[];
}) {
  const IconCmp = Icon[icon] ?? Icon.trophy;
  const H = full ? "h2" : "h3";
  return (
    <section className={full ? "box st-board bl-main" : "box st-board"} data-tone={tone} aria-labelledby={id}>
      <header className="st-board__head">
        <span className="st-board__icon">
          <IconCmp aria-hidden="true" />
        </span>
        <div>
          <H className="t-3" id={id}>
            {href ? (
              <Link className="st-board__titlelink" href={href} title={`Ganze Liste „${name ?? title}“ öffnen`}>
                {title} <span aria-hidden="true">↗</span>
              </Link>
            ) : (
              title
            )}
          </H>
          <p className="st-board__sub">{sub}</p>
        </div>
      </header>
      <ol className={full ? "st-board__list st-board__list--full" : "st-board__list"}>{children.length ? children : <li className="st-board__note">{empty}</li>}</ol>
    </section>
  );
}

/** Kleines Graphen-Symbol hinter dem Wert: zeigt, dass der Wert zum Verlauf im Graphen führt */
function GraphMark() {
  return <Icon.chart className="st-board__gmark" width={14} height={14} aria-hidden="true" />;
}

/**
 * Ein Platz: Zeile führt zum Profil, der Wert mit `graph` in den Graphen. Wert und Pfeil (`move`) liegen als eigene
 * Links über der Zeile, darin stehen nur Platzhalter.
 */
export function BoardPlace({ rank, player, value, valueLink, graph, meta, full, gap = !!graph, move, sel }: {
  rank: number;
  player: { id: string; uuid?: string; name: string; online?: boolean };
  value: ReactNode;
  /** Anderer Inhalt im Link zum Graphen, sonst `value` */
  valueLink?: ReactNode;
  graph?: string | null;
  meta?: ReactNode;
  full?: boolean;
  /** Platz für den Pfeil freihalten */
  gap?: boolean;
  move?: ReactNode;
  /** Gewählter Spieler (Auswahl auf /bestenlisten): Zeile hervorheben */
  sel?: boolean;
}) {
  return (
    <li className={sel ? "is-sel" : undefined}>
      <Link className={full ? "st-board__row st-board__row--full" : "st-board__row"} href={playerHref(player.id)}>
        <span className="st-board__rank num">{rank}</span>
        <Head id={player.id} uuid={player.uuid} name={player.name} decorative />
        <span className="st-board__name">
          {player.name}
          {full && player.online && <span className="dot" style={{ display: "inline-block", marginLeft: 8, verticalAlign: "middle" }} title="online" />}
        </span>
        {full && <span className="st-board__meta">{meta}</span>}
        <span className="st-board__val num" data-linked={graph ? true : undefined} aria-hidden={graph ? true : undefined}>
          {value}
          {graph && <GraphMark />}
        </span>
        {gap && <span className="st-board__mv" aria-hidden="true" />}
      </Link>
      {graph && (
        <BoardValLink href={graph} name={player.name}>
          {valueLink ?? value}
          <GraphMark />
        </BoardValLink>
      )}
      {move}
    </li>
  );
}
