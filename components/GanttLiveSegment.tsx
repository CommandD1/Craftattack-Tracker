"use client";

import { momentHref, momentHrefAt } from "@/lib/media/momentHref";

import { useState } from "react";
import type { CSSProperties, MouseEvent, PointerEvent } from "react";

/** Aufzeichnung eines Live-Balkens: Twitch-VOD oder (Ersatz bzw. nur auf YouTube gestreamt) YouTube-Livestream */
export interface LiveVod {
  kind: "twitch" | "youtube";
  id: string;
  /** Twitch-VOD gelöscht: der Link (/moment) öffnet den YouTube-Upload oder einen Clip in der Nähe */
  gone?: boolean;
}

interface Props {
  vod: LiveVod | null;
  /** Position in der Aufzeichnung am Balkenanfang (Sekunden) */
  startOffset: number | null;
  start: number;
  end: number;
  style: CSSProperties;
  edge?: string;
  tip: string;
  /** Stream lief auf YouTube (roter Balken) statt auf Twitch */
  youtube?: boolean;
  /** Eigene Klasse statt Live-Balken (z. B. Voicechat-Gruppe im Zeitstrahl), „tip“ wird angehängt */
  className?: string;
  /** Ohne bekanntes VOD: Spieler-ID für /moment (Live-Mitschnitt, YouTube-Upload, Clip) */
  player?: string;
}

function vodUrl(vod: LiveVod, offset: number) {
  const seconds = Math.max(0, Math.floor(offset));
  if (vod.kind === "youtube") return `https://www.youtube.com/watch?v=${encodeURIComponent(vod.id)}&t=${seconds}s`;
  return momentHref(vod.id, seconds);
}

export function GanttLiveSegment({ vod, startOffset, start, end, style, edge, tip, youtube, className, player }: Props) {
  const [cursorRatio, setCursorRatio] = useState<number | null>(null);
  const cls = className ? `${className} tip` : youtube ? "gantt__live gantt__live--youtube tip" : "gantt__live tip";
  const known = vod && startOffset !== null;
  if (!known && !player) {
    return <span className={cls} style={style} data-edge={edge} data-tip={tip} tabIndex={0} />;
  }

  const onYt = vod?.kind === "youtube";
  // Ohne VOD: Zeit seit Balkenanfang als Cursor, verlinkt über Spieler + Zeitpunkt
  const offsetAtRatio = (ratio: number) => (startOffset ?? 0) + ((end - start) / 1000) * ratio;
  const urlAt = (ratio: number) => (vod && startOffset !== null ? vodUrl(vod, offsetAtRatio(ratio)) : momentHrefAt(player!, start + (end - start) * ratio));
  const cursorOffset = cursorRatio === null ? null : offsetAtRatio(cursorRatio);
  const cursorTime = !known || cursorOffset === null ? null : new Date(cursorOffset * 1000).toISOString().slice(11, 19);
  const href = urlAt(cursorRatio ?? 0);
  const trackPointer = (event: PointerEvent<HTMLAnchorElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.width === 0) return;
    setCursorRatio(Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)));
  };
  const openAtClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = event.detail === 0 || bounds.width === 0 ? 0 : Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    window.open(urlAt(ratio), "_blank", "noopener,noreferrer");
  };
  const currentTip = cursorTime ? `${tip} · ${onYt ? "YouTube" : "VOD"} ${cursorTime}` : tip;
  const target = onYt ? "Auf YouTube" : !known ? "Aufzeichnung (YouTube oder Clip)" : vod?.gone ? "VOD gelöscht – YouTube-Upload oder Clip" : "Im VOD";

  return (
    <a
      className={cls}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${currentTip}, ${onYt ? "auf YouTube" : "im VOD"} öffnen`}
      title={cursorTime ? `${target} bei ${cursorTime} öffnen` : `${target} an dieser Stelle öffnen`}
      style={style}
      data-edge={edge}
      data-tip={currentTip}
      onPointerMove={trackPointer}
      onPointerLeave={() => setCursorRatio(null)}
      onClick={openAtClick}
    >
      {cursorRatio !== null && <span className="gantt__live-cursor" aria-hidden="true" style={{ left: `${cursorRatio * 100}%` }} />}
    </a>
  );
}
