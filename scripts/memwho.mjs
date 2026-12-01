#!/usr/bin/env node
/**
 * Wer belegt den Speicher? Startet einen fertigen Build wie scripts/memtest.mjs und misst nach jeder Seite (bzw.
 * Seitengruppe) den Heap nach dem Aufräumen. Der Zuwachs zeigt, was diese Seite dauerhaft liegen lässt
 * (Zwischenspeicher); Seiten, die sich Daten mit früheren teilen, erscheinen billiger als sie allein wären.
 *
 *   npx next build && DATABASE_URL=… node scripts/memwho.mjs [--port 3089]
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const PORT = Number(arg("port", 3089));
const PAGES = [
  "/",
  "/spieler",
  "/bestenlisten",
  "/twitch",
  "/youtube",
  "/ereignisse",
  "/ereignisse?wo=alles",
  "/graph",
  "/zeitstrahl",
  "/verbindungen",
  "/verbindungen?ca=alle",
  "/verbindungen?gruppen=1",
  "/verbindungen?ansicht=distanz",
  "/zuschauer",
  "/zuschauer?ca=alle",
  "/raids",
  "/statistik",
  "/events",
  "/voicechat",
  "/vergleich",
];

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL fehlt");
const here = dirname(fileURLToPath(import.meta.url));
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(
  process.execPath,
  ["--max-old-space-size=600", "--max-semi-space-size=16", "--expose-gc", "--import", pathToFileURL(join(here, "heap-report.mjs")).href, nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"],
  { env: { ...process.env, TRACKER_MODE: "web", NODE_ENV: "production", PORT: String(PORT) }, stdio: ["ignore", "ignore", "inherit", "ipc"] },
);
let exited = false;
child.on("exit", () => (exited = true));
const stop = () => !exited && child.kill("SIGTERM");
process.on("exit", stop);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = `http://127.0.0.1:${PORT}`;
const get = async (path) => {
  try {
    const r = await fetch(base + path, { signal: AbortSignal.timeout(180_000), headers: { "user-agent": "actracker-memtest" } });
    return { status: r.status, text: await r.text() };
  } catch (e) {
    return { status: 0, text: String(e?.message ?? e) };
  }
};
const heapAfterGc = () =>
  new Promise((resolve) => {
    const on = (m) => {
      if (!m?.heap?.afterGc) return;
      child.off("message", on);
      resolve(m.heap.used);
    };
    child.on("message", on);
    child.send({ gc: true });
  });
const mb = (b) => (b / 1e6).toFixed(1);

const t0 = Date.now();
while ((await get("/api/tracker")).status !== 200) {
  if (exited || Date.now() - t0 > 180_000) throw new Error("Next.js startet nicht");
  await sleep(1000);
}
const boot = await heapAfterGc();
await sleep(40_000); // Vorwärmen (instrumentation) abwarten
let last = await heapAfterGc();
console.log(`Start ${mb(boot)} MB, nach Vorwärmen ${mb(last)} MB (+${mb(last - boot)})`);

const list = await get("/spieler");
const players = [...new Set([...list.text.matchAll(/href="\/spieler\/([^"/?#]+)"/g)].map((m) => m[1]))];
const step = async (label, urls) => {
  for (const u of urls) await get(u);
  const h = await heapAfterGc();
  console.log(`${label.padEnd(34)} ${mb(h)} MB  ${h - last >= 0 ? "+" : ""}${mb(h - last)}`);
  last = h;
};
for (const p of PAGES) await step(p, [p]);
await step("/twitch?spieler= (10)", players.slice(0, 10).map((id) => `/twitch?spieler=${id}`));
await step("/youtube?spieler= (10)", players.slice(0, 10).map((id) => `/youtube?spieler=${id}`));
await step("/statistik?spieler= (10)", players.slice(0, 10).map((id) => `/statistik?spieler=${id}`));
await step("Profile 1–10", players.slice(0, 10).map((id) => `/spieler/${id}`));
await step("Profile 11–50", players.slice(10, 50).map((id) => `/spieler/${id}`));
await step(`Profile 51–${players.length}`, players.slice(50).map((id) => `/spieler/${id}`));
await step("Vergleiche (10)", players.slice(1, 11).map((id, i) => `/vergleich?a=${players[i]}&b=${id}`));
await step("alles noch einmal", [...PAGES, ...players.map((id) => `/spieler/${id}`)]);
stop();
process.exit(0);
