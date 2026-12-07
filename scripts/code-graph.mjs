// Code-Netz für /vorschau/<key>/projekt/code: Funktionen, Objekte (Typen, Konstanten), URLs, Tabellen, Dateien und externe
// Dienste mit ihren Verbindungen, aus dem echten Code (TypeScript-Compiler, kein Ausführen). Auch das Scan-Projekt
// ~/craftattack-stats. Ausgabe in FACE_REVIEW_DIR: code-graph.json (Netz mit fertiger Anordnung) und code-graph.src
// (Quelltext, per Byte-Bereich nachgeladen). Von Hand starten, wenn sich der Code geändert hat:
//   node --max-old-space-size=1500 scripts/code-graph.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { AREAS, areasOf } from "../app/vorschau/[key]/projekt/code/areas.ts";

const ROOT = process.cwd();
const STATS = path.join(os.homedir(), "craftattack-stats");
const OUT = process.env.FACE_REVIEW_DIR ?? path.join(STATS, "review");
const walk = (d, ok) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []).flatMap((e) => {
  const p = path.join(d, e.name);
  if (e.name.startsWith(".") || e.name === "node_modules") return [];
  return e.isDirectory() ? walk(p, ok) : ok(e.name) ? [p] : [];
});
const isCode = (n) => /\.(tsx?|mjs)$/.test(n) && !n.endsWith(".d.ts") && !n.startsWith("_");
const files = [...["lib", "app", "components", "scripts"].flatMap((d) => walk(path.join(ROOT, d), isCode)), ...["instrumentation.ts", "proxy.ts"].map((f) => path.join(ROOT, f)).filter(fs.existsSync),
  ...walk(path.join(STATS, "scripts"), isCode)];
const rel = (f) => (f.startsWith(STATS) ? `scan:${path.relative(STATS, f)}` : path.relative(ROOT, f));
const program = ts.createProgram(files, { allowJs: true, checkJs: false, noEmit: true, skipLibCheck: true, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler, resolveJsonModule: false, baseUrl: ROOT, paths: { "@/*": ["./*"] }, strict: true, types: ["node"], lib: ["lib.dom.d.ts", "lib.dom.iterable.d.ts", "lib.esnext.d.ts"] });
const checker = program.getTypeChecker();

const nodes = [], byId = new Map(), byDecl = new Map(), edges = new Map();
const add = (n) => { const had = byId.get(n.id); if (had) return had; byId.set(n.id, n); nodes.push(n); return n; };
// Art der Verbindung: c = ruft auf, u = benutzt, r = liest, w = schreibt, l = verlinkt, f = fragt ab, s = startet
const link = (a, b, k) => { if (a && b && a !== b) edges.set(`${a.id}\n${b.id}\n${k}`, [a, b, k]); };
const clean = (s) => s.replace(/^\s*\/?\*+\/?|\*\/\s*$/gm, "").replace(/^\s*\/\/ ?/gm, "").replace(/\s+/g, " ").trim().slice(0, 600);
const docOf = (src, n) => { const c = (ts.getLeadingCommentRanges(src.text, n.getFullStart()) ?? []).at(-1); if (!c) return ""; let from = c.pos;
  for (const r of [...(ts.getLeadingCommentRanges(src.text, n.getFullStart()) ?? [])].reverse()) if (r.kind === c.kind && c.kind === ts.SyntaxKind.SingleLineCommentTrivia) from = r.pos; return clean(src.text.slice(from, c.end)).replace(/^-{3,}.*-{3,}$/, ""); };
const isFn = (x) => x && (ts.isArrowFunction(x) || ts.isFunctionExpression(x));
const sources = files.map((f) => program.getSourceFile(f)).filter(Boolean);

