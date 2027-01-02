#!/usr/bin/env node
/**
 * Kurzzeit-Cache vor der Website, für viele gleichzeitige Besucher, und Wechsel auf neue Versionen ohne Ausfall.
 *
 *   node scripts/cached-server.mjs        (PORT wie gewohnt, Next.js läuft intern auf PORT + 1 bzw. PORT + 2)
 *
 * Die Seiten hängen nur von der URL ab (kein Login, keine Cookies) und die Daten ändern sich höchstens einmal pro
 * Minute. Deshalb wird jede Seite (HTML, RSC-Daten für Navigation und Auto-Refresh, API-Antworten) höchstens alle
 * FRESH_MS neu gerendert; alle anderen Besucher bekommen die fertige, gzip-komprimierte Kopie.
 * - Gleichzeitige Anfragen für dieselbe Seite warten auf ein einziges Rendern.
 * - Ältere Kopien werden immer sofort ausgeliefert, egal wie alt, und im Hintergrund erneuert. Wie alt die Daten
 *   sind, steht auf jeder Seite („Stand: vor …“). Warten muss nur, wer eine Seite aufruft, die noch nie gerendert wurde.
 *   Auch der wartet nicht auf die ganze Seite: Browser bekommen jeden fertigen Teil sofort (Gerüst nach Millisekunden,
 *   Abschnitte danach), die Kopie entsteht nebenbei. Crawler bekommen die fertige Seite.
 * - Höchstens MAX_RENDERS Seiten werden gleichzeitig gerendert (2 CPUs), der Rest wartet in einer Schlange.
 *   Besucher, die warten, kommen vor Erneuerungen im Hintergrund dran.
 *
 * Neue Version ohne Ausfall (scripts/deploy.sh): Der Build landet abwechselnd in `.next-a` / `.next-b`, der Name
 * steht in `.next-active`. SIGUSR2 an diesen Prozess startet Next.js aus dem neuen Ordner auf dem anderen Port,
 * wartet, bis es antwortet, rendert die zuletzt besuchten Seiten (und WARM) mit der neuen Version in einen neuen
 * Seiten-Cache und schaltet dann um; der alte Prozess endet kurz danach. Bis dahin bedient der alte alle Anfragen. Dateien unter `/_next/static/` liefert dieser Prozess selbst
 * von der Platte, aus allen Build-Ordnern: Seiten, die noch die alte Version geladen haben, funktionieren weiter.
 * Seiten der alten Version kommen nicht in den neuen Cache (sie passen nicht zur neuen Version); Dateien früherer
 * Versionen liegen zusätzlich 7 Tage in `.next-static-archive`.
 *
 * Endet der aktive Next.js-Prozess unerwartet, endet auch dieser Prozess (systemd startet neu).
 *
 * Speicher: Next.js meldet alle 15 s seinen Heap (scripts/heap-report.mjs über IPC). Liegt er zwei Minuten lang
 * durchgehend über RECYCLE_AT des Limits, startet dieser Prozess dieselbe Version neu, genauso ohne Ausfall wie
 * beim Versionswechsel, statt sie in den Speicherabbruch laufen zu lassen („Website startet gerade“). Stand und
 * Neustarts stehen in WEB_HEAP_STATE (für scripts/watchdog.mjs: mehrere Neustarts = vermutlich ein Speicherleck).
 * `/schaetzung` ist abgeschaltet und leitet auf die Startseite.
 *
 * Unbekannte Adressen (erstes Pfadstück ist keine Seite, Route, Weiterleitung oder Datei aus public/) bekommen eine
 * zwischengespeicherte 404-Seite, statt jedes Mal neu gerendert zu werden: Bots, die zufällige Adressen abklappern,
 * kosten so keine Rechenzeit.
 */
import http from "node:http";
import { BlockList, isIP } from "node:net";
import { spawn } from "node:child_process";
import { gunzipSync, gzip } from "node:zlib";
import { createRequire } from "node:module";
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.PORT ?? 3000);
const PORTS = [PORT + 1, PORT + 2];
const FRESH_MS = 60_000;
/** Beim Versionswechsel höchstens so viele Seiten vorrendern, und höchstens so lange */
const REWARM_MAX = 120;
const REWARM_MS = 4 * 60_000;
const REWARM_PARALLEL = 2;
const MAX_BYTES = 120 * 1024 * 1024;
// 2 statt 3 (27.12.2026): drei schwere Seiten gleichzeitig (je bis +64 MB) brachten den Heap über die Grenze
const MAX_RENDERS = 2;
const MAX_QUEUE = 400;
/** Eigene, schmale Spur für Crawler: höchstens ein Rendern gleichzeitig, sonst 429. Crawler laufen alle Ereignisse und
 *  Filter-Kombinationen ab und füllten sonst die Warteschlange, dann bekamen alle anderen Seiten 503 (17.11. auf
 *  /ereignis/, 24.11. PerplexityBot ~2,6 Abrufe/s auf /ereignisse?…&ev=…). */
