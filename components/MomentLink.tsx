"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Scissors } from "lucide-react";
import { Icon } from "@/components/Icons";

/**
 * Link auf eine Stelle einer Aufzeichnung (über /moment), nur wenn es sie noch gibt; das Symbol zeigt die Art
 * (Twitch-VOD, YouTube, Clip), der Tooltip was genau geöffnet wird. Prüft gesammelt über POST /moment/pruefen
 * (alle Links, die im selben Moment erscheinen, in einer Anfrage; Ergebnis je Adresse gemerkt, höchstens 500).
 */
type Res = { kind: "twitch" | "yt-live" | "yt-vod" | "clip" | "yt-ungefaehr"; label: string } | null;
const known = new Map<string, Res>();
const waiting = new Map<string, ((r: Res) => void)[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

function spotOf(href: string) {
  const sp = new URL(href, "http://x").searchParams;
  return sp.get("v") ? { v: sp.get("v"), t: Number(sp.get("t")) } : { p: sp.get("p"), at: Number(sp.get("at")) };
}
function flush() {
  timer = null;
  const keys = [...waiting.keys()].slice(0, 40);
  const cbs = keys.map((k) => { const c = waiting.get(k)!; waiting.delete(k); return c; });
  if (waiting.size) timer = setTimeout(flush, 0);
  fetch("/moment/pruefen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ spots: keys.map(spotOf) }) })
    .then((r) => (r.ok ? (r.json() as Promise<Res[]>) : Promise.reject(new Error(String(r.status)))))
    .then((list) => keys.forEach((k, i) => { const r = list[i] ?? null; if (known.size >= 500) known.clear(); known.set(k, r); cbs[i].forEach((f) => f(r)); }))
    // Prüfung fehlgeschlagen: Link trotzdem zeigen (Art unbekannt), /moment entscheidet beim Klick
    .catch(() => cbs.forEach((c) => c.forEach((f) => f({ kind: "twitch", label: "Aufnahme" }))));
}
function check(href: string, cb: (r: Res) => void) {
  waiting.set(href, [...(waiting.get(href) ?? []), cb]);
  timer ??= setTimeout(flush, 30);
}

export function KindIcon({ kind, size = 14 }: { kind: NonNullable<Res>["kind"]; size?: number }) {
  if (kind === "twitch") return <Icon.twitch width={size} height={size} aria-hidden="true" />;
  if (kind === "clip") return <Scissors size={size} aria-hidden />;
  return <Icon.youtube width={size} height={size} aria-hidden="true" />;
}

export function MomentLink({ href, children, who, className }: { href: string; children?: ReactNode; who?: string; className?: string }) {
  const [got, setGot] = useState<{ href: string; res: Res } | null>(null);
  useEffect(() => {
    if (known.has(href)) return;
    let live = true;
    check(href, (r) => { if (live) setGot({ href, res: r }); });
    return () => { live = false; };
  }, [href]);
  const res = known.has(href) ? known.get(href) : got?.href === href ? got.res : undefined;
  if (!res) return null;
  const title = `${who ? `${who}: ` : ""}${res.label}${res.kind === "yt-ungefaehr" ? "" : " ansehen"}`;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={title} className={className} data-kind={res.kind}>
      <KindIcon kind={res.kind} /> {children}
    </a>
  );
}
