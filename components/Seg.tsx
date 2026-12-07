import Link from "next/link";

interface Item<K> {
  key: K;
  label: string;
  hint?: string;
}

/** Umschalter aus Knöpfen (eine Wahl aktiv) */
export function Seg<K extends string>({ label, title, items, value, onPick }: { label: string; title?: string; items: readonly Item<K>[]; value: K; onPick: (k: K) => void }) {
  return (
    <div className="gb__seg" role="group" aria-label={label} title={title}>
      {items.map((i) => (
        <button key={i.key} type="button" aria-pressed={value === i.key} title={i.hint || undefined} onClick={() => onPick(i.key)}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

/** Umschalter aus Links: die Wahl steht in der Adresse. */
export function SegLinks<K extends string>({ label, className, items, value, href, scroll, replace }: { label: string; className?: string; items: readonly Item<K>[]; value: K; href: (k: K) => string; scroll?: boolean; replace?: boolean }) {
  return (
    <span className={className ? `gb__seg ${className}` : "gb__seg"} role="group" aria-label={label}>
      {items.map((i) => (
        <Link key={i.key} href={href(i.key)} aria-current={value === i.key ? "true" : undefined} title={i.hint} scroll={scroll} replace={replace}>
          {i.label}
        </Link>
      ))}
    </span>
  );
}