const LANES = [{ re: /^\//, max: 1, queue: 20, active: 0, /** @type {(() => void)[]} */ q: [] }];
/** Der echte Googlebot (Adresse aus Googles veröffentlichter Liste) bekommt eine eigene Spur, damit andere Crawler ihn
 *  nicht verdrängen und Google statt 429 die Seiten sieht. Ohne Liste läuft er wie bisher in der gemeinsamen Spur. */
const GOOGLE_LANE = { max: 1, queue: 20, active: 0, /** @type {(() => void)[]} */ q: [] };
const GOOGLE_RANGES = "https://developers.google.com/static/crawling/ipranges/common-crawlers.json";
let googleIps = new BlockList();
async function loadGoogleIps() {
  try {
    const { prefixes } = await (await fetch(GOOGLE_RANGES, { signal: AbortSignal.timeout(20_000) })).json();
    const next = new BlockList();
    for (const p of prefixes) {
      const [net, bits] = (p.ipv4Prefix ?? p.ipv6Prefix).split("/");
      next.addSubnet(net, Number(bits), p.ipv4Prefix ? "ipv4" : "ipv6");
    }
    googleIps = next;
  } catch (err) {
    console.log("[cache] Googlebot-Adressen nicht geladen:", err?.message ?? err);
  }
}
loadGoogleIps();
setInterval(loadGoogleIps, 24 * 3600_000).unref();
const isGoogle = (req) => {
  if (!/google/i.test(String(req.headers?.["user-agent"] ?? ""))) return false;
  const ip = String(req.headers["cf-connecting-ip"] ?? "");
  const v = isIP(ip);
  return v !== 0 && googleIps.check(ip, v === 6 ? "ipv6" : "ipv4");
};
/** Erkennbare Crawler; PerplexityBot u. a. schicken auch `Sec-Fetch-Mode` und sehen sonst wie Browser aus */
const BOT_UA = /bot\b|bot\/|crawl|spider|slurp|perplexity|semrush|ahrefs|bytespider|facebookexternalhit|yandex|dataforseo|headless|python-|curl\/|wget|go-http|scrapy/i;
/** Eigene Prüf-Abrufe (Wächter, Tests) nie bremsen */
const OWN_UA = /^actracker-/;
/**
 * Browser schicken bei jedem Abruf `Sec-Fetch-Mode` (Seitenaufruf und Navigation innerhalb der Seite), Crawler fast
 * nie. Besucher laufen deshalb an der schmalen Spur vorbei durch die normale Warteschlange.
 */
const isBrowser = (req) => {
  const ua = String(req.headers?.["user-agent"] ?? "");
  return OWN_UA.test(ua) || (typeof req.headers?.["sec-fetch-mode"] === "string" && !BOT_UA.test(ua));
};
const UPSTREAM_TIMEOUT_MS = 90_000;
/** Nach dem Umschalten darf der alte Prozess so lange laufende Anfragen beenden */
const RETIRE_MS = 15_000;
/** So lange darf ein beendeter Prozess noch brauchen, danach SIGKILL */
const LEAVE_MS = 20_000;
/** Vor dem Umschalten immer rendern, auch wenn sie gerade niemand besucht hat */
const WARM = ["/", "/spieler", "/bestenlisten", "/live", "/ereignisse", "/graph", "/verbindungen", "/verbindungen?gruppen=1", "/verbindungen?ansicht=distanz", "/zuschauer", "/statistik", "/twitch", "/youtube"];
/** Nach dem Umschalten/Start im Hintergrund nacheinander nachrendern: bisher zwischengespeicherte Seiten und alle Spielerprofile */
const AFTER_MAX = 400;
/** Dazu die meistbesuchten Seiten (nur Adresse und Anzahl, überlebt Neustarts) */
const TOP_PAGES = 25;
const VISITS_STATE = process.env.WEB_VISITS_STATE ?? join(homedir(), ".local/state/actracker-web-visits.json");
const VISITS_MAX = 500;
const DIST_DIRS = [".next-a", ".next-b", ".next"];
/** Statische Dateien früherer Versionen (scripts/deploy.sh hebt sie 7 Tage auf), für Seiten, die noch offen sind */
const STATIC_ARCHIVE = ".next-static-archive";
/** Nie zwischenspeichern: Cron/Poll, Vorwärmen, Status, Spieler-Quiz (/quiz/<spieler>, jede Runde neu gemischt) */
const BYPASS = [/^\/api\/cron\//, /^\/api\/tracker(\/|$|\?)/, /^\/api\/warm/, /^\/api\/version/, /^\/api\/quiz\/tag/, /^\/quiz\/[^/?#]+/];
/** Diese Anfrage-Header ändern die Antwort von Next.js (siehe dessen `Vary`) und gehören in den Schlüssel */
const VARY = ["rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "next-url"];
/** Selbst komprimieren: Text ab dieser Größe (Bytes) */
const GZIP_MIN = 1024;
const GZIP_TYPES = /^(text\/|application\/(json|xml|[\w.-]+\+(json|xml))|image\/svg)/i;
/** Nicht an den Besucher weiterreichen; Länge und Kodierung setzt dieser Prozess selbst */
const DROP = new Set(["content-length", "transfer-encoding", "connection", "keep-alive", "content-encoding"]);
const TYPES = { ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".woff": "font/woff", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json", ".map": "application/json", ".txt": "text/plain; charset=utf-8" };

const log = (...a) => console.log("[cache]", ...a);

/** Vorsorglicher Neustart: Heap über diesem Anteil des Limits, RECYCLE_SAMPLES Meldungen (je 15 s) am Stück */
const RECYCLE_AT = 0.85;
const RECYCLE_SAMPLES = 8;
/** Frühestens so lange nach dem Start einer Version (Vorwärmen braucht kurz viel) */
const RECYCLE_MIN_AGE_MS = 10 * 60_000;
/** Für zwei Prozesse kurz nebeneinander muss der Server so viel frei haben, sonst später erneut versuchen */
const RECYCLE_MIN_AVAILABLE = 400 * 1024 * 1024;
const HEAP_STATE = process.env.WEB_HEAP_STATE ?? join(homedir(), ".local/state/actracker-web-heap.json");
const HEAP_REPORT = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "heap-report.mjs")).href;

/* ---------- Next.js als Kindprozess(e) ---------- */
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const activeDist = () => {
  try {
    const d = readFileSync(".next-active", "utf8").trim();
    if (DIST_DIRS.includes(d) && existsSync(join(d, "BUILD_ID"))) return d;
  } catch {}
  return ".next";
};

/**
 * Was Next.js gerade rendert und zuletzt gerendert hat, je Port: steht nach einem Absturz im Log. Ohne versteckte
 * Schlüssel, und Werte nur von harmlosen Parametern.
 * @type {Map<number, { now: Map<object, { label: string; at: number }>; done: string[]; broken: { label: string; ms: number; at: number }[] }>}
 */
const work = new Map();
const HIDDEN_KEY = /^(\/(?:vorschau|fitnacraft|share)\/)[^/?]+/;
const SHOWN_PARAMS = new Set(["ansicht", "ca", "sort", "tag", "wo", "spieler"]);
function workLabel(url) {
  const [path, query = ""] = url.split("?");
  const params = query.split("&").filter(Boolean).map((kv) => (SHOWN_PARAMS.has(kv.split("=")[0]) ? kv : kv.split("=")[0]));
  return `${path.replace(HIDDEN_KEY, "$1…")}${params.length ? `?${params.join("&")}` : ""}`.slice(0, 120);
}
function startWork(port, url) {
  let w = work.get(port);
  if (!w) work.set(port, (w = { now: new Map(), done: [], broken: [] }));
  const id = {};
  const job = { label: workLabel(url), at: Date.now() };
  w.now.set(id, job);
  /** Größe der fertigen Antwort; null = abgebrochen (ein zweiter Aufruf zählt nicht) */
  return (/** @type {number | null} */ bytes) => {
    if (!w.now.delete(id)) return;
    const ms = Date.now() - job.at;
    if (bytes === null) w.broken.push({ label: job.label, ms, at: Date.now() });
    else w.done.push(`${job.label} (${ms} ms, ${Math.round(bytes / 1024)} KB)`);
    for (const l of [w.done, w.broken]) if (l.length > 12) l.shift();
  };
}
function reportWork(port) {
  const w = work.get(port);
  if (!w) return;
  // Die Verbindungen reißen kurz vor dem Ende des Prozesses ab; unter 20 ms = erst danach angefragt
  const open = [...w.now.values()].map((x) => ({ label: x.label, ms: Date.now() - x.at, at: Date.now() }));
  const hit = [...w.broken, ...open].filter((x) => Date.now() - x.at < 5_000 && x.ms >= 20);
  console.error(`[cache] Beim Absturz in Arbeit: ${hit.map((x) => `${x.label} (seit ${x.ms} ms)`).join(" · ") || "nichts"}`);
  console.error(`[cache] Davor fertig, neueste zuerst: ${[...w.done].reverse().join(" · ") || "nichts"}`);
}

function startNext(dist, port) {
  work.delete(port);
  const child = spawn(process.execPath, ["--max-old-space-size=320", "--max-semi-space-size=16", "--import", HEAP_REPORT, nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    env: { ...process.env, PORT: String(port), ...(dist === ".next" ? {} : { NEXT_DIST_DIR: dist }) },
    stdio: ["inherit", "inherit", "inherit", "ipc"],
  });
  /** @type {{ child: import("node:child_process").ChildProcess; port: number; dist: string; retired: boolean; started: number; heap: { used: number; limit: number; at: number }[] }} */
  const inst = { child, port, dist, retired: false, started: Date.now(), heap: [] };
  child.on("message", (m) => {
    if (!m?.heap) return;
    inst.heap.push(m.heap);
    if (inst.heap.length > RECYCLE_SAMPLES) inst.heap.shift();
  });
  child.on("exit", (code, signal) => {
    if (inst.retired) return;
    if (current === inst) {
      console.error(`[cache] Next.js beendet (${signal ?? code}), beende auch den Cache`);
      reportWork(port);
      fallBackIfNew(inst);
      process.exit(code || 1);
    }
  });
  return inst;
}

/**
 * Stirbt eine Version kurz nach dem Start (z. B. Speicher voll schon beim Vorwärmen), startete systemd sie sonst immer
 * wieder: dann die andere, zuletzt laufende Version eintragen (9.12.2026: 17 Min 503 nach so einem Deploy)
 */
function fallBackIfNew(inst) {
  const other = DIST_DIRS.find((d) => d !== inst.dist);
  if (Date.now() - inst.started > 5 * 60_000 || !other || !existsSync(join(other, "BUILD_ID"))) return;
  try {
    writeFileSync(".next-active", `${other}\n`);
    console.error(`[cache] ${inst.dist} ist kurz nach dem Start ausgefallen: zurück auf ${other}`);
  } catch {}
}

/** Welcher Ordner gerade läuft: scripts/deploy.sh darf ihn nie überschreiben (.next-active nennt nur den gewünschten) */
function noteRunning() {
  try {
    writeFileSync(".next-running", `${current.dist}\n`);
  } catch {}
}

let current = startNext(activeDist(), PORTS[0]);
let switching = false;
/** Während eines Wechsels kam SIGUSR2: danach noch einmal nachsehen, sonst ginge der Deploy verloren */
let switchAgain = false;
noteRunning();
log(`Next.js aus ${current.dist} auf ${current.port}`);

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    current.child.kill(sig);
    setTimeout(() => process.exit(0), 5_000).unref();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function get(port, path, timeout = UPSTREAM_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path, timeout, headers: { "accept-encoding": "gzip" } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(0));
  });
}

