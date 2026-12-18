import "server-only";
import { connection } from "next/server";
import { craftScope } from "../players/craftScope";
import { getAllSessions, getTrackerGaps } from "../players/sessions";
import { getEvents, getState } from "./store";
import { runsTracker } from "./mode";
import { processShared } from "./processShared";
import { startPolling } from "../tracker/tracker";
import { attachVods, withLiveLinks } from "../twitch/twitch";
import type { TrackerEvent, TrackerState } from "./types";

/** Markiert die Seite als dynamisch, stellt sicher, dass der Poller läuft, und liefert die Daten. */
export async function loadTracker(): Promise<{ state: TrackerState; events: TrackerEvent[]; now: number }> {
  await connection();
  if (runsTracker()) startPolling();
  const [state, events] = await Promise.all([getState(), getEvents()]);
  // VOD-Links für Tode während eines Streams nachziehen. Alle Ereignisse, damit auch ältere Tode und deren
  // Stream-an/aus-Zeiten gefunden werden; Treffer landen in der DB und werden nicht erneut abgefragt.
  const liveNow = Object.values(state.players)
    .filter((p) => p.live && p.liveSince)
    .map((p) => ({ player: p.id, since: p.liveSince!, login: p.live!.login }));
  // Nicht abwarten: Twitch-Abfragen dürfen den Seitenaufbau nicht verzögern. Treffer stehen beim nächsten Aufruf bereit.
  // Höchstens einmal pro Minute: Die Runde geht alle Ereignisse durch und kostete sonst bei jedem Seitenaufbau Rechenzeit.
  if (!V.run && Date.now() - V.at >= VOD_EVERY_MS) {
    V.at = Date.now();
    V.run = attachVods(events, (id) => state.players[id]?.twitchLogin ?? state.players[id]?.live?.login ?? null, liveNow)
      .catch(() => {})
      .finally(() => {
        V.run = null;
      });
  }
  return { state, events: withLiveLinks(events, liveNow), now: Date.now() };
}

/** Laufende VOD-Nachzieh-Runde (höchstens eine gleichzeitig) und Start der letzten */
const V = processShared("core/data:vodRun", () => ({ run: null as Promise<void> | null, at: 0 }));
const VOD_EVERY_MS = 60_000;

/** Filter „nur CraftAttack“ (lib/players/craftScope.ts) mit Sessions und Tracker-Lücken aus der Datenbank */
export async function craftFilter(events: TrackerEvent[], state: TrackerState, now: number) {
  const [sessions, gaps] = await Promise.all([getAllSessions(), getTrackerGaps()]);
  return craftScope(events, sessions, Object.values(state.players), now, gaps);
}
