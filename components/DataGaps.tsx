"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { BASE_PATH } from "@/lib/core/estimateMode";
import { dayTimeFmt, isoDayFmt, timeFmt } from "@/lib/ui/dateFormats";
import type { DataGap } from "@/lib/ui/dataGaps";

/**
 * Datenlücken in Diagrammen: Die Linie läuft gestrichelt vom letzten zum nächsten Messwert, der Tooltip nennt den
 * Grund. Die Lücken lädt das erste Diagramm einer Seite, alle weiteren teilen sich die Antwort.
 */
const TTL_MS = 5 * 60_000;
let shared: { at: number; gaps: Promise<DataGap[]> } | null = null;

function loadGaps(): Promise<DataGap[]> {
  if (!shared || Date.now() - shared.at > TTL_MS) {
    const gaps = fetch(`${BASE_PATH}/api/luecken`)
      .then((r) => (r.ok ? (r.json() as Promise<{ gaps: [number, number][] }>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => d.gaps.map(([from, to]) => ({ from, to })))
      .catch(() => {
        shared = null;
        return [];
      });
    shared = { at: Date.now(), gaps };
  }
  return shared.gaps;
}

const NONE: DataGap[] = [];

/** `on` = false: Der Verlauf stammt nicht vom Tracker (z. B. YouTube, Abos), dort gibt es diese Lücken nicht */
export function useDataGaps(on = true): DataGap[] {
  const [gaps, setGaps] = useState<DataGap[]>(NONE);
  useEffect(() => {
    if (!on) return;
    let off = false;
    void loadGaps().then((g) => {
      if (!off && g.length) setGaps(g);
    });
    return () => {
      off = true;
    };
  }, [on]);
  return on ? gaps : NONE;
}

/** Lücken im Ausschnitt [t0, t1], die im Bild breit genug sind, mit ihren echten Grenzen für den Tooltip (`min` in Einheiten der viewBox) */
export const visibleGaps = (gaps: DataGap[], x: (t: number) => number, t0: number, t1: number, min = 3) =>
  gaps.filter((g) => {
    const a = Math.max(t0, g.from);
    const b = Math.min(t1, g.to);
    return b > a && x(b) - x(a) >= min;
  });

/**
 * Zeichnet die Linien (`children`) außerhalb der Lücken durchgezogen, darin gestrichelt. Die Linien müssen dafür über
 * die Lücke hinweg verbunden sein. `area` (Fläche unter der Linie) bleibt in Lücken weg.
 */
export function GapLines({ gaps, x, width, height, area, children }: { gaps: DataGap[]; x: (t: number) => number; width: number; height: number; area?: ReactNode; children: ReactNode }) {
  const id = useId();
  if (!gaps.length)
    return (
      <>
        {area}
        {children}
      </>
    );
  // Ränder großzügig, damit Linienstärke und Punkte am Rand nicht abgeschnitten werden
  const PAD = 20;
  const rect = (a: number, b: number) => <rect key={a} x={a} y={-PAD} width={Math.max(0, b - a)} height={height + 2 * PAD} />;
  const inside = gaps.map((g) => [x(g.from), x(g.to)] as const);
  const starts = [-PAD, ...inside.map(([, b]) => b)];
  const ends = [...inside.map(([a]) => a), width + PAD];
  return (
    <>
      <defs>
        <clipPath id={`${id}-da`}>{starts.map((a, i) => rect(a, ends[i]))}</clipPath>
        <clipPath id={`${id}-weg`}>{inside.map(([a, b]) => rect(a, b))}</clipPath>
      </defs>
      <g clipPath={`url(#${id}-da)`}>
        {area}
        {children}
      </g>
      <g clipPath={`url(#${id}-weg)`} className="gap-lines">
        {children}
      </g>
    </>
  );
}

/** Erklärung im Tooltip, wenn der Zeiger in einer Lücke steht */
export function GapTip({ gap }: { gap: DataGap | null }) {
  if (!gap) return null;
  const sameDay = isoDayFmt.format(gap.from) === isoDayFmt.format(gap.to);
  return (
    <span className="gap-tip">
      <b>
        <i aria-hidden="true" /> Datenlücke {sameDay ? `${timeFmt.format(gap.from)}–${timeFmt.format(gap.to)} Uhr` : `${dayTimeFmt.format(gap.from)} – ${dayTimeFmt.format(gap.to)}`}
      </b>
      <span>Tracker ohne Daten. Gestrichelt = nicht gemessen.</span>
    </span>
  );
}