/** @type {Map<number, import("node:child_process").ChildProcess>} Port → Prozess, der dort gerade endet */
const leaving = new Map();
const ended = (child) => child.exitCode !== null || child.signalCode !== null;
/** Prozess beenden; hält er seinen Port nach LEAVE_MS noch, hart beenden */
function stop(inst) {
  leaving.set(inst.port, inst.child);
  inst.child.kill("SIGTERM");
  setTimeout(() => ended(inst.child) || inst.child.kill("SIGKILL"), LEAVE_MS).unref();
}
/**
 * Wartet, bis der vorige Prozess den Port freigegeben hat. Sonst scheitert die neue Version mit EADDRINUSE, und auf
 * die Startprüfung antwortet der alte Prozess (31.12.2026: zwei Deploys im Abstand von 10 s).
 */
async function portFree(port) {
  const child = leaving.get(port);
  const t0 = Date.now();
  while (child && !ended(child) && Date.now() - t0 < RETIRE_MS + LEAVE_MS + 5_000) await sleep(250);
  leaving.delete(port);
}

async function switchVersion(restart = false) {
  if (switching) {
    if (!restart) switchAgain = true;
    return log("Wechsel läuft schon");
  }
  switching = true;
  try {
    await doSwitch(restart);
  } finally {
    switching = false;
  }
  if (switchAgain) {
    switchAgain = false;
    await switchVersion();
  }
}

/** Neue Version starten, vorwärmen, umschalten (SIGUSR2); `restart`: dieselbe Version frisch starten (Speicher) */
async function doSwitch(restart) {
  const dist = restart ? current.dist : activeDist();
  if (!restart && dist === current.dist) return log(`${dist} läuft bereits`);
  // Im Ordner liegt ein neuer Build: dessen Routenliste neu lesen (sonst gälten neue Seiten als unbekannt → 404)
  knownByDist.delete(dist);
  const port = PORTS.find((p) => p !== current.port);
  await portFree(port);
  /** scripts/deploy.sh sucht diese Zeile im Protokoll („Neue Version aus … bleibe bei“) */
  const giveUp = (why) => {
    log(`Neue Version aus ${dist} ${why}, bleibe bei ${current.dist}`);
    stop(next);
    try {
      writeFileSync(".next-active", `${current.dist}\n`);
    } catch {}
  };
  log(`Starte neue Version aus ${dist} auf ${port}`);
  const next = startNext(dist, port);
  next.retired = true; // bis zum Umschalten: Ende nicht als Ausfall werten
  const t0 = Date.now();
  let ok = false;
  while (Date.now() - t0 < 180_000 && !ended(next.child)) {
    if ((await get(port, "/api/tracker", 5_000)) === 200) {
      ok = true;
      break;
    }
    await sleep(1_000);
  }
  if (!ok) return giveUp("antwortet nicht");
  const warmed = await rewarm(port);
  // Beim Vorwärmen abgestürzt (zählt als „noch nicht aktiv“ und fiel sonst nicht auf): nicht auf einen toten Prozess umschalten
  if (ended(next.child) || (await get(port, "/api/tracker", 10_000)) !== 200) return giveUp("ist beim Vorwärmen ausgefallen");
  const old = current;
  next.retired = false;
  current = next;
  old.retired = true;
  leaving.set(old.port, old.child);
  noteRunning();
  // Seiten der alten Version nicht weiter ausliefern: Sie verweisen auf deren Dateien und passen nicht zu den
  // Daten, die die neue Version beim Aktualisieren liefert (das ließ Abschnitte nach dem Laden verschwinden).
  // Stattdessen gilt der eben mit der neuen Version gefüllte Cache.
  const before = [...cache].filter(([, e]) => !e.bot).map(([k]) => k).reverse();
  cache.clear();
  cachedBytes = 0;
  botBytes = 0;
  for (const [key, entry] of warmed) store(key, entry);
  generation++;
  void warmMore(before).catch(() => {});
  log(`${warmed.size} Seiten mit der neuen Version vorgerendert`);
  log(`Umgeschaltet auf ${dist} nach ${Math.round((Date.now() - t0) / 1000)} s`);
  setTimeout(() => stop(old), RETIRE_MS).unref();
}
process.on("SIGUSR2", () => void switchVersion().catch((e) => console.error("[cache] Wechsel fehlgeschlagen:", e)));

