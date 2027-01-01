#!/usr/bin/env node
/**
 * Muss der Tracker neu starten? Für scripts/deploy.sh: Jeder Neustart kostet rund 3 Minuten Live-Chat.
 *
 *   node scripts/tracker-changed.mjs <commit>
 *
 * Folgt allen Importen ab instrumentation.ts und den Routen, die der Tracker ausliefert, und vergleicht diese Dateien
 * mit dem Stand, mit dem er läuft. Exit 0 = nichts geändert, 10 = Neustart nötig (Dateien in der Ausgabe). Jeder andere
 * Code heißt „nicht feststellbar“, deploy.sh startet dann sicherheitshalber neu.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const ENTRY = ["instrumentation.ts", "proxy.ts", "app/api/tracker/route.ts", "app/api/tracker/poll/route.ts", "app/api/cron/poll/route.ts"];
/** Ändern sich diese, läuft auch bei gleichem Code etwas anderes */
const ALWAYS = ["package-lock.json", "next.config.ts", "tsconfig.json"];

const isFile = (p) => existsSync(p) && statSync(p).isFile();
function resolveImport(from, spec) {
  const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? normalize(join(dirname(from), spec)) : null;
  if (base === null) return null; // Paket
  const hit = ["", ".ts", ".tsx", ".mjs", ".js", ".json", "/index.ts", "/index.tsx"].map((e) => base + e).find(isFile);
  if (!hit) throw new Error(`Import nicht gefunden: ${spec} in ${from}`);
  return hit;
}

const base = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(base ?? "")) throw new Error("Commit fehlt");
const seen = new Set();
const todo = [...ENTRY];
while (todo.length) {
  const file = todo.pop();
  if (seen.has(file)) continue;
  seen.add(file);
  if (!/\.(tsx?|m?js)$/.test(file)) continue;
  for (const m of readFileSync(file, "utf8").matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']((?:@\/|\.)[^"'\n]+)["']/g)) {
    const hit = resolveImport(file, m[1]);
    if (hit) todo.push(hit);
  }
}
// Gegen den Arbeitsstand: deploy.sh baut auch nicht eingecheckte Änderungen mit. Gelöschte Dateien zählen nicht: War
// eine davon in Gebrauch, hat sich auch die Datei geändert, die sie importiert hat.
const changed = execFileSync("git", ["diff", "--name-only", "--no-renames", base], { encoding: "utf8" }).split("\n").filter(Boolean);
const hits = changed.filter((f) => seen.has(f) || ALWAYS.includes(f));
console.log(hits.length ? hits.slice(0, 5).join(", ") + (hits.length > 5 ? ` und ${hits.length - 5} weitere` : "") : `keine der ${seen.size} Dateien des Trackers geändert`);
process.exit(hits.length ? 10 : 0);
