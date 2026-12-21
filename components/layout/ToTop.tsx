"use client";

import { useEffect, useState } from "react";

/**
 * Knopf „nach oben“ unten rechts, sobald man mehr als zwei Bildschirme weit gescrollt hat (lange Seiten wie
 * /spieler sind auf dem Handy über 20 Bildschirme hoch). Ohne Animation bei „Bewegung reduzieren“.
 */
export function ToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let raf = 0;
    const check = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setShow(window.scrollY > window.innerHeight * 2));
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", check);
    };
  }, []);
  if (!show) return null;
  return (
    <button
      type="button"
      className="totop"
      aria-label="Nach oben"
      title="Nach oben"
      onClick={() => window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
    >
      <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" shapeRendering="crispEdges">
        <path d="M7 3h2v2h2v2h2v2h-4v4H7V9H3V7h2V5h2z" fill="currentColor" />
      </svg>
    </button>
  );
}
