"use client";

import { useSyncExternalStore } from "react";
import { videoHref } from "@/lib/youtube/youtubeFormat";

/** x, y, Format, Nummer des Creators in `names`, Video-ID, Titel, Länge und Aufrufe als Text */
export type Dot = [x: number, y: number, format: string, who: number, id: string, title: string, info: string];

const never = () => () => {};

/**
 * Punkte des Diagramms „Länge und Aufrufe“. Als Server-Markup standen die rund 1.800 Punkte doppelt in der Seite
 * (fast 600 KB). Jetzt kommen nur die Zahlen mit, gezeichnet wird im Browser.
 */
export function ScatterDots({ dots, names, mark }: { dots: Dot[]; names: string[]; mark: number }) {
  const ready = useSyncExternalStore(never, () => true, () => false);
  if (!ready) return null;
  return dots.map(([x, y, format, who, id, title, info]) => (
    <a key={id} href={videoHref(id)}>
      <circle className={`yt-dot yt-dot--${format}`} data-dim={mark >= 0 && who !== mark ? "" : undefined} cx={x} cy={y} r={who === mark ? 6 : 4}>
        <title>{`${names[who]}: ${title} · ${info}`}</title>
      </circle>
    </a>
  ));
}
