"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CA_FILTER_PAGES, HUBS, hubOf } from "@/lib/ui/hubs";
import { LinkPending } from "@/components/LinkPending";
import { HubMenu } from "@/components/layout/HubMenu";
import { PageIcon } from "@/components/PageIcon";

function List({ path }: { path: string | null }) {
  const current = hubOf(path);
  return (
    <ul className="nav">
      {HUBS.map((h) => (
        <li key={h.key} className="nav__hub">
          <Link href={h.tabs[0].href} data-src={h.src} aria-current={current?.hub.key === h.key ? "page" : undefined}>
            <LinkPending>{h.label}</LinkPending>
          </Link>
          {h.tabs.length > 1 && <HubMenu hub={h} />}
        </li>
      ))}
    </ul>
  );
}

/** `static` rendert die Liste ohne aktiven Zustand (Suspense-Fallback fürs Prerendering). */
export function NavLinks({ static: isStatic = false }: { static?: boolean }) {
  if (isStatic) return <List path={null} />;
  return <ActiveList />;
}

function ActiveList() {
  const path = usePathname();
  return <List path={path} />;
}

/** Reiter des aktuellen Bereichs (nur, wenn er mehr als einen hat) */
export function HubTabs() {
  const path = usePathname();
  const sp = useSearchParams();
  const current = hubOf(path);
  const list = useRef<HTMLUListElement>(null);
  // Auf dem Handy laufen die Reiter seitlich: aktiven Reiter ins Bild rücken, Ränder ausblenden, wenn es weitergeht
  const [more, setMore] = useState("");
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const check = () => setMore([el.scrollLeft > 4 ? "l" : "", el.scrollLeft + el.clientWidth < el.scrollWidth - 4 ? "r" : ""].filter(Boolean).join(" "));
    const center = () => {
      const active = el.querySelector<HTMLElement>('[aria-current="page"]');
      if (active && el.scrollWidth > el.clientWidth) {
        const a = active.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        el.scrollLeft += a.left - box.left - (box.width - a.width) / 2;
      }
      check();
    };
    center();
    // Die Schrift lädt nach und macht die Reiter breiter: bei jeder Größenänderung neu ausrichten
    const ro = new ResizeObserver(center);
    for (const li of el.children) ro.observe(li);
    ro.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", check);
    };
  }, [path]);
  if (!current || current.hub.tabs.length < 2) return <span />;
  // Die Auswahl „CraftAttack / Alles“ (?ca=) bleibt beim Wechsel zwischen den Seiten, die sie kennen
  const ca = CA_FILTER_PAGES.includes(current.tab.href) ? sp.get("ca") : null;
  const keep = (href: string) => (CA_FILTER_PAGES.includes(href) && (ca === "alle" || ca === "beide") ? `?ca=${ca}` : "");
  const shown = current.hub.tabs.filter((t) => !t.extra || t.href === current.tab.href);
  const extra = current.hub.tabs.filter((t) => t.extra && t.href !== current.tab.href);
  return (
    <nav className="subnav" data-src={current.hub.src} aria-label={current.hub.label} data-more={more || undefined}>
      <ul className="subnav__in" ref={list}>
        {shown.map((t) => (
          <li key={t.href}>
            <Link href={t.href + keep(t.href)} aria-current={t.href === current.tab.href ? "page" : undefined}>
              <PageIcon href={t.href} size={14} />
              <LinkPending>{t.label}</LinkPending>
            </Link>
          </li>
        ))}
        {extra.length > 0 && (
          <li className="subnav__more">
            <details key={path}>
              <summary>Mehr</summary>
              <ul>
                {extra.map((t) => (
                  <li key={t.href}>
                    <Link href={t.href + keep(t.href)}>
                      <PageIcon href={t.href} size={14} />
                      <LinkPending>{t.label}</LinkPending>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        )}
      </ul>
    </nav>
  );
}