/* ---------- Selbstprüfung: Next.js tot oder hängt → ganz neu starten (systemd) ---------- */
// Der Seiten-Cache liefert sonst weiter alte Seiten, alles andere bekommt 503, und niemand merkt es
let healthFails = 0;
setInterval(async () => {
  if (switching) return;
  const dead = current.child.exitCode !== null || current.child.signalCode !== null;
  healthFails = dead ? 99 : (await get(current.port, "/api/tracker", 10_000)) === 200 ? 0 : healthFails + 1;
  if (healthFails < 8) return;
  console.error(`[cache] Next.js auf ${current.port} ${dead ? "läuft nicht mehr" : "antwortet seit 2 Minuten nicht"}, starte neu`);
  fallBackIfNew(current);
  current.retired = true;
  current.child.kill("SIGKILL");
  process.exit(1);
}, 15_000).unref();

/* ---------- Speicher: vorsorglich neu starten statt abstürzen ---------- */
let recycles = [];
try {
  recycles = JSON.parse(readFileSync(HEAP_STATE, "utf8")).recycles ?? [];
} catch {}
const memAvailable = () => {
  try {
    return Number(/MemAvailable:\s+(\d+)/.exec(readFileSync("/proc/meminfo", "utf8"))?.[1] ?? Infinity) * 1024;
  } catch {
    return Infinity;
  }
};
let lowMemLogged = 0;
setInterval(() => {
  const inst = current;
  const h = inst.heap;
  const last = h.at(-1);
  const now = Date.now();
  recycles = recycles.filter((r) => now - Date.parse(r.at) < 24 * 3600_000);
  try {
    mkdirSync(dirname(HEAP_STATE), { recursive: true });
    writeFileSync(HEAP_STATE, JSON.stringify({ at: new Date(now).toISOString(), used: last?.used ?? null, limit: last?.limit ?? null, started: new Date(inst.started).toISOString(), recycles }));
  } catch {}
  if (switching || now - inst.started < RECYCLE_MIN_AGE_MS || h.length < RECYCLE_SAMPLES) return;
  if (!h.every((s) => s.used > s.limit * RECYCLE_AT && now - s.at < 3 * 60_000)) return;
  if (memAvailable() < RECYCLE_MIN_AVAILABLE) {
    if (now - lowMemLogged > 10 * 60_000) log(`Heap ${Math.round(last.used / 1e6)}/${Math.round(last.limit / 1e6)} MB, aber zu wenig freier Arbeitsspeicher für einen Neustart ohne Ausfall`);
    lowMemLogged = now;
    return;
  }
  const mb = Math.round(last.used / 1e6);
  log(`Speicher-Neustart: Heap ${mb}/${Math.round(last.limit / 1e6)} MB nach ${Math.round((now - inst.started) / 60_000)} Min.`);
  recycles.push({ at: new Date(now).toISOString(), heapMb: mb, afterMin: Math.round((now - inst.started) / 60_000) });
  void switchVersion(true).catch((e) => console.error("[cache] Speicher-Neustart fehlgeschlagen:", e));
}, 30_000).unref();

