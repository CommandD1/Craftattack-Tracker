"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Inhalt weiter unten erst aufbauen, wenn er in die Nähe des Bildschirms kommt (800 px vorher). Bis dahin steht ein
 * leerer Platzhalter mit ungefährer Höhe – die Seite ist schneller bedienbar, weil der Browser anfangs weniger baut.
 * Spart nur DOM, keine Daten: Server-Inhalt darin wird trotzdem gerendert und mitgeschickt.
 * Sprunglinks (#…) bauen sofort alles auf und springen danach zum Ziel. Im Raster nimmt der Platzhalter die volle Breite.
 */
export function Defer({ height = 600, children }: { height?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || on) return;
    // Sprungziel in der Adresse: sofort aufbauen (asynchron, nicht im Effekt selbst)
    if (location.hash) {
      const t = setTimeout(() => setOn(true), 0);
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setOn(true), { rootMargin: "800px 0px" });
    io.observe(el);
    const onHash = () => setOn(true);
    window.addEventListener("hashchange", onHash);
    return () => {
      io.disconnect();
      window.removeEventListener("hashchange", onHash);
    };
  }, [on]);
  // Nach dem Aufbauen zum Sprungziel, falls es erst jetzt existiert
  useEffect(() => {
    if (!on || !location.hash) return;
    const t = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (t) t.scrollIntoView();
  }, [on]);
  if (on) return <>{children}</>;
  return <div ref={ref} className="defer" style={{ minHeight: height }} aria-busy="true" />;
}
