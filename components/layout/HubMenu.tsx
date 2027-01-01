import Link from "next/link";
import type { Hub } from "@/lib/ui/hubs";
import { PageIcon } from "@/components/PageIcon";

/**
 * Menü beim Überfahren eines Bereichs (nur mit Maus, ab Tablet-Breite): alle Seiten des Bereichs als Kacheln mit
 * Symbol und Stichwort – auch die unter „Mehr“. Reines CSS (:hover/:focus-within), kein Zustand.
 */
export function HubMenu({ hub }: { hub: Hub }) {
  return (
    <div className="hubmenu" data-src={hub.src}>
      <ul className="hubmenu__grid">
        {hub.tabs.map((t) => {
          return (
            <li key={t.href}>
              <Link href={t.href} prefetch={false} className="hubmenu__tile">
                <PageIcon name={t.icon} size={18} className="hubmenu__ic" />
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