// ---------- Knoten ----------
const owners = []; // [Knoten, AST]
for (const src of sources) {
  const file = rel(src.fileName), tsx = file.endsWith(".tsx");
  const mod = { id: `${file}#`, t: "code", k: "Ablauf", name: path.basename(file), file, line: 1, code: src.text.slice(0, 6000), lines: src.getLineStarts().length, doc: "" };
  const firstC = ts.getLeadingCommentRanges(src.text, 0) ?? [];
  if (firstC.length) mod.doc = clean(src.text.slice(firstC[0].pos, firstC[firstC[0].kind === ts.SyntaxKind.MultiLineCommentTrivia ? 0 : firstC.length - 1].end));
  mod.lazy = true;
  const put = (name, decl, stmt, t, k, sig) => {
    const a = src.getLineAndCharacterOfPosition(stmt.getStart(src)).line, b = src.getLineAndCharacterOfPosition(stmt.end).line;
    const n = add({ id: `${file}#${name}`, t, k, name, file, line: a + 1, lines: b - a + 1, doc: docOf(src, stmt), sig, code: stmt.getText(src),
      exp: (ts.getCombinedModifierFlags(decl) & ts.ModifierFlags.Export) !== 0 });
    byDecl.set(decl, n); owners.push([n, decl]); return n;
  };
  const sigOf = (d) => { try { const s = checker.getSignatureFromDeclaration(d); return s ? checker.signatureToString(s, undefined, ts.TypeFormatFlags.NoTruncation).slice(0, 300) : ""; } catch { return ""; } };
  for (const s of src.statements) {
    if (ts.isFunctionDeclaration(s)) { const nm = s.name?.text ?? "default"; put(nm, s, s, "code", tsx && /^[A-Z]/.test(nm) ? "Komponente" : "Funktion", sigOf(s)); }
    else if (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s) || ts.isEnumDeclaration(s)) put(s.name.text, s, s, "obj", "Typ");
    else if (ts.isClassDeclaration(s)) put(s.name?.text ?? "default", s, s, "obj", "Klasse");
    else if (ts.isVariableStatement(s) && s.declarationList.declarations.every((d) => ts.isIdentifier(d.name)) && (!file.endsWith(".mjs") || s.declarationList.declarations.some((d) => isFn(d.initializer)) || (ts.getCombinedModifierFlags(s.declarationList.declarations[0]) & ts.ModifierFlags.Export)))
      for (const d of s.declarationList.declarations) { const fn = isFn(d.initializer); put(d.name.text, d, s.declarationList.declarations.length > 1 ? d : s, fn ? "code" : "obj", fn ? (tsx && /^[A-Z][a-z]/.test(d.name.text) ? "Komponente" : "Funktion") : "Konstante", fn ? sigOf(d.initializer) : ""); }
    else if (!ts.isImportDeclaration(s) && !ts.isExportDeclaration(s)) owners.push([mod, s]);
  }
  byDecl.set(src, mod);
}
// ---------- URLs ----------
const routes = [];
for (const src of sources) {
  const m = /^app\/(?:(.*)\/)?(page|route)\.tsx?$/.exec(rel(src.fileName));
  if (!m) continue;
  const url = `/${(m[1] ?? "").split("/").filter((s) => s && !/^\(.*\)$/.test(s)).map((s) => s.replace(/^\[+(?:\.{3})?(.*?)\]+$/, "<$1>")).join("/")}`;
  const n = add({ id: `url:${url}`, t: "url", k: m[2] === "page" ? "Seite" : "Schnittstelle", name: url, file: rel(src.fileName), line: 1, lines: 0, doc: url.startsWith("/vorschau") ? "Versteckte Vorschau-Seite" : "" });
  routes.push({ n, segs: url.split("/").filter(Boolean) });
  for (const [o, d] of owners) if (d.getSourceFile() === src && (ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Default || (m[2] === "route" && /^(GET|POST|PUT|DELETE|HEAD)$/.test(o.name)))) link(n, o, "c");
}
const routeOf = (text) => {
  if (!/^\/[a-z]/.test(text)) return null;
  const segs = text.split(/[?#]/)[0].split("/").filter(Boolean);
  let best = null, sc = -1;
  for (const r of routes) {
    if (r.segs.length !== segs.length) continue;
    let s = 0;
    for (let i = 0; i < segs.length && s >= 0; i++) s = r.segs[i][0] === "<" ? (i === 0 ? -1 : s) : r.segs[i] === segs[i] ? s + 1 : -1;
    if (s > sc) { sc = s; best = r.n; }
  }
  return sc > 0 ? best : null;
};
// ---------- Tabellen ----------
const tables = new Set();
for (const s of sources) for (const m of s.text.matchAll(/create table(?: if not exists)?\s+(?:public\.)?([a-z_][a-z0-9_]+)/gi)) tables.add(m[1].toLowerCase());
for (const x of ["if", "as", "temp"]) tables.delete(x);
const SQL = [["w", /\b(?:insert\s+into|update|delete\s+from|truncate(?:\s+table)?|alter\s+table|create\s+table(?:\s+if\s+not\s+exists)?)\s+(?:only\s+|if\s+exists\s+)?([a-z_][a-z0-9_]+)/gi], ["r", /\b(?:from|join)\s+([a-z_][a-z0-9_]+)/gi]];
const HOST_SKIP = /w3\.org|schema\.org|example|localhost|nextjs\.org|sitemaps\.org/;
// ---------- Verbindungen ----------
const target = (id) => {
  let s = checker.getSymbolAtLocation(id);
  if (!s) return null;
  if (s.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
  for (const d of s.declarations ?? []) if (byDecl.has(d)) return byDecl.get(d);
  return null;
};
for (const [o, root] of owners) {
  if (!byId.has(o.id) && o.lazy) add(o);
  const text = root.getText(), fetches = /\bfetch\(|helix|gql\(|fetchText|fetchJson/i.test(text), writes = /writeFile|renameSync|rename\(/.test(text);
  const strings = (raw) => {
    const s = raw.trim();
    for (const [k, re] of SQL) for (const m of s.matchAll(re)) { const t = m[1].toLowerCase(); if (tables.has(t) && !(k === "r" && /delete\s+$/i.test(s.slice(0, m.index)))) link(o, add({ id: `db:${t}`, t: "data", k: "Tabelle", name: t, file: "", line: 0, lines: 0, doc: "" }), k); }
    for (const m of s.matchAll(/https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) { const h = m[1].toLowerCase(); if (!HOST_SKIP.test(h) && !/^\d+\.\d+/.test(h)) link(o, add({ id: `ext:${h}`, t: "ext", k: "Externer Dienst", name: h, file: "", line: 0, lines: 0, doc: "" }), fetches || o.k === "Konstante" ? "f" : "l"); }
    const f = /(?:^|[/*])([\w-]+\.(?:json|src))$/.exec(s);
    if (f && !/^(package|tsconfig|manifest)/.test(f[1])) link(o, add({ id: `file:${f[1]}`, t: "data", k: "Datei", name: f[1], file: "", line: 0, lines: 0, doc: "" }), writes ? "w" : "r");
    const r = routeOf(s);
    if (r) link(o, r, "l");
  };
  const visit = (n) => {
    if (ts.isImportDeclaration(n)) return;
    if (ts.isIdentifier(n)) {
      const t = target(n);
      if (t && t !== o) {
        const p = n.parent, call = (ts.isCallExpression(p) && p.expression === n) || (ts.isNewExpression(p) && p.expression === n) || ts.isJsxOpeningLikeElement(p);
        link(o, t, call ? "c" : "u");
      }
    } else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) strings(n.text);
    else if (ts.isJsxText(n)) return;
    else if (ts.isTemplateExpression(n)) strings(n.head.text + n.templateSpans.map((s) => `*${s.literal.text}`).join(""));
    ts.forEachChild(n, visit);
  };
  visit(root);
}
// dynamische Importe ganzer Module und fork/spawn von Skripten: nur über .sh-Abläufe und Startaufrufe im Text
const scripts = [...byId.values()].filter((n) => n.lazy);
const shFiles = [...walk(path.join(ROOT, "scripts"), (n) => n.endsWith(".sh")), ...walk(path.join(STATS, "scripts"), (n) => n.endsWith(".sh"))];
for (const f of shFiles) {
  const text = fs.readFileSync(f, "utf8"), file = rel(f), stats = file.startsWith("scan:");
  const n = add({ id: `${file}#`, t: "code", k: "Ablauf", name: path.basename(f), file, line: 1, lines: text.split("\n").length, code: text.slice(0, 6000), doc: clean((/^(?:#!.*\n)?((?:#.*\n)+)/.exec(text)?.[1] ?? "").replace(/^# ?/gm, "")) });
  for (const line of text.split("\n")) if (!line.trim().startsWith("#")) for (const m of line.matchAll(/([\w/.-]+\.mjs)/g)) { const t = scripts.find((s) => s.file.startsWith("scan:") === stats && s.file.endsWith(`/${path.basename(m[1])}`)); if (t) link(n, t, "s"); }
}
// ---------- aufräumen: Aufruf schlägt Benutzung, Unverbundenes weg ----------
for (const [k, [a, b, kind]] of edges) if (kind === "u" && edges.has(`${a.id}\n${b.id}\nc`)) edges.delete(k);
const deg = new Map();
for (const [a, b] of edges.values()) { deg.set(a, (deg.get(a) ?? 0) + 1); deg.set(b, (deg.get(b) ?? 0) + 1); }
const N = nodes.filter((n) => deg.get(n)), idx = new Map(N.map((n, i) => [n, i]));
const E = [...edges.values()].map(([a, b, k]) => [idx.get(a), idx.get(b), k]);

// ---------- Anordnung: eine Insel je Bereich (areas.ts), Spalten wie auf der Landkarte ----------
// Gemessen am 7.12.2026: von den acht nächsten Nachbarn eines Punkts gehörten frei angeordnet 39 % zum selben Bereich,
// in 3D auf dem Bildschirm 30 %, mit Inseln 83 %.
const n = N.length, X = new Float64Array(n), Y = new Float64Array(n), VX = new Float64Array(n), VY = new Float64Array(n), R = N.map((q) => 3 + Math.sqrt(deg.get(q)) * 1.1);
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const area = areasOf({ nodes: N.map((q) => ({ t: q.t, k: q.k, n: q.name, f: q.file })), edges: E });
const islands = AREAS.map((a) => { const ids = area.flatMap((k, i) => (k === a.key ? [i] : [])); return { ...a, ids, r: 26 + 1.75 * Math.sqrt(ids.reduce((s, i) => s + (R[i] + 3) ** 2, 0)) }; }).filter((a) => a.ids.length);
let left = 0;
for (const c of [0, 1, 2, 3, -1]) {
  const col = islands.filter((a) => a.col === c), w = Math.max(...col.map((a) => a.r)), gap = 100;
  let y = -(col.reduce((s, a) => s + 2 * a.r + gap, 0) - gap) / 2;
  for (const a of col) { a.x = left + w; a.y = y + a.r; y += 2 * a.r + gap; }
  left += 2 * w + 420;
}
for (const a of islands) {
  const inside = new Set(a.ids), links = E.filter(([p, q]) => inside.has(p) && inside.has(q));
  const own = new Map(a.ids.map((i) => [i, 1])); for (const [p, q] of links) { own.set(p, own.get(p) + 1); own.set(q, own.get(q) + 1); }
  for (const i of a.ids) { const t = rnd() * 6.283, r = Math.sqrt(rnd()) * a.r * 0.8; X[i] = Math.cos(t) * r; Y[i] = Math.sin(t) * r; }
  const keep = (i) => { const d = Math.hypot(X[i], Y[i]), m = a.r - R[i] - 6; if (d > m) { X[i] *= m / d; Y[i] *= m / d; } };
  for (let it = 0; it < 300; it++) {
    const al = (1 - it / 300) ** 1.3 + 0.01;
    for (let x = 0; x < a.ids.length; x++) for (let y = x + 1; y < a.ids.length; y++) {
      const i = a.ids[x], j = a.ids[y], dx = X[i] - X[j], dy = Y[i] - Y[j], f = (al * 26) / (dx * dx + dy * dy + 20);
      VX[i] += dx * f; VY[i] += dy * f; VX[j] -= dx * f; VY[j] -= dy * f;
    }
    for (const [p, q] of links) { const dx = X[q] - X[p], dy = Y[q] - Y[p], d = Math.hypot(dx, dy) || 1, f = (al * 0.5 * (d - 24)) / d / Math.min(own.get(p), own.get(q)) ** 0.8; VX[p] += dx * f; VY[p] += dy * f; VX[q] -= dx * f; VY[q] -= dy * f; }
    for (const i of a.ids) { VX[i] = (VX[i] - X[i] * 0.045 * al) * 0.6; VY[i] = (VY[i] - Y[i] * 0.045 * al) * 0.6; const v = Math.hypot(VX[i], VY[i]), c = v > 20 ? 20 / v : 1; X[i] += VX[i] * c; Y[i] += VY[i] * c; keep(i); }
  }
  // Überlappungen lösen
  for (let it = 0; it < 80; it++) for (let x = 0; x < a.ids.length; x++) { const i = a.ids[x]; for (let y = x + 1; y < a.ids.length; y++) {
    const j = a.ids[y], dx = X[i] - X[j], dy = Y[i] - Y[j], m = R[i] + R[j] + 2, d = Math.hypot(dx, dy) || 0.1;
    if (d < m) { const p = (m - d) / d / 2; X[i] += dx * p; Y[i] += dy * p; X[j] -= dx * p; Y[j] -= dy * p; }
  } keep(i); }
  for (const i of a.ids) { X[i] += a.x; Y[i] += a.y; }
}
// ---------- schreiben ----------
const bufs = []; let off = 0;
const out = N.map((q, i) => {
  let at = null;
  if (q.code) { const b = Buffer.from(q.code.length > 12_000 ? `${q.code.slice(0, 12_000)}\n… (gekürzt)` : q.code); at = [off, b.length]; bufs.push(b); off += b.length; }
  return { t: q.t, k: q.k, n: q.name, f: q.file, l: q.line, z: q.lines, x: Math.round(X[i]), y: Math.round(Y[i]), ...(q.doc ? { d: q.doc } : {}), ...(q.sig ? { g: q.sig } : {}), ...(q.exp ? { e: 1 } : {}), ...(at ? { c: at } : {}) };
});
const save = (f, d) => { fs.writeFileSync(`${f}.tmp`, d); fs.renameSync(`${f}.tmp`, f); };
save(path.join(OUT, "code-graph.src"), Buffer.concat(bufs));
save(path.join(OUT, "code-graph.json"), JSON.stringify({ made: new Date().toISOString(), files: files.length + shFiles.length, lines: sources.reduce((s, f) => s + f.getLineStarts().length, 0), nodes: out, edges: E, islands: islands.map((a) => ({ key: a.key, x: Math.round(a.x), y: Math.round(a.y), r: Math.round(a.r) })) }));
const cnt = {}; for (const q of N) cnt[q.k] = (cnt[q.k] ?? 0) + 1; const ek = {}; for (const e of E) ek[e[2]] = (ek[e[2]] ?? 0) + 1;
console.log(files.length, "Dateien", n, "Knoten", E.length, "Verbindungen", cnt, ek);
console.log("größte:", [...deg].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([q, d]) => `${q.name} ${d}`).join(", "));
console.log("extern:", N.filter((q) => q.t === "ext").map((q) => q.name).join(" "));
console.log("Tabellen/Dateien:", N.filter((q) => q.t === "data").map((q) => q.name).join(" "));
