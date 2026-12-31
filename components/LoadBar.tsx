"use client";

import { useEffect } from "react";

/**
 * Ladeanzeige an Stellen, wo gewartet wird: schaltet den Balken oben am Rand ein (components/layout/NavProgress.tsx),
 * solange die Stelle zu sehen ist – keine eigene Anzeige auf der Seite. `label` nur für Screenreader.
 */
let count = 0;
const listeners = new Set<(n: number) => void>();
export const subscribeLoading = (f: (n: number) => void) => {
  listeners.add(f);
  f(count);
  return () => void listeners.delete(f);
};
const bump = (d: number) => {
  count = Math.max(0, count + d);
  for (const f of listeners) f(count);
};

export function LoadBar({ label = "Lädt" }: { label?: string; small?: boolean; className?: string }) {
  useEffect(() => {
    bump(1);
    return () => bump(-1);
  }, []);
  return (
    <span className="sr-only" role="status">
      {label} …
    </span>
  );
}
