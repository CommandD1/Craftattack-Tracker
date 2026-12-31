"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { num } from "@/lib/ui/format";

/**
 * Unauffällige Zeile „Seit deinem letzten Besuch …“ auf der Startseite. Der Browser merkt sich zwei Zeitpunkte
 * (localStorage `ca:besuch`: Beginn des vorigen Besuchs, zuletzt aktiv); ein neuer Besuch beginnt nach 30 Min. Pause.
 * Nichts verlässt das Gerät außer dem Zeitpunkt in der Abfrage /api/neu.
 */
const KEY = "ca:besuch";
const GAP = 30 * 60_000;
const ITEMS: { k: string; one: string; many: string; href: string }[] = [
  { k: "tode", one: "Tod", many: "Tode", href: "/ereignisse?t=death" },
  { k: "spieler", one: "neuer Spieler", many: "neue Spieler", href: "/ereignisse?t=first_join" },
  { k: "videos", one: "Video", many: "Videos", href: "/youtube/videos" },
  { k: "clips", one: "Clip", many: "Clips", href: "/twitch/clips" },
  { k: "fortschritte", one: "Fortschritt", many: "Fortschritte", href: "/ereignisse?t=achievement" },
];

function ago(ms: number): string {
  const h = Math.round(ms / 3600_000);
  if (h < 24) return h <= 1 ? "vor einer Stunde" : `vor ${h} Std`;
  const d = Math.round(h / 24);
  return d === 1 ? "gestern" : `vor ${d} Tagen`;
}

export function SinceVisit() {
  const [data, setData] = useState<{ ago: string; counts: Record<string, number> } | null>(null);
  useEffect(() => {
    let prev = 0;
    try {
      const now = Date.now();
      const [p, last] = (localStorage.getItem(KEY) ?? "").split("|").map(Number);
      // Neuer Besuch: der vorige begann bei `last` (zuletzt aktiv); innerhalb eines Besuchs bleibt der Bezug gleich
      prev = last && now - last > GAP ? last : p || 0;
      localStorage.setItem(KEY, `${prev || now}|${now}`);
    } catch {
      return;
    }
    if (!prev || Date.now() - prev < GAP) return;
    let off = false;
    fetch(`/api/neu?seit=${new Date(prev).toISOString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { counts: Record<string, number> } | null) => !off && j && setData({ ago: ago(Date.now() - prev), counts: j.counts }))
      .catch(() => {});
    return () => {
      off = true;
    };
  }, []);
  if (!data) return null;
  const shown = ITEMS.filter((i) => (data.counts[i.k] ?? 0) > 0);
  if (!shown.length) return null;
  return (
    <p className="since muted">
      Seit deinem Besuch {data.ago}:{" "}
      {shown.map((i, n) => (
        <span key={i.k}>
          {n > 0 && " · "}
          <Link href={i.href} prefetch={false}>
            {num(data.counts[i.k])} {data.counts[i.k] === 1 ? i.one : i.many}
          </Link>
        </span>
      ))}
    </p>
  );
}
