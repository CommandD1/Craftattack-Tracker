import "server-only";
import { getDailyNetwork, getNetwork } from "../community/connections";
import { getCaDays, getFlows, SNAPSHOT_MS } from "../viewers/viewerMigration";
import { snapshot } from "./snapshots";
import { AFK_SNAPSHOT, AFK_SNAPSHOT_MS, computeAllAfkSpans } from "../players/afk";
import { BOARD_TOTALS_MS, BOARD_TOTALS_SNAPSHOT, computeBoardTotals } from "../stats/totals";
import { getRaidAnalysis } from "../community/raidAnalysis";
import { AUDIENCE_SNAPSHOT, AUDIENCE_SNAPSHOT_MS, computeAudience } from "../community/thirdParties";
import { getForecast } from "../stats/forecast";
import { refreshBuildSites } from "../preview/buildSites";
import { refreshTrails } from "../preview/trails";

/**
 * Im Tracker: teure Auswertungen regelmäßig vorberechnen und ablegen (lib/core/snapshots.ts). Nacheinander, mit Pausen,
 * damit Poller und Twitch-Chat dazwischen zum Zug kommen. Die Getter rechnen nur, wenn ihr Ergebnis älter als
 * SNAPSHOT_MS ist.
 */
const JOBS: [string, () => Promise<unknown>][] = [
  ["Zuschauerwanderung", () => getFlows()],
  ["Zuschauerwanderung (einer online)", () => getFlows("einer")],
  ["Zuschauerwanderung (beide online)", () => getFlows("beide")],
  ["Tage auf CraftAttack", () => getCaDays()],
  // Netz der ganzen Staffel (Profil, Gruppen-Seiten, Zuschauer); die Netz-Seite rechnet Zeiträume aus dem Tagesnetz
  ["Netz Staffel", () => getNetwork(null)],
  ["Netz je Tag", () => getDailyNetwork()],
  ["Netz je Tag (einer online)", () => getDailyNetwork("einer")],
  ["Netz je Tag (beide online)", () => getDailyNetwork("beide")],
  ["AFK-Phasen", () => snapshot(AFK_SNAPSHOT, computeAllAfkSpans, AFK_SNAPSHOT_MS)],
  ["Summen-Kurven", () => snapshot(BOARD_TOTALS_SNAPSHOT, computeBoardTotals, BOARD_TOTALS_MS)],
  // Raid-Auswertung (/raids): Gelegenheiten, Gruppen, Abstände
  ["Raids", () => getRaidAnalysis()],
  ["Raids (einer online)", () => getRaidAnalysis("einer")],
  ["Raids (beide online)", () => getRaidAnalysis("beide")],
  // Gemeinsames Publikum aller Kanalpaare (Spielervergleich), ca. 10 s Datenbank, stündlich
  ["Gemeinsames Publikum", () => snapshot(AUDIENCE_SNAPSHOT, computeAudience, AUDIENCE_SNAPSHOT_MS)],
  // Ranglisten-Prognose (/prognose): Monte-Carlo, stündlich; einmal am Tag zusätzlich der Rückblick-Test (~10 s)
  ["Prognose", () => getForecast()],
  // Ebenen der Weltkarte: nur nach einem neuen Kartenexport
  ["Baustellen", refreshBuildSites],
  ["Trampelpfade", refreshTrails],
];

let started = false;

export function startSnapshotJobs() {
  if (started) return;
  started = true;
  const run = async () => {
    for (const [name, job] of JOBS) {
      const t0 = Date.now();
      try {
        await job();
        const ms = Date.now() - t0;
        if (ms > 500) console.log(`[snapshot] ${name} in ${ms} ms`);
      } catch (e) {
        console.error(`[snapshot] ${name} fehlgeschlagen:`, e instanceof Error ? e.message : e);
      }
      await new Promise((r) => setTimeout(r, 2_000));
    }
  };
  // Erster Lauf kurz nach dem Start, dann im Takt
  setTimeout(() => {
    void run();
    setInterval(() => void run(), SNAPSHOT_MS / 2).unref();
  }, 30_000).unref();
}
