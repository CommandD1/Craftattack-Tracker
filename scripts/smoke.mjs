#!/usr/bin/env node
/**
 * Probelauf eines fertigen Builds gegen eine leere Datenbank (GitHub Actions, .github/workflows/build.yml).
 *
 *   NEXT_DIST_DIR=.next-a DATABASE_URL=… node scripts/smoke.mjs
 *
 * Startet die Website (TRACKER_MODE=web, fragt keine fremden Dienste ab), legt dabei alle Tabellen an und ruft Status,
 * Vorwärmen und einige Seiten ab. Fehler in SQL-Texten sehen weder TypeScript noch der Build (25.12.2026: reservierter
 * Spaltenname, Tracker 10 Min ohne Datenbank). Abgefangene SQL-Fehler prüft der Workflow danach im Postgres-Protokoll.
 * Die Datenbank bekommt Tabellen: nie mit der echten DATABASE_URL starten.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const PORT = process.env.SMOKE_PORT ?? "3099";
const PAGES = ["/api/tracker", "/api/warm", "/", "/spieler", "/bestenlisten", "/statistik", "/ereignisse", "/tode", "/fortschritte", "/twitch", "/youtube", "/zuschauer", "/verbindungen", "/gruppen", "/weltkarte"];

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "") || !process.env.CI) {
  console.error("[smoke] nur in der CI mit einer leeren, lokalen Datenbank");
  process.exit(1);
}

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [next, "start", "-p", PORT, "-H", "127.0.0.1"], { env: { ...process.env, TRACKER_MODE: "web", PORT }, stdio: "inherit" });

/** Status der fertigen Antwort; 0 = keine Verbindung oder mitten in der Seite abgebrochen */
async function get(path) {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { redirect: "manual", signal: AbortSignal.timeout(60_000) });
    await res.arrayBuffer();
    return res.status;
  } catch {
    return 0;
  }
}

let failed = 0;
const t0 = Date.now();
while ((await get("/api/version")) === 0 && child.exitCode === null && Date.now() - t0 < 60_000) await new Promise((r) => setTimeout(r, 500));
for (const path of PAGES) {
  const t = Date.now();
  const status = await get(path);
  if (status !== 200) failed++;
  console.log(`[smoke] ${status === 200 ? "ok    " : "FEHLER"} ${status} ${path} (${Date.now() - t} ms)`);
}
child.kill("SIGTERM");
console.log(failed ? `[smoke] ${failed} von ${PAGES.length} Abrufen gescheitert` : `[smoke] alle ${PAGES.length} Abrufe in Ordnung`);
process.exit(failed ? 1 : 0);
