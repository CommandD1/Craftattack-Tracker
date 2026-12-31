import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { LinkPending } from "@/components/LinkPending";
import { SOURCES, type SourceKey } from "@/lib/ui/sources";

/**
 * Kopfzeile eines Quellen-Abschnitts auf der Spielerseite: farbiger Streifen, Symbol, Titel, ein Satz, was darunter
 * steht, und Links auf die Seiten mit allen Daten dieser Quelle. Anker: `#quelle-<key>`.
 */
export function SourceBand({ src, title, kinds, links }: { src: SourceKey | "chronik"; title?: string; kinds: { icon: LucideIcon; label: string; hint?: string }[]; links: { href: string; label: string }[] }) {
  const s = src === "chronik" ? { label: "Chronik", icon: "clock" as const } : SOURCES[src];
  const IconCmp = Icon[s.icon];
  return (
    <section className="block src-band" data-src={src} id={`quelle-${src}`} aria-labelledby={`quelle-${src}-h`}>
      <div className="wrap src-band__in">
        <span className="src-band__icon" aria-hidden="true">
          <IconCmp width={28} height={28} />
        </span>
        <div className="src-band__text">
          <h2 className="t-2" id={`quelle-${src}-h`}>
            {title ?? s.label}
          </h2>
          <ul className="lead-kinds" aria-label="Inhalt">
            {kinds.map((k) => (
              <li key={k.label} title={k.hint}>
                <k.icon size={16} aria-hidden /> {k.label}
              </li>
            ))}
          </ul>
        </div>
        {links.length > 0 && (
          <nav className="src-band__links" aria-label={`Mehr zu ${title ?? s.label}`}>
            {links.map((l) => (
              <Link key={l.href} className="btn btn--small" data-tone="white" href={l.href}>
                {l.label} →
              </Link>
            ))}
          </nav>
        )}
      </div>
    </section>
  );
}

/** Eine Kachel der Quellen-Übersicht im Kopf: springt zum Abschnitt der Quelle */
export function SourceTile({ src, value, unit, sub, empty, current }: { src: SourceKey; value: string; unit?: string; sub: string; empty?: boolean; current?: boolean }) {
  const s = SOURCES[src];
  const IconCmp = Icon[s.icon];
  return (
    <Link className="box src-tile" data-src={src} data-empty={empty ? "" : undefined} href={`?teil=${src}#reiter`} aria-current={current ? "page" : undefined} scroll={false}>
      <span className="src-tile__label">
        <IconCmp width={16} height={16} aria-hidden="true" /> <LinkPending>{s.label}</LinkPending>
      </span>
      <strong className="num src-tile__val">
        {value}
        {unit && <span className="unit"> {unit}</span>}
      </strong>
      <small className="src-tile__sub">{sub}</small>
    </Link>
  );
}

export const TEILE = [
  { key: "uebersicht", label: "Übersicht" },
  { key: "server", label: "Server" },
  { key: "twitch", label: "Twitch" },
  { key: "youtube", label: "YouTube" },
  { key: "community", label: "Community" },
  { key: "chronik", label: "Chronik" },
] as const;
export type Teil = (typeof TEILE)[number]["key"];
export const teilOf = (v: string | string[] | undefined): Teil => (TEILE.find((t) => t.key === v)?.key ?? "uebersicht");

/** Reiter des Profils (?teil=…); Anker #reiter hält die Stelle beim Wechsel */
export function ProfileTabs({ teil }: { teil: Teil }) {
  return (
    <nav className="subnav pf-tabs" id="reiter" aria-label="Teile des Profils">
      <ul className="subnav__in">
        {TEILE.map((t) => (
          <li key={t.key}>
            <Link href={t.key === "uebersicht" ? "?#reiter" : `?teil=${t.key}#reiter`} scroll={false} aria-current={t.key === teil ? "page" : undefined}>
              <LinkPending>{t.label}</LinkPending>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