/* ---------- Meistbesuchte Seiten ---------- */
/** @type {Map<string, number>} „Host\nAdresse“ → Aufrufe durch Browser, ältere zählen immer weniger */
let visits = new Map();
try {
  visits = new Map(JSON.parse(readFileSync(VISITS_STATE, "utf8")));
} catch {}
const countVisit = (req, url) => {
  if (req.headers["sec-fetch-mode"] !== "navigate" || !isBrowser(req) || url.length > 200 || /^\/(vorschau|fitnacraft)\//.test(url)) return; // geheime Adressen nicht merken
  const k = `${req.headers.host ?? ""}\n${url}`;
  visits.set(k, (visits.get(k) ?? 0) + 1);
};
setInterval(() => {
  // Alle 10 Minuten × 0,995 ≈ halbiert pro Tag
  visits = new Map([...visits].map(([k, n]) => /** @type {[string, number]} */ ([k, Number((n * 0.995).toFixed(3))])).sort((a, b) => b[1] - a[1]).slice(0, VISITS_MAX));
  try {
    writeFileSync(VISITS_STATE, JSON.stringify([...visits]));
  } catch {}
}, 10 * 60_000).unref();
/** Schlüssel der Seiten, die immer bereitliegen sollen: WARM unter der meistbesuchten Adresse, dann die Top-Seiten */
function warmKeys() {
  const top = [...visits].sort((a, b) => b[1] - a[1]).slice(0, TOP_PAGES).map(([k]) => k);
  const host = top[0]?.split("\n")[0] ?? `127.0.0.1:${PORT}`;
  return [...new Set([...WARM.map((p) => `${host}\n${p}`), ...top])].map((k) => [k, ...VARY.map(() => "")].join("\n"));
}
const warmReq = (key) => {
  const [host, url] = key.split("\n");
  return { url, headers: { host, accept: "text/html,*/*", "user-agent": "actracker-cache/rewarm" } };
};
/** Nach einem echten Neustart ist der Cache leer: dieselben Seiten nacheinander im Hintergrund füllen */
async function warmAfterStart() {
  for (let i = 0; i < 60 && (await get(current.port, "/api/tracker", 5_000)) !== 200; i++) await sleep(1_000);
  const t0 = Date.now();
  let n = 0;
  for (const key of warmKeys()) {
    if (cache.has(key) || isUnknown(key.split("\n")[1])) continue;
    await render(key, warmReq(key), true).then(() => n++, () => {});
  }
  log(`nach dem Start ${n} Seiten vorgerendert in ${Math.round((Date.now() - t0) / 1000)} s`);
  await warmMore([]);
}

/**
 * Nach dem Umschalten bzw. Start: Seiten, die vorher im Cache lagen (ohne RSC-Varianten, zuletzt benutzte zuerst), und
 * alle Spielerprofile nacheinander mit der aktuellen Version rendern. Eine Seite nach der anderen in der
 * Hintergrund-Warteschlange, Besucher gehen vor. Bricht ab, sobald wieder umgeschaltet wird.
 */
let generation = 0;
async function warmMore(prev) {
  const gen = generation;
  const t0 = Date.now();
  const host = warmKeys()[0].split("\n")[0];
  const keys = [];
  const seen = new Set();
  const add = (key) => {
    const url = key.split("\n")[1];
    if (seen.has(key) || cache.has(key) || isUnknown(url) || BYPASS.some((r) => r.test(url))) return;
    seen.add(key);
    keys.push(key);
  };
  // Profile zuerst: am meisten besucht und am teuersten zu rendern; danach, was vorher im Cache lag
  try {
    const res = await fetch(`http://127.0.0.1:${current.port}/api/spielerliste`, { headers: { "user-agent": "actracker-cache/rewarm" }, signal: AbortSignal.timeout(30_000) });
    for (const p of await res.json()) add([host, `/spieler/${encodeURIComponent(p.id)}`, ...VARY.map(() => "")].join("\n"));
  } catch {}
  for (const key of prev) if (key.split("\n").slice(2).every((v) => !v)) add(key);
  let n = 0;
  for (const key of keys.slice(0, AFTER_MAX)) {
    if (gen !== generation) return log(`Nachwärmen abgebrochen (neue Version) nach ${n} Seiten`);
    if (cache.has(key)) continue;
    await render(key, warmReq(key), true).then(() => n++, () => {});
  }
  log(`nachgewärmt: ${n} von ${Math.min(keys.length, AFTER_MAX)} Seiten in ${Math.round((Date.now() - t0) / 1000)} s`);
}

/**
 * Zuletzt besuchte Seiten (ohne RSC-Varianten) plus WARM mit der neuen Version rendern. Die alte bedient so lange
 * weiter alle Besucher. Ergebnis: Schlüssel → Eintrag, wird beim Umschalten der neue Cache.
 */
async function rewarm(port) {
  const t0 = Date.now();
  const keys = [];
  const seen = new Set();
  const add = (key) => !seen.has(key) && (seen.add(key), keys.push(key));
  // Zuerst die festen und meistbesuchten: Die Zeit reicht nicht immer für alle
  for (const key of warmKeys()) add(key);
  // Map: zuletzt benutzt steht hinten
  for (const key of [...cache.keys()].reverse()) {
    const [, , ...vary] = key.split("\n");
    if (vary.every((v) => !v) && keys.length < REWARM_MAX) add(key);
  }
  const out = new Map();
  let failed = 0;
  let i = 0;
  const worker = async () => {
    while (i < keys.length && Date.now() - t0 < REWARM_MS) {
      const key = keys[i++];
      try {
        const entry = await fetchUpstream(warmReq(key), port);
        entry.key = key;
        entry.bot = false;
        if (entry.status === 200 && !entry.headers["set-cookie"]) out.set(key, entry);
      } catch (e) {
        if (failed++ === 0) console.error(`[cache] Vorrendern von ${key.split("\n")[1]} fehlgeschlagen:`, e?.message ?? e);
      }
    }
  };
  await Promise.all(Array.from({ length: REWARM_PARALLEL }, worker));
  log(`vorgerendert: ${out.size} von ${keys.length} in ${Math.round((Date.now() - t0) / 1000)} s${failed ? `, ${failed} Fehler` : ""}`);
  return out;
}

/* ---------- Statische Dateien aus allen Build-Ordnern ---------- */
function serveStatic(req, res) {
  const rel = normalize(decodeURIComponent((req.url ?? "").split("?")[0]).replace(/^\/_next\/static\//, ""));
  if (rel.startsWith("..") || rel.includes(`..${sep}`)) return false;
  const roots = [current.dist, ...DIST_DIRS.filter((d) => d !== current.dist)].map((d) => join(d, "static"));
  for (const root of [...roots, STATIC_ARCHIVE]) {
    const file = join(root, rel);
    let st;
    try {
      st = statSync(file);
    } catch {
      continue;
    }
    if (!st.isFile()) continue;
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "content-length": String(st.size),
      "cache-control": "public, max-age=31536000, immutable",
    });
    if (req.method === "HEAD") res.end();
    else createReadStream(file).pipe(res);
    return true;
  }
  return false;
}

/* ---------- Kartenkacheln ---------- */
// Bilder der Weltkarte direkt von der Platte: Zusammen sind sie fast so groß wie der ganze Seiten-Cache. Gleiche Namen
// wie readWorldTile()/readRoofTile() (lib/world/); die Routen in app/weltkarte/ gelten weiter ohne diesen Prozess.
const REVIEW_DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");
const TILE = /^\/weltkarte\/(?:(kachel)|decke)\/((?:1|8)_-?\d{1,4}_-?\d{1,4}|vorkarte)(?:\?(.*))?$/;
function serveTile(req, res, url) {
  const m = TILE.exec(url);
  if (!m || (m[2] === "vorkarte" && !m[1])) return false;
  const file = join(REVIEW_DIR, m[1] ? "welt" : "decke", `${m[2]}.png`);
  let size;
  try {
    size = statSync(file).size;
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    res.end("Nicht gefunden.");
    return true;
  }
  // `v` = Stand des Exports: Die Adresse ändert sich mit dem Bild, der Browser darf es behalten
  res.writeHead(200, { "content-type": "image/png", "content-length": String(size), "cache-control": /^v=\d+$/.test(m[3] ?? "") ? "public, max-age=31536000, immutable" : "public, max-age=86400" });
  if (req.method === "HEAD") res.end();
  // Ein Export kann den Ordner gerade tauschen: dann bricht nur dieses Bild ab
  else createReadStream(file).on("error", () => res.destroy()).pipe(res);
  return true;
}

/* ---------- Geheime Freigabe ---------- */
// Liefert einen Ordner auf dem Server unter /x/<SHARE_KEY>/ aus (z. B. Video-Entwürfe), ohne Next.js und ohne Cache.
// Beides kommt aus der Umgebung (web.env), nie aus dem Repo. Ohne SHARE_KEY/SHARE_DIR gibt es die Route nicht.
// Falscher Schlüssel = normale 404-Seite. Range-Anfragen werden unterstützt (Spulen in Videos).
const SHARE_KEY = process.env.SHARE_KEY ?? "";
const SHARE_DIR = process.env.SHARE_DIR ? resolve(process.env.SHARE_DIR) : "";
const SHARE_TYPES = { ...TYPES, ".html": "text/html; charset=utf-8", ".webm": "video/webm", ".mp4": "video/mp4", ".jpg": "image/jpeg", ".pdf": "application/pdf" };
function serveShare(req, res, url) {
  if (SHARE_KEY.length < 16 || !SHARE_DIR) return false;
  const m = /^\/x\/([^/?#]+)(\/[^?#]*)?/.exec(url);
  if (!m) return false;
  const a = Buffer.from(m[1]), b = Buffer.from(SHARE_KEY);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  if (m[2] === undefined) {
    res.writeHead(301, { location: `/x/${SHARE_KEY}/`, "cache-control": "no-store" });
    res.end();
    return true;
  }
  let rel;
  try {
    rel = decodeURIComponent(m[2]);
  } catch {
    return false;
  }
  if (rel.endsWith("/")) rel += "index.html";
  const file = resolve(SHARE_DIR, "." + normalize(rel));
  if (!file.startsWith(SHARE_DIR + sep) || !SHARE_TYPES[extname(file)]) return false;
  let st;
  try {
    st = statSync(file);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;
  const headers = {
    "content-type": SHARE_TYPES[extname(file)],
    "cache-control": "private, no-store",
    "x-robots-tag": "noindex, nofollow",
    "referrer-policy": "no-referrer",
    "accept-ranges": "bytes",
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  let start = 0, end = st.size - 1, status = 200;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), end);
    } else start = Math.max(0, st.size - Number(range[2]));
    if (start > end || start >= st.size) {
      res.writeHead(416, { "content-range": `bytes */${st.size}` });
      res.end();
      return true;
    }
    status = 206;
    headers["content-range"] = `bytes ${start}-${end}/${st.size}`;
  }
  headers["content-length"] = String(end - start + 1);
  res.writeHead(status, headers);
  if (req.method === "HEAD") res.end();
  else createReadStream(file, { start, end }).on("error", () => res.destroy()).pipe(res);
  return true;
}

/* ---------- Cache ---------- */
/** @type {Map<string, { key?: string; at: number; status: number; headers: Record<string, string | string[]>; body: Buffer; gzip: boolean; bot?: boolean }>} */
const cache = new Map();
let cachedBytes = 0;
/**
 * Seiten, die nur Crawler abgerufen haben, bekommen ein eigenes kleines Budget: Sie laufen viele Adress-Varianten ab
 * und haben sonst die Profile verdrängt, die Besucher brauchen (16.12.: 4 von 5 Profilen fehlten eine Stunde nach
 * dem Vorwärmen). Ruft ein Besucher so eine Seite auf, zählt sie ab dann normal.
 */
const BOT_MAX_BYTES = 25 * 1024 * 1024;
let botBytes = 0;
let evicted = 0;
let evictedBot = 0;
/** @type {Map<string, Promise<any>>} */
const rendering = new Map();
let active = 0;
/** Wartende: Besucher (vorn) und Erneuerungen im Hintergrund (danach) */
/** @type {(() => void)[]} */
const queue = [];
/** @type {(() => void)[]} */
const background = [];

function drop(k, e) {
  cachedBytes -= e.body.length;
  if (e.bot) botBytes -= e.body.length;
  cache.delete(k);
}

function store(key, entry) {
  const old = cache.get(key);
  if (old) {
    // Eine Besucher-Seite bleibt Besucher-Seite, auch wenn ein Crawler sie erneuert
    if (old.bot === false) entry.bot = false;
    drop(key, old);
  }
  cache.set(key, entry);
  cachedBytes += entry.body.length;
  if (entry.bot) botBytes += entry.body.length;
  // Älteste zuerst verdrängen (Map behält die Einfügereihenfolge, Treffer werden hinten neu eingereiht):
  // erst Crawler-Seiten über ihrem Budget bzw. über der Gesamtgrenze, dann alle
  for (const [k, e] of cache) {
    if (botBytes <= BOT_MAX_BYTES && cachedBytes <= MAX_BYTES) break;
    if (!e.bot) continue;
    drop(k, e);
    evictedBot++;
  }
  for (const [k, e] of cache) {
    if (cachedBytes <= MAX_BYTES) break;
    drop(k, e);
    evicted++;
  }
}

/** Besucher hat eine Crawler-Seite abgerufen: ab jetzt normale Seite */
function promote(entry) {
  if (!entry.bot) return;
  entry.bot = false;
  botBytes -= entry.body.length;
}

/** Antworten, die keine Seite sind: API, Kartendaten, Bilder und Dateien */
const DATA_URL = /^\/(api\/|weltkarte\/(daten|ebene)\b)|\/(opengraph|twitter)-image|\/(apple-)?icon\b|\.[a-z0-9]{2,5}$/;
/** Art einer Anfrage aus dem Schlüssel (Host, URL, VARY-Header): Seite, Daten/Bild, Navigation (RSC), Vorabladen, Segment */
function kindOf(key) {
  const [, url, rsc, tree, prefetch, segment] = key.split("\n");
  if (segment) return "segment";
  if (prefetch) return "vorab";
  if (rsc) return tree ? "rsc+baum" : "rsc";
  return DATA_URL.test(url.split("?")[0]) ? "daten" : "html";
}
/** Treffer/Neu-Rendern je Art seit der letzten Meldung */
const hitsBy = new Map();
/** Nur ganze Seiten (html), je Gruppe: Besucher, Google, Crawler, eigene Prüfungen */
const hitsWho = new Map();
/** Seiten ohne Kopie für Besucher: Seitenart samt Namen der Parameter, ohne Werte → Anzahl */
const missFor = new Map();
const MISS_MAX = 300;
const zero = () => ({ HIT: 0, STALE: 0, MISS: 0, 429: 0, 503: 0 });
const whoIs = (req) => (OWN_UA.test(String(req.headers["user-agent"] ?? "")) ? "eigene" : isBrowser(req) ? "Besucher" : isGoogle(req) ? "Google" : "Crawler");
const bump = (map, k, state) => {
  const c = map.get(k) ?? zero();
  c[state]++;
  map.set(k, c);
};
/** state: HIT, STALE, MISS; eine abgewiesene Anfrage zählt als MISS und dazu als 429 bzw. 503 */
function countHit(key, state, req) {
  const kind = kindOf(key);
  bump(hitsBy, kind, state);
  if (kind !== "html") return;
  const who = whoIs(req);
  bump(hitsWho, who, state);
  if (state !== "MISS" || who !== "Besucher") return;
  const [path, query = ""] = key.split("\n")[1].split("?");
  const [, first = "", ...rest] = path.split("/");
  const names = [...new Set(query.split("&").map((kv) => kv.split("=")[0]).filter((n) => /^[a-z_]{1,20}$/i.test(n)))].sort();
  const k = `/${first}${rest.length ? "/*" : ""}${names.length ? `?${names.join("&")}` : ""}`.slice(0, 80);
  if (missFor.has(k) || missFor.size < MISS_MAX) missFor.set(k, (missFor.get(k) ?? 0) + 1);
}
/**
 * Schlüssel einer Anfrage: Adresse plus die Kopfzeilen aus VARY. Beim Vorabladen (Prefetch, Seitenteile) schickt der
 * Browser die Seite mit, auf der er gerade ist (`Next-Url`), und Next.js leitet daraus auch `?_rsc=` ab. Die Antwort
 * hängt davon nur bei abfangenden Routen („(.)“-Ordner) ab, die es hier nicht gibt. Ohne diese beiden Teile teilen sich
 * alle Besucher eine Kopie je Zielseite; vorher traf der Cache beim Vorabladen nie (18.12.: 583 Renderings/h, 0 Treffer).
 */
function cacheKey(req, url) {
  const pre = req.headers["next-router-prefetch"] !== undefined || req.headers["next-router-segment-prefetch"] !== undefined;
  let u = url;
  if (pre && u.includes("_rsc=")) {
    const [path, query = ""] = u.split("?");
    const rest = query.split("&").filter((kv) => kv && !kv.startsWith("_rsc="));
    u = rest.length ? `${path}?${rest.join("&")}` : path;
  }
  return [req.headers.host ?? "", u, ...VARY.map((h) => (pre && h === "next-url" ? "" : (req.headers[h] ?? "")))].join("\n");
}

/** Wofür der Cache-Speicher draufgeht: je Art Einträge, MB, verschiedene Adressen, Treffer seit der letzten Meldung */
function reportKinds() {
  const by = new Map();
  for (const [k, e] of cache) {
    const kind = kindOf(k);
    const b = by.get(kind) ?? { n: 0, bytes: 0, urls: new Set() };
    b.n++;
    b.bytes += e.body.length;
    b.urls.add(k.split("\n")[1].split("?")[0]);
    by.set(kind, b);
  }
  const kinds = new Set([...by.keys(), ...hitsBy.keys()]);
  const parts = [...kinds].map((kind) => {
    const b = by.get(kind) ?? { n: 0, bytes: 0, urls: new Set() };
    const h = hitsBy.get(kind) ?? { HIT: 0, STALE: 0, MISS: 0 };
    return `${kind} ${b.n} (${(b.bytes / 1048576).toFixed(1)} MB, ${b.urls.size} Pfade) Treffer ${h.HIT + h.STALE}/Neu ${h.MISS}`;
  });
  log(`Cache nach Art: ${parts.join(" · ")}`);
  const who = [...hitsWho].map(([w, h]) => {
    const all = h.HIT + h.STALE + h.MISS;
    return `${w} ${h.HIT + h.STALE} von ${all} (${Math.round(((h.HIT + h.STALE) / all) * 100)} %)${h[429] ? `, 429: ${h[429]}` : ""}${h[503] ? `, 503: ${h[503]}` : ""}`;
  });
  if (who.length) log(`Seiten aus dem Cache: ${who.join(" · ")}`);
  const top = [...missFor].sort((a, b) => b[1] - a[1]).slice(0, 12);
  if (top.length) log(`Besucher ohne Kopie: ${top.map(([k, n]) => `${k} ${n}`).join(" · ")}`);
  hitsBy.clear();
  hitsWho.clear();
  missFor.clear();
}
setTimeout(reportKinds, 20 * 60_000).unref();
setInterval(() => {
  log(`Cache: ${cache.size} Seiten, ${Math.round(cachedBytes / 1048576)} MB (Crawler ${Math.round(botBytes / 1048576)} MB), verdrängt ${evicted} + ${evictedBot} Crawler-Seiten`);
  evicted = evictedBot = 0;
  reportKinds();
}, 3600_000).unref();

function slot(bg = false) {
  if (active < MAX_RENDERS) {
    active++;
    return Promise.resolve();
  }
  const q = bg ? background : queue;
  if (q.length >= MAX_QUEUE) return Promise.reject(Object.assign(new Error("Warteschlange voll"), { busy: true }));
  return new Promise((resolve) => q.push(resolve)).then(() => void active++);
}
function release() {
  active--;
  (queue.shift() ?? background.shift())?.();
}

const laneFor = (req) => (isBrowser(req) ? undefined : isGoogle(req) ? GOOGLE_LANE : LANES.find((l) => l.re.test(req.url ?? "")));
function enterLane(l) {
  if (!l) return Promise.resolve();
  if (l.active < l.max) {
    l.active++;
    return Promise.resolve();
  }
  if (l.q.length >= l.queue) return Promise.reject(Object.assign(new Error("Spur voll"), { busy: true, lane: true }));
  return new Promise((resolve) => l.q.push(resolve)).then(() => void l.active++);
}
function leaveLane(l) {
  if (!l) return;
  l.active--;
  l.q.shift()?.();
}

/**
 * Laufende Antwort, der Besucher zusehen können: `head` und `chunks` füllen sich, `watch` bekommt jedes Ereignis
 * @typedef {{ head: http.IncomingMessage | null; chunks: Buffer[]; watch: Set<() => void>; visitor: boolean }} Live
 */

/** Holt die Antwort von Next.js vollständig (gzip angefragt); mit `live` können Besucher schon die ersten Teile bekommen */
function fetchUpstream(req, port = current.port, /** @type {Live | undefined} */ live = undefined) {
  const finish = startWork(port, req.url ?? "");
  return new Promise((resolve, reject) => {
    const headers = { ...req.headers, "accept-encoding": "gzip" };
    const up = http.request({ host: "127.0.0.1", port, method: "GET", path: req.url, headers, timeout: UPSTREAM_TIMEOUT_MS }, (res) => {
      const chunks = live?.chunks ?? [];
      if (live) live.head = res;
      res.on("data", (c) => {
        chunks.push(c);
        live?.watch.forEach((f) => f());
      });
      // Abbruch mitten in der Seite (Next.js beendet): sonst wartete der Besucher ewig
      res.on("aborted", () => reject(new Error("Rendern abgebrochen")));
      res.on("end", () => {
        finish(chunks.reduce((n, c) => n + c.length, 0));
        const e = { at: Date.now(), status: res.statusCode ?? 502, headers: res.headers, body: Buffer.concat(chunks), gzip: res.headers["content-encoding"] === "gzip" };
        // Next.js komprimiert Antworten aus Routen (JSON, Text) nicht: hier nachholen
        if (res.headers["content-encoding"] || e.body.length < GZIP_MIN || !GZIP_TYPES.test(res.headers["content-type"] ?? "")) return resolve(e);
        gzip(e.body, (err, body) => resolve(err ? e : { ...e, body, gzip: true, headers: { ...e.headers, vary: [e.headers.vary, "Accept-Encoding"].filter(Boolean).join(", ") } }));
      });
      res.on("error", reject);
    });
    up.on("timeout", () => up.destroy(new Error("Zeitüberschreitung beim Rendern")));
    up.on("error", reject);
    up.end();
  }).finally(() => finish(null));
}

/** Ein Rendern je Schlüssel, egal wie viele Besucher gleichzeitig fragen */
function render(key, req, bg = false) {
  let p = rendering.get(key);
  if (!p) {
    const lane = laneFor(req);
    /** @type {Live} */
    const live = { head: null, chunks: [], watch: new Set(), visitor: false };
    p = enterLane(lane)
      .then(() =>
        slot(bg)
          .then(() => fetchUpstream(req, current.port, live).finally(release))
          .finally(() => leaveLane(lane)),
      )
      .then((entry) => {
        entry.key = key;
        // Nur Crawler haben gefragt (auch keiner der Wartenden war ein Besucher): zählt zum kleinen Crawler-Budget
        entry.bot = !live.visitor;
        if (entry.status === 200 && !entry.headers["set-cookie"]) store(key, entry);
        return entry;
      })
      .finally(() => {
        rendering.delete(key);
        lives.delete(key);
      });
    rendering.set(key, p);
    lives.set(key, live);
  }
  const shared = lives.get(key);
  if (shared && isBrowser(req)) shared.visitor = true;
  return p;
}
/** @type {Map<string, Live>} */
const lives = new Map();

/** Seite schon während des Renderns ausliefern. Nur 200er mit gzip; alles andere wartet auf die fertige Antwort */
async function sendLive(req, res, key) {
  const done = render(key, req);
  const live = lives.get(key);
  let sent = 0;
  const step = () => {
    if (res.destroyed || !live?.head || live.head.statusCode !== 200 || live.head.headers["set-cookie"] || live.head.headers["content-encoding"] !== "gzip") return;
    if (!res.headersSent) {
      const headers = {};
      for (const [k, v] of Object.entries(live.head.headers)) if (!DROP.has(k) && v !== undefined) headers[k] = v;
      res.writeHead(200, { ...headers, "content-encoding": "gzip", "x-cache": "MISS", "x-cache-age": "0" });
    }
    while (sent < live.chunks.length) res.write(live.chunks[sent++]);
  };
  live?.watch.add(step);
  step();
  try {
    const entry = await done;
    if (!res.headersSent) return send(req, res, entry, "MISS");
    step();
    res.end();
  } catch (err) {
    // Schon angefangen: Verbindung abbrechen, damit der Browser die halbe Seite nicht für vollständig hält
    if (res.headersSent) return res.destroy();
    throw err;
  } finally {
    live?.watch.delete(step);
  }
}

function send(req, res, entry, state) {
  const headers = {};
  for (const [k, v] of Object.entries(entry.headers)) if (!DROP.has(k) && v !== undefined) headers[k] = v;
  let body = entry.body;
  if (entry.gzip) {
    if (/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) headers["content-encoding"] = "gzip";
    // Ohne gzip (fast nur Crawler) jedes Mal entpacken statt die zehnmal größere Kopie aufzuheben
    else body = gunzipSync(entry.body);
  }
  headers["content-length"] = String(body.length);
  headers["x-cache"] = state;
  headers["x-cache-age"] = String(Math.round((Date.now() - entry.at) / 1000));
  res.writeHead(entry.status, headers);
  res.end(req.method === "HEAD" ? undefined : body);
}

/** Alles, was nicht zwischengespeichert wird, unverändert durchreichen (inkl. Streaming) */
function pass(req, res) {
  const up = http.request({ host: "127.0.0.1", port: current.port, method: req.method, path: req.url, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end("Website startet gerade, bitte gleich neu laden.");
  });
  req.pipe(up);
}

/* ---------- Unbekannte Adressen ---------- */

/** @type {Map<string, Set<string> | null>} erste Pfadstücke, die es in einem Build gibt (null = unbekannt, alles durchlassen) */
const knownByDist = new Map();
function knownSegments(dist) {
  if (knownByDist.has(dist)) return knownByDist.get(dist);
  let out = null;
  try {
    const set = new Set(["", "_next", "api"]);
    const first = (p) => p.split("/")[1] ?? "";
    for (const k of Object.keys(JSON.parse(readFileSync(join(dist, "server", "app-paths-manifest.json"), "utf8")))) set.add(first(k));
    for (const r of JSON.parse(readFileSync(join(dist, "routes-manifest.json"), "utf8")).redirects ?? []) {
      const f = first(r.source);
      if (f && !f.startsWith(":")) set.add(f);
    }
    for (const f of readdirSync("public")) set.add(f);
    out = set;
  } catch (e) {
    log(`Routenliste für ${dist} nicht lesbar, unbekannte Adressen werden normal gerendert:`, e?.message ?? e);
  }
  knownByDist.set(dist, out);
  return out;
}
function isUnknown(url) {
  const known = knownSegments(current.dist);
  if (!known) return false;
  let seg = url.split(/[?#]/, 1)[0].split("/")[1] ?? "";
  try {
    seg = decodeURIComponent(seg);
  } catch {
    return true;
  }
  return !known.has(seg);
}
/** Eine 404-Seite je Version, höchstens stündlich neu */
let notFound = null;
let notFoundPending = null;
async function sendNotFound(req, res) {
  const dist = current.dist;
  const fresh = notFound && notFound.dist === dist && Date.now() - notFound.entry.at < 3600_000;
  if (!fresh && !notFoundPending) {
    notFoundPending = slot()
      .then(() => fetchUpstream({ url: "/__nicht-gefunden", headers: { host: req.headers.host ?? "localhost" } }).finally(release))
      .then((entry) => {
        entry.key = "\n404";
        if (entry.status === 404) notFound = { dist, entry };
      })
      .finally(() => (notFoundPending = null));
    notFoundPending.catch(() => {});
  }
  if ((!notFound || notFound.dist !== dist) && notFoundPending) await notFoundPending.catch(() => {});
  if (!notFound) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    return res.end("Seite nicht gefunden.");
  }
  send(req, res, notFound.entry, "404");
}

const server = http.createServer(async (req, res) => {
  res.on("error", () => {});
  const url = req.url ?? "/";
  if (/^\/schaetzung(\/|\?|$)/.test(url)) {
    res.writeHead(302, { location: "/" });
    return res.end();
  }
  // Für den Wächter: geht bis zu Next.js durch (Seiten wie /bot kämen sonst aus dem Cache, auch wenn Next.js tot ist)
  if (url === "/__gesund") {
    const ok = (await get(current.port, "/api/tracker", 15_000)) === 200;
    res.writeHead(ok ? 200 : 503, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    return res.end(ok ? "ok" : "Next.js antwortet nicht");
  }
  if ((req.method === "GET" || req.method === "HEAD") && url.startsWith("/_next/static/") && serveStatic(req, res)) return;
  if ((req.method === "GET" || req.method === "HEAD") && serveTile(req, res, url)) return;
  if ((req.method === "GET" || req.method === "HEAD") && url.startsWith("/x/")) {
    if (serveShare(req, res, url)) return;
    return sendNotFound(req, res);
  }
  // Server-Aktionen gibt es auf der Website nicht; Anfragen mit dem Kopf `Next-Action` sind Scanner (oder Tabs einer
  // alten Version) und erzeugen sonst Fehler im Protokoll
  if (req.headers["next-action"] !== undefined) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    return res.end("Nicht gefunden.");
  }
  if ((req.method !== "GET" && req.method !== "HEAD") || BYPASS.some((r) => r.test(url))) return pass(req, res);
  if (isUnknown(url)) return sendNotFound(req, res);
  countVisit(req, url);
  const key = cacheKey(req, url);
  const hit = cache.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit) {
    // Treffer hinten neu einreihen (zuletzt benutzt)
    cache.delete(key);
    cache.set(key, hit);
    if (isBrowser(req)) promote(hit);
    if (age >= FRESH_MS) render(key, req, true).catch(() => {});
    countHit(key, age < FRESH_MS ? "HIT" : "STALE", req);
    return send(req, res, hit, age < FRESH_MS ? "HIT" : "STALE");
  }
  countHit(key, "MISS", req);
  try {
    if (req.method === "GET" && isBrowser(req) && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) await sendLive(req, res, key);
    else send(req, res, await render(key, req), "MISS");
  } catch (err) {
    // Crawler: 429 mit langer Pause, damit sie langsamer werden statt sofort neu zu fragen
    if (err?.lane) {
      if (kindOf(key) === "html") bump(hitsWho, whoIs(req), 429);
      res.writeHead(429, { "content-type": "text/plain; charset=utf-8", "retry-after": "60" });
      return res.end("Zu viele Abrufe, bitte langsamer.");
    }
    if (kindOf(key) === "html") bump(hitsWho, whoIs(req), 503);
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8", "retry-after": "5" });
    res.end(err?.busy ? "Gerade sehr viele Besucher, bitte in ein paar Sekunden neu laden." : "Website startet gerade, bitte gleich neu laden.");
  }
});
server.keepAliveTimeout = 65_000;
server.listen(PORT, () => log(`Port ${PORT} → Next.js (frisch ${FRESH_MS / 1000} s, ältere Kopien sofort, Erneuerung im Hintergrund)`));
void warmAfterStart();
