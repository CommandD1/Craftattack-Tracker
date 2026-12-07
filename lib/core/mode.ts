/**
 * Betriebsmodus des Prozesses, gesteuert über `TRACKER_MODE`:
 * - `all` (Standard): Website und Tracker laufen im selben Prozess.
 * - `web`: nur die Website. Poller, Twitch-IRC und Nachträge starten nicht;
 *   `/api/tracker/poll` und `/api/cron/poll` bleiben für externe Cron-Aufrufe nutzbar.
 * - `tracker`: nur der Tracker. Seiten antworten mit 503; erreichbar bleiben
 *   `/api/tracker` (Status) sowie `/api/tracker/poll` und `/api/cron/poll`.
 *
 * Auf Render (`RENDER` gesetzt) gilt immer `web`, auch wenn dort TRACKER_MODE etwas anderes sagt, außer mit `RENDER_TRACKER=1`: Die alte Instanz dort startet nach jedem Merge von selbst und
 * schrieb sonst rund 15 Minuten lang als zweiter Tracker doppelte Ereignisse in dieselbe Datenbank.
 *
 * Kein `server-only`, damit `proxy.ts` den Modus lesen kann.
 */
type TrackerMode = "all" | "web" | "tracker";

function parseMode(raw: string | undefined): TrackerMode {
  if (process.env.RENDER && process.env.RENDER_TRACKER !== "1") return "web";
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "" || value === "all") return "all";
  if (value === "web" || value === "tracker") return value;
  console.warn(`[tracker] Unbekannter TRACKER_MODE "${raw}", verwende "all".`);
  return "all";
}

let cached: TrackerMode | undefined;

export function trackerMode(): TrackerMode {
  if (!cached) cached = parseMode(process.env.TRACKER_MODE);
  return cached;
}

/** Soll dieser Prozess den Poller, Twitch-IRC und die Nachträge betreiben? Die Schätzungs-Ausgabe nie. */
export function runsTracker(): boolean {
  return trackerMode() !== "web" && process.env.NEXT_PUBLIC_CA_ESTIMATE !== "1";
}

/** Soll dieser Prozess die Website ausliefern? */
export function servesWeb(): boolean {
  return trackerMode() !== "tracker";
}
