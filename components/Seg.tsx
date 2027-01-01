import Link from "next/link";
import type { ReactNode } from "react";

interface Item<K> {
  key: K;
  label: ReactNode;
  hint?: string;
}

/**
 * Beschriftung vor einem Umschalter („Zeitraum [1 Std | 6 Std …]“), überall gleich: Ereignisse, Bestenlisten, Graph,
 * Profil, Karten. Regel: eine Wahl aus mehreren (Zeitraum, Daten, Ansicht, Sortieren) = Umschalter mit Beschriftung;
 * Kategorien mit Anzahl = Chips (`.filters` / `.tag`).
 */
export function SegCaption({ caption, title, children }: { caption?: string; title?: string; children: ReactNode }) {
  if (!caption) return children;
  return (
    <span className="seg-cap">
      <span className="seg-cap__label" title={title}>
        {caption}
      </span>
      {children}
    </span>
  );
}

/** Umschalter aus Knöpfen (eine Wahl aktiv); `caption` = sichtbare Beschriftung davor */
export function Seg<K extends string>({ label, caption, title, items, value, onPick }: { label: string; caption?: string; title?: string; items: readonly Item<K>[]; value: K; onPick: (k: K) => void }) {
  return (
    <SegCaption caption={caption}>
      <div className="gb__seg" role="group" aria-label={label} title={title}>
        {items.map((i) => (
          <button key={i.key} type="button" aria-pressed={value === i.key} title={i.hint || undefined} onClick={() => onPick(i.key)}>
            {i.label}
          </button>
        ))}
      </div>
    </SegCaption>
  );
}

/** Umschalter aus Links: die Wahl steht in der Adresse. `caption` = sichtbare Beschriftung davor */
export function SegLinks<K extends string>({
  label,
  caption,
  className,
  items,
  value,
  href,
  scroll,
  replace,
}: {
  label: string;
  caption?: string;
  className?: string;
  items: readonly Item<K>[];
  value: K;
  href: (k: K) => string;
  scroll?: boolean;
  replace?: boolean;
}) {
  return (
    <SegCaption caption={caption}>
      <span className={className ? `gb__seg ${className}` : "gb__seg"} role="group" aria-label={label}>
        {items.map((i) => (
          <Link key={i.key} href={href(i.key)} aria-current={value === i.key ? "true" : undefined} title={i.hint} scroll={scroll} replace={replace}>
            {i.label}
          </Link>
        ))}
      </span>
    </SegCaption>
  );
}
