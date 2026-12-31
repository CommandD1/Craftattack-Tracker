"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { subscribeLoading } from "@/components/LoadBar";

/**
 * Ladebalken oben auf jeder Seite: startet sofort beim Klick auf einen internen Link und endet, sobald die neue
 * Adresse da ist. So sieht man nach jedem Klick, dass etwas passiert, auch wenn die Seite noch rechnet.
 * Dazu läuft er, solange irgendwo auf der Seite ein <LoadBar> steht (Ebene, Diagramm, Chat … lädt).
 */
export function NavProgress() {
  const path = usePathname();
  const sp = useSearchParams();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(0);
  useEffect(() => subscribeLoading(setBusy), []);
  const url = `${path}?${sp.toString()}`;
  const [seen, setSeen] = useState(url);
  // Adresse gewechselt: fertig (Zustand beim Rendern angleichen statt im Effekt)
  if (seen !== url) {
    setSeen(url);
    setOn(false);
  }
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || a.target === "_blank" || a.hasAttribute("download")) return;
      const to = new URL(a.href, location.href);
      if (to.origin !== location.origin || /^\/(api|weltkarte\/(kachel|decke))\//.test(to.pathname)) return;
      // nur Sprung innerhalb der Seite
      if (to.pathname === location.pathname && to.search === location.search) return;
      setOn(true);
    };
    const onPop = () => setOn(true);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop);
    };
  }, []);
  // Notbremse: nie länger als 20 s
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setOn(false), 20_000);
    return () => clearTimeout(t);
  }, [on]);
  return <div className="navprog" data-on={on || busy > 0 || undefined} aria-hidden="true" />;
}
