import { Section } from "@/components/Section";
import { cache } from "react";
import { loadTracker } from "@/lib/core/data";
import { eventsOfPlayer, sharedChatPlayers } from "@/lib/events/events";
import { type TrackerEvent } from "@/lib/core/types";
import { graphHref, type Metric } from "@/lib/stats/graphQuery";
import { scopeOf, type Scope } from "@/lib/players/craftScope";

/** Gemeinsames der Profil-Abschnitte: Spieler laden, Sitzungen, Links, Hinweise */

export type Params = PageProps<"/spieler/[id]">["params"];

export interface Session {
  start: string;
  end: string | null;
  seconds: number;
}

/** Baut aus Join/Leave-Ereignissen eine Session-Liste. */
export function sessions(events: TrackerEvent[], online: boolean, sessionStart: string | null, now: number): Session[] {
  const out: Session[] = [];
  let open: string | null = null;
  for (const e of events) {
    if (e.type === "join") open = e.at;
    if (e.type === "leave") {
      out.push({ start: open ?? e.at, end: e.at, seconds: Number(e.meta?.sessionSeconds ?? 0) });
      open = null;
    }
  }
  if (online && sessionStart) {
    out.push({ start: sessionStart, end: null, seconds: (now - Date.parse(sessionStart)) / 1000 });
  }
  return out.reverse();
}

/* ---------- Gemeinsame Daten je Anfrage (React cache: einmal je Seitenaufruf, von allen Abschnitten geteilt) ---------- */

export const getCtx = cache(async (raw: string) => {
  const id = decodeURIComponent(raw).toLowerCase();
  const { state, events, now } = await loadTracker();
  const p = state.players[id];
  return { id, state, events, now, p };
});

export async function ctxFor(params: Params) {
  const { id: raw } = await params;
  return getCtx(raw);
}

/** Alle Ereignisse, an denen der Spieler beteiligt ist (selbst, Raid-Ziel oder geteilter Chat) */
export const getMine = cache(async (raw: string) => {
  const { id, events } = await getCtx(raw);
  // Vorauswahl über den Index (alle Beteiligten), dann die engere Bedingung
  return eventsOfPlayer(events, id).filter((e) => e.player === id || e.meta?.raidTargetPlayerId === id || e.meta?.withId === id || sharedChatPlayers(e).includes(id));
});

/** Link auf den Graphen der Statistik-Seite für diese Kennzahl und diesen Spieler */
export const graphHrefFor = (id: string) => (metric: string) => graphHref(metric as Metric, [id]);

/* ---------- Abschnitte ---------- */

/** „CraftAttack / Alles“ aus `?wo=alles` (lib/players/craftScope.ts); `tag` (Highlights) bleibt beim Umschalten erhalten */
export async function scopeFrom(searchParams: PageProps<"/spieler/[id]">["searchParams"]): Promise<{ scope: Scope; keep: Record<string, string | undefined> }> {
  const sp = await searchParams;
  return { scope: scopeOf(sp.wo), keep: { tag: typeof sp.tag === "string" ? sp.tag : undefined } };
}

/** Abschnitt ohne Inhalt: Überschrift bleibt (statt dass der Platzhalter verschwindet und die Seite springt) */
/** Hinweis unter einer Quellen-Kopfzeile, wenn es für die Quelle nichts gibt */
export function BandNote({ text }: { text: string }) {
  return (
    <Section tone="paper" tight>
      <p className="muted">{text}</p>
    </Section>
  );
}

export function EmptySection({ title, text }: { title: string; text: string }) {
  return (
    <Section tone="paper" tight>
      <div className="section-head">
        <h2 className="t-2">{title}</h2>
        <p className="muted">{text}</p>
      </div>
    </Section>
  );
}
export const shortDate = (iso: string) => new Date(iso).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "numeric" });
