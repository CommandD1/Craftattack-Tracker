"use client";

import { timeFmt } from "@/lib/ui/dateFormats";
import { useEffect, useState } from "react";


function rel(ms: number) {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "gerade eben";
  if (min < 60) return `vor ${min} Min.`;
  return `um ${timeFmt.format(Date.now() - ms)}`;
}

/**
 * Wie alt die angezeigten Daten sind („Stand: vor 3 Min.“), läuft im Browser mit. Seiten kommen aus einem kurzen
 * Zwischenspeicher, teure Auswertungen werden nur alle paar Minuten neu berechnet; das soll man sehen können.
 */
export function DataAge({ at, prefix = "Stand", hint }: { at: number; prefix?: string; hint?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, []);
  // Vor dem Hydrieren die Uhrzeit (gleich auf Server und Browser), danach relativ
  const text = now === null ? timeFmt.format(at) : rel(Math.max(0, now - at));
  return (
    <span className="data-age" title={`${prefix}: ${timeFmt.format(at)} Uhr${hint ? ` · ${hint}` : ""}`}>
      <span className="data-age__pre">{prefix}: </span>
      <time dateTime={new Date(at).toISOString()}>{text}</time>
    </span>
  );
}
