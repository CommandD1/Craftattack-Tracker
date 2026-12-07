"use client";

import { numberFmt } from "@/lib/format";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AREAS, areasOf, type Edge, type Graph, type Kind, type Node } from "./areas";
import { AreaMap, FlowMap } from "./CodeMap";

type Mode = "nah" | "hinter" | "vor";
/** Bereiche → Ablauf ab einem Punkt → ganzes Netz */
type View = "karte" | "ablauf" | "netz";

/** Farben auf Farbfehlsichtigkeit geprüft (drei Töne + zwei neutrale); die Form unterscheidet zusätzlich */
const KINDS: { t: Kind; label: string; color: string; hint: string }[] = [
  { t: "code", label: "Funktionen", color: "#338ced", hint: "Funktionen, Komponenten und Skript-Abläufe" },
  { t: "obj", label: "Objekte", color: "#8d8494", hint: "Typen, Klassen und Konstanten" },
  { t: "url", label: "URLs", color: "#ffffff", hint: "Seiten und Schnittstellen der Website" },
  { t: "data", label: "Tabellen und Dateien", color: "#d28e05", hint: "Datenbank-Tabellen und Datendateien" },
  { t: "ext", label: "Externe Dienste", color: "#e24d8b", hint: "Twitch, YouTube, craftattack.one, …" },
];
/** Rand der Inseln je Spalte der Landkarte (code.css .cm-box) */
const ISLAND: Record<number, string> = { 0: "#8d8494", 1: "#338ced", 2: "#d28e05", 3: "#e24d8b" };
const COLOR = Object.fromEntries(KINDS.map((k) => [k.t, k.color])) as Record<Kind, string>;
const OUT: Record<string, string> = { c: "ruft auf", u: "benutzt", r: "liest", w: "schreibt", l: "verlinkt", f: "fragt ab", s: "startet" };
const IN: Record<string, string> = { c: "aufgerufen von", u: "benutzt von", r: "gelesen von", w: "geschrieben von", l: "verlinkt von", f: "abgefragt von", s: "gestartet von" };
const MODES: { m: Mode; label: string; hint: string }[] = [
  { m: "nah", label: "Direkt verbunden", hint: "Nur die direkten Nachbarn" },
  { m: "hinter", label: "Alles dahinter", hint: "Alles, was der gewählte Punkt direkt oder über andere benutzt" },
  { m: "vor", label: "Alles davor", hint: "Alles, was den gewählten Punkt direkt oder über andere benutzt" },
];
const STARTS = ["url:/spieler/<id>", "data:events", "ext:craftattack.one", "code:faces-hourly.sh", "data:scan_frames", "code:getDb"];

function shape(c: CanvasRenderingContext2D, t: Kind, x: number, y: number, r: number) {
  c.beginPath();
  if (t === "url") {
    const q = r * 1.25;
    c.moveTo(x, y - q);
    c.lineTo(x + q, y);
    c.lineTo(x, y + q);
    c.lineTo(x - q, y);
    c.closePath();
  } else if (t === "data") c.rect(x - r, y - r, 2 * r, 2 * r);
  else if (t === "ext") {
    const q = r * 1.3;
    c.moveTo(x, y - q);
    c.lineTo(x + q, y + q * 0.8);
    c.lineTo(x - q, y + q * 0.8);
    c.closePath();
  } else c.arc(x, y, t === "obj" ? r * 0.8 : r, 0, 7);
}

function Mark({ t }: { t: Kind }) {
  return (
    <svg className="cg-mark" viewBox="-7 -7 14 14" width={14} height={14} aria-hidden="true" fill={COLOR[t]} stroke="#16120f">
      {t === "url" ? <path d="M0-6L6 0 0 6-6 0z" /> : t === "data" ? <rect x={-5} y={-5} width={10} height={10} /> : t === "ext" ? <path d="M0-6L6 5H-6z" /> : <circle r={t === "obj" ? 4 : 5} />}
    </svg>
  );
}

/** Kommentare und Zeichenketten leicht abgesetzt, mehr Einfärbung braucht es zum Lesen nicht */
function Source({ text }: { text: string }) {
  return (
    <pre className="cg-src" tabIndex={0}>
      <code>
        {text.split(/(\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*)/g).map((p, i) => (i % 2 ? <i key={i}>{p}</i> : p))}
      </code>
    </pre>
  );
}

/** Nachbarn eines Punkts, nach Art der Verbindung gruppiert, stark vernetzte zuerst */
function Links({ list, side, names, nodes, rad, onPick }: { list: Edge[]; side: 0 | 1; names: Record<string, string>; nodes: Node[]; rad: number[]; onPick: (i: number) => void }) {
  const by = new Map<string, number[]>();
  for (const e of list) (by.get(e[2]) ?? by.set(e[2], []).get(e[2])!).push(e[side]);
  return [...by].map(([k, ids]) => (
    <details key={k} open={ids.length <= 25}>
      <summary>
        {names[k]} <b>{numberFmt.format(ids.length)}</b>
      </summary>
      <ul>
        {ids
          .sort((a, b) => rad[b] - rad[a])
          .map((i) => (
            <li key={i}>
              <button type="button" onClick={() => onPick(i)} title={nodes[i].d ?? nodes[i].k}>
                <Mark t={nodes[i].t} /> {nodes[i].n}
              </button>
            </li>
          ))}
      </ul>
    </details>
  ));
}

/** Inhalt eines Bereichs: Adressen zuerst, dann Funktionen und Objekte je Datei */
function AreaPanel({ g, area, areaKey, rad, onPick }: { g: Graph; area: string[]; areaKey: string; rad: number[]; onPick: (i: number) => void }) {
  const info = AREAS.find((a) => a.key === areaKey)!;
  const by = new Map<string, number[]>();
  g.nodes.forEach((n, i) => {
    if (area[i] !== areaKey) return;
    const k = n.t === "url" ? "Adressen" : n.f.replace(/^scan:/, "") || info.label;
    (by.get(k) ?? by.set(k, []).get(k)!).push(i);
  });
  const weight = (ids: number[]) => ids.reduce((s, i) => s + rad[i], 0);
  const list = [...by].sort((a, b) => Number(b[0] === "Adressen") - Number(a[0] === "Adressen") || weight(b[1]) - weight(a[1]));
  return (
    <>
      <p className="eyebrow">Bereich</p>
      <h2 className="cg-name">{info.label}</h2>
      <p>{info.hint}</p>
      <div className="cg-links">
        {list.map(([k, ids], x) => (
          <details key={`${areaKey}${k}`} open={x === 0 && ids.length <= 60}>
            <summary>
              {k} <b>{numberFmt.format(ids.length)}</b>
            </summary>
            <ul>
              {ids
                .sort((a, b) => rad[b] - rad[a])
                .map((i) => (
                  <li key={i}>
                    <button type="button" onClick={() => onPick(i)} title={g.nodes[i].d ?? g.nodes[i].k}>
                      <Mark t={g.nodes[i].t} /> {g.nodes[i].n}
                    </button>
                  </li>
                ))}
            </ul>
          </details>
        ))}
      </div>
    </>
  );
}

export function CodeGraph({ endpoint }: { endpoint: string }) {
  const [g, setG] = useState<Graph | null>(null);
  const [fail, setFail] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [past, setPast] = useState<number[]>([]);
  const [view, setView] = useState<View>("karte");
  const [areaKey, setAreaKey] = useState<string | null>(null);
  const [root, setRoot] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("nah");
  const [off, setOff] = useState<Set<Kind>>(new Set());
  const [q, setQ] = useState("");
  const [src, setSrc] = useState<{ i: number; text: string } | null>(null);
  const [tip, setTip] = useState<{ i: number; x: number; y: number; left: boolean } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cam = useRef({ x: 0, y: 0, k: 0 });
  const raf = useRef(0);

  useEffect(() => {
    let live = true;
    fetch(endpoint)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: Graph) => live && setG(j))
      .catch(() => live && setFail(true));
    return () => {
      live = false;
    };
  }, [endpoint]);

  const { outs, ins, rad, top } = useMemo(() => {
    const n = g?.nodes.length ?? 0;
    const outs: Edge[][] = Array.from({ length: n }, () => []);
    const ins: Edge[][] = Array.from({ length: n }, () => []);
    for (const e of g?.edges ?? []) {
      outs[e[0]].push(e);
      ins[e[1]].push(e);
    }
    const deg = outs.map((o, i) => o.length + ins[i].length);
    return { outs, ins, rad: deg.map((d) => 3 + Math.sqrt(d) * 1.1), top: deg.map((_, i) => i).sort((a, b) => deg[b] - deg[a]) };
  }, [g]);

  const area = useMemo(() => (g ? areasOf(g) : []), [g]);

  // Alles erreichbar ab dem gewählten Punkt: Punkt → Schritte
  const reach = useCallback(
    (from: number, m: Mode) => {
      const d = new Map([[from, 0]]);
      // migrate() legt beim Start alle Tabellen an und hängt an getDb: darüber hinge jede Funktion an jeder Tabelle
      const setup = m === "nah" ? -1 : (g?.nodes.findIndex((x) => x.n === "migrate" && x.f === "lib/db.ts") ?? -1);
      let cur = [from];
      for (let s = 1; cur.length && (m !== "nah" || s === 1); s++) {
        const next: number[] = [];
        for (const i of cur) {
          const ids = [...(m !== "vor" ? outs[i].filter((e) => e[1] !== setup).map((e) => e[1]) : []), ...(m !== "hinter" ? ins[i].filter((e) => e[0] !== setup && (s === 1 || e[2] !== "l")).map((e) => e[0]) : [])];
          for (const id of ids) {
            if (d.has(id)) continue;
            d.set(id, s);
            next.push(id);
          }
        }
        // Links auf andere Seiten sind Endpunkte: sonst hinge über „verlinkt“ immer alles an allem
        cur = m === "hinter" ? next.filter((i) => g!.nodes[i].t !== "url") : next;
      }
      return d;
    },
    [outs, ins, g],
  );
  const lit = useMemo(() => (sel === null || !g ? null : reach(sel, mode)), [sel, mode, reach, g]);
  const far = useMemo(() => (sel === null || !g ? null : { hinter: reach(sel, "hinter"), vor: reach(sel, "vor") }), [sel, reach, g]);

  const draw = useCallback(() => {
    const el = canvas.current;
    const c = el?.getContext("2d");
    if (!el || !c || !g) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
    const v = cam.current;
    const N = g.nodes;
    if (!v.k) {
      const xs = N.map((n) => n.x).sort((a, b) => a - b);
      const ys = N.map((n) => n.y).sort((a, b) => a - b);
      const at = (a: number[], p: number) => a[Math.floor((a.length - 1) * p)];
      v.k = Math.min(w / (at(xs, 0.995) - at(xs, 0.005)), h / (at(ys, 0.995) - at(ys, 0.005))) * 0.9;
      v.x = (at(xs, 0.995) + at(xs, 0.005)) / 2;
      v.y = (at(ys, 0.995) + at(ys, 0.005)) / 2;
    }
    const X = (n: Node) => (n.x - v.x) * v.k + w / 2;
    const Y = (n: Node) => (n.y - v.y) * v.k + h / 2;
    const show = (i: number) => !off.has(N[i].t) || i === sel;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = "#1b1420";
    c.fillRect(0, 0, w, h);
    // Inseln: ein Kreis je Bereich, Farbe wie die Spalte der Landkarte
    const isl = g.islands ?? [];
    for (const a of isl) {
      c.beginPath();
      c.arc((a.x - v.x) * v.k + w / 2, (a.y - v.y) * v.k + h / 2, a.r * v.k, 0, 7);
      c.fillStyle = "rgba(255,246,224,.045)";
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = ISLAND[AREAS.find((x) => x.key === a.key)?.col ?? -1] ?? "#5d5266";
      c.stroke();
    }
    const path = (list: Edge[]) => {
      c.beginPath();
      for (const [a, b] of list) {
        if (!show(a) || !show(b)) continue;
        c.moveTo(X(N[a]), Y(N[a]));
        c.lineTo(X(N[b]), Y(N[b]));
      }
      c.stroke();
    };
    c.lineWidth = 1;
    c.strokeStyle = lit ? "rgba(255,246,224,.025)" : "rgba(255,246,224,.09)";
    // Ohne Auswahl nur Linien innerhalb der Inseln kräftig, die zwischen ihnen kaum sichtbar
    if (!lit && isl.length) {
      path(g.edges.filter(([a, b]) => area[a] === area[b]));
      c.strokeStyle = "rgba(255,246,224,.016)";
      path(g.edges.filter(([a, b]) => area[a] !== area[b]));
    } else path(g.edges);
    if (lit && sel !== null) {
      // nur Wege in Blickrichtung; bei „direkt“ die Linien des gewählten Punkts
      const on = mode === "nah" ? [...outs[sel], ...ins[sel]] : g.edges.filter(([a, b]) => lit.has(a) && lit.has(b) && (mode === "hinter" ? lit.get(b) === lit.get(a)! + 1 : lit.get(a) === lit.get(b)! + 1));
      c.strokeStyle = mode === "nah" ? "rgba(255,210,63,.65)" : `rgba(255,210,63,${on.length > 900 ? 0.13 : 0.28})`;
      path(on);
    }
    const s = Math.max(0.32, Math.min(1.7, v.k ** 0.75));
    for (let i = 0; i < N.length; i++) {
      if (!show(i)) continue;
      const x = X(N[i]);
      const y = Y(N[i]);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      c.globalAlpha = !lit || lit.has(i) ? 1 : 0.13;
      c.fillStyle = COLOR[N[i].t];
      shape(c, N[i].t, x, y, Math.max(1.3, rad[i] * s));
      c.fill();
      if (i === sel) {
        c.lineWidth = 3;
        c.strokeStyle = "#ffd23f";
        c.stroke();
      }
    }
    c.globalAlpha = 1;
    // Beschriftung: wichtigste zuerst, ohne Überlappung
    c.font = "600 12px system-ui, sans-serif";
    c.textBaseline = "middle";
    c.lineJoin = "round";
    const boxes: [number, number, number, number][] = [];
    for (const a of isl) {
      const text = AREAS.find((x) => x.key === a.key)?.label ?? a.key;
      const x = (a.x - v.x) * v.k + w / 2;
      const y = (a.y - a.r - v.y) * v.k + h / 2 - 9;
      const tw = c.measureText(text).width / 2;
      if (x + tw < 0 || x - tw > w || y < 0 || y > h) continue;
      boxes.push([x - tw - 3, y - 9, x + tw + 3, y + 9]);
      c.lineWidth = 4;
      c.strokeStyle = "#1b1420";
      c.strokeText(text, x - tw, y);
      c.fillStyle = "#fff6e0";
      c.fillText(text, x - tw, y);
    }
    const named = boxes.length;
    const order = sel !== null ? [sel, ...top.filter((i) => i !== sel && lit!.has(i))] : top;
    const max = sel !== null ? 70 : v.k < 0.45 ? 0 : Math.min(160, v.k * 70);
    for (const i of order) {
      if (boxes.length - named >= max) break;
      if (!show(i)) continue;
      const x = X(N[i]) + Math.max(1.3, rad[i] * s) + 4;
      const y = Y(N[i]);
      if (x < 0 || y < 8 || x > w - 20 || y > h - 8) continue;
      const tw = c.measureText(N[i].n).width;
      if (boxes.some(([a, b, d, e]) => x < d && x + tw > a && y - 8 < e && y + 8 > b)) continue;
      boxes.push([x - 3, y - 8, x + tw + 3, y + 8]);
      c.lineWidth = 4;
      c.strokeStyle = "#1b1420";
      c.strokeText(N[i].n, x, y);
      c.fillStyle = i === sel ? "#ffd23f" : "#fff6e0";
      c.fillText(N[i].n, x, y);
    }
  }, [g, lit, sel, mode, off, outs, ins, rad, top, area]);

  const redraw = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(draw);
  }, [draw]);
  useEffect(() => {
    redraw();
    const el = canvas.current;
    if (!el) return;
    const ro = new ResizeObserver(redraw);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
    };
  }, [redraw]);

  useEffect(() => {
    panel.current?.scrollTo({ top: 0 });
  }, [sel]);

  const zoom = useCallback(
    (f: number, px?: number, py?: number) => {
      const el = canvas.current;
      const v = cam.current;
      if (!el || !v.k) return;
      const dx = (px ?? el.clientWidth / 2) - el.clientWidth / 2;
      const dy = (py ?? el.clientHeight / 2) - el.clientHeight / 2;
      const k = Math.max(0.05, Math.min(6, v.k * f));
      v.x += dx / v.k - dx / k;
      v.y += dy / v.k - dy / k;
      v.k = k;
      redraw();
    },
    [redraw],
  );
  // Mausrad zoomt nur mit Strg/Cmd oder wenn das Netz angeklickt (fokussiert) ist, sonst scrollt die Seite
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && document.activeElement !== el) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.008 : 0.0016)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom]);

  const pick = useCallback(
    (i: number | null, opts?: { back?: boolean; center?: boolean; keep?: boolean }) => {
      setTip(null);
      if (i !== null && sel !== null && i !== sel && !opts?.back) setPast((p) => [...p.slice(-30), sel]);
      setSel(i);
      setQ("");
      // Ein Punkt außerhalb des gezeigten Ablaufs wird selbst zum Start (opts.keep: Klick im Ablauf)
      if (i !== null && view !== "netz" && !opts?.keep) {
        setRoot(i);
        setView("ablauf");
      }
      if (i !== null && opts?.center !== false && g) {
        const v = cam.current;
        v.x = g.nodes[i].x;
        v.y = g.nodes[i].y;
        v.k = Math.max(v.k, 0.8);
      }
    },
    [g, sel, view],
  );

  const hit = (px: number, py: number, touch: boolean) => {
    const el = canvas.current;
    if (!el || !g) return null;
    const v = cam.current;
    const s = Math.max(0.32, Math.min(1.7, v.k ** 0.75));
    let best: number | null = null;
    let bd = Infinity;
    for (let i = 0; i < g.nodes.length; i++) {
      const n = g.nodes[i];
      if (off.has(n.t) && i !== sel) continue;
      const d = Math.hypot((n.x - v.x) * v.k + el.clientWidth / 2 - px, (n.y - v.y) * v.k + el.clientHeight / 2 - py) - rad[i] * s + (lit && !lit.has(i) ? 6 : 0);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return bd < (touch ? 18 : 8) ? best : null;
  };
  const ptr = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);

  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!g || s.length < 2) return [];
    return g.nodes
      .map((n, i) => ({ i, p: n.n.toLowerCase() === s ? 0 : n.n.toLowerCase().startsWith(s) ? 1 : n.n.toLowerCase().includes(s) ? 2 : n.d?.toLowerCase().includes(s) || n.f.toLowerCase().includes(s) ? 3 : 9 }))
      .filter((x) => x.p < 9)
      .sort((a, b) => a.p - b.p || rad[b.i] - rad[a.i])
      .slice(0, 14);
  }, [q, g, rad]);

  const n = sel !== null && g ? g.nodes[sel] : null;
  const loadSrc = () => {
    if (!n?.c || sel === null) return;
    const i = sel;
    fetch(`${endpoint}?von=${n.c[0]}&n=${n.c[1]}`)
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((text) => setSrc({ i, text }))
      .catch(() => setSrc({ i, text: "Quelltext nicht ladbar." }));
  };
  const count = (d: Map<number, number>) => {
    const c: Record<Kind, number> = { code: 0, obj: 0, url: 0, data: 0, ext: 0 };
    for (const i of d.keys()) if (i !== sel) c[g!.nodes[i].t]++;
    return c;
  };
  const sumUp = (d: Map<number, number>) => {
    const c = count(d);
    const parts = KINDS.filter((k) => c[k.t]).map((k) => `${numberFmt.format(c[k.t])} ${k.label}`);
    return parts.length ? parts.join(", ") : "nichts";
  };

  if (fail)
    return (
      <section className="block">
        <div className="wrap">
          <p>Das Code-Netz ist noch nicht erzeugt (scripts/code-graph.mjs).</p>
        </div>
      </section>
    );
  return (
    <section className="block">
      <div className="wrap">
        <div className="cg-bar">
          <div className="cg-search">
            <label className="sr-only" htmlFor="cg-q">
              Suchen
            </label>
            <input
              id="cg-q"
              type="search"
              value={q}
              placeholder="Suchen: getDb, /raids, events, twitch …"
              autoComplete="off"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && found[0]) pick(found[0].i);
                if (e.key === "Escape") setQ("");
              }}
            />
            {found.length > 0 && (
              <ul className="cg-found">
                {found.map(({ i }) => (
                  <li key={i}>
                    <button type="button" onClick={() => pick(i)}>
                      <Mark t={g!.nodes[i].t} /> <b>{g!.nodes[i].n}</b> <small>{g!.nodes[i].f || g!.nodes[i].k}</small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="cg-kinds" role="group" hidden={view !== "netz"} aria-label="Ein- und ausblenden">
            {KINDS.map((k) => (
              <button
                key={k.t}
                type="button"
                title={k.hint}
                aria-pressed={!off.has(k.t)}
                onClick={() =>
                  setOff((o) => {
                    const s = new Set(o);
                    if (!s.delete(k.t)) s.add(k.t);
                    return s;
                  })
                }
              >
                <Mark t={k.t} /> {k.label} {g && <small>{numberFmt.format(g.nodes.filter((x) => x.t === k.t).length)}</small>}
              </button>
            ))}
          </div>
        </div>
        <div className="cg-modes cg-views" role="group" aria-label="Ansicht">
          <button
            type="button"
            aria-pressed={view === "karte"}
            onClick={() => {
              setView("karte");
              pick(null);
            }}
          >
            1 Bereiche
          </button>
          <button
            type="button"
            aria-pressed={view === "ablauf"}
            disabled={!g}
            onClick={() => {
              const i = sel ?? root ?? g!.nodes.findIndex((x) => x.t === "url" && x.n === "/twitch");
              setRoot(i);
              setSel(i);
              setView("ablauf");
            }}
          >
            2 Ablauf{view === "ablauf" && root !== null && g ? `: ${g.nodes[root].n}` : " einer Seite"}
          </button>
          <button type="button" aria-pressed={view === "netz"} onClick={() => setView("netz")}>
            3 Ganzes Netz
          </button>
        </div>
        <div className="cg-layout">
          {view !== "netz" && (
            <div className="cg-stage cg-stage--map">
              {!g ? (
                <p className="cg-load">Wird geladen …</p>
              ) : view === "ablauf" && root !== null ? (
                <FlowMap key={root} g={g} area={area} root={root} sel={sel ?? root} onPick={(i) => pick(i, { keep: true })} />
              ) : (
                <AreaMap
                  g={g}
                  area={area}
                  sel={areaKey}
                  onArea={(k) => {
                    setAreaKey(k === areaKey ? null : k);
                    setSel(null);
                  }}
                />
              )}
            </div>
          )}
          <div className="cg-stage" hidden={view !== "netz"}>
            <canvas
              ref={canvas}
              tabIndex={0}
              role="img"
              aria-label="Netz aus Funktionen, Objekten, URLs, Tabellen und Diensten. Alle Punkte sind auch über die Suche und die Listen daneben erreichbar."
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                if (!ptr.current.size) moved.current = 0;
                ptr.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              }}
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const p = ptr.current.get(e.pointerId);
                if (!p) {
                  if (e.pointerType !== "mouse") return;
                  const i = hit(e.clientX - r.left, e.clientY - r.top, false);
                  setTip(i === null ? null : { i, x: e.clientX - r.left, y: e.clientY - r.top, left: e.clientX - r.left > r.width / 2 });
                  return;
                }
                const other = [...ptr.current].find(([id]) => id !== e.pointerId)?.[1];
                const dx = e.clientX - p.x;
                const dy = e.clientY - p.y;
                moved.current += Math.abs(dx) + Math.abs(dy);
                if (other) zoom(Math.hypot(e.clientX - other.x, e.clientY - other.y) / Math.max(1, Math.hypot(p.x - other.x, p.y - other.y)), (e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top);
                else if (moved.current > 4) {
                  cam.current.x -= dx / cam.current.k;
                  cam.current.y -= dy / cam.current.k;
                  setTip(null);
                  redraw();
                }
                ptr.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              }}
              onPointerUp={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const tap = ptr.current.size === 1 && moved.current <= (e.pointerType === "touch" ? 12 : 4);
                ptr.current.delete(e.pointerId);
                if (tap) pick(hit(e.clientX - r.left, e.clientY - r.top, e.pointerType === "touch"), { center: false });
              }}
              onPointerCancel={(e) => ptr.current.delete(e.pointerId)}
              onPointerLeave={() => setTip(null)}
              onKeyDown={(e) => {
                const v = cam.current;
                const step = 80 / (v.k || 1);
                if (e.key === "Escape") return pick(null);
                if (e.key === "+" || e.key === "-") return zoom(e.key === "+" ? 1.3 : 1 / 1.3);
                const m = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
                if (!m) return;
                e.preventDefault();
                v.x += m[0];
                v.y += m[1];
                redraw();
              }}
            />
            {!g && <p className="cg-load">Netz wird geladen …</p>}
            {tip && g && (
              <div className="cg-tip" style={{ left: tip.x, top: tip.y }} data-left={tip.left ? "" : undefined}>
                <b>{g.nodes[tip.i].n}</b>
                <span>
                  {g.nodes[tip.i].k} · {numberFmt.format(outs[tip.i].length + ins[tip.i].length)} Verbindungen
                </span>
              </div>
            )}
            <div className="cg-zoom">
              <button type="button" aria-label="Vergrößern" onClick={() => zoom(1.5)}>
                +
              </button>
              <button type="button" aria-label="Verkleinern" onClick={() => zoom(1 / 1.5)}>
                −
              </button>
              <button
                type="button"
                onClick={() => {
                  cam.current.k = 0;
                  redraw();
                }}
              >
                Alles zeigen
              </button>
            </div>
          </div>
          <div className="box cg-panel" data-tone="white" ref={panel} aria-live="polite">
            {n && far ? (
              <>
                <p className="cg-nav">
                  {past.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        pick(past[past.length - 1], { back: true });
                        setPast((p) => p.slice(0, -1));
                      }}
                    >
                      ← Zurück
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      pick(null);
                      setPast([]);
                    }}
                  >
                    Auswahl aufheben
                  </button>
                </p>
                <p className="eyebrow">
                  <Mark t={n.t} /> {n.k}
                </p>
                <h2 className="cg-name">{n.n}</h2>
                {n.f && (
                  <p className="cg-file">
                    {n.f.replace(/^scan:/, "Scan-Projekt: ")}
                    {n.l > 1 && `:${n.l}`}
                    {n.z > 0 && ` · ${numberFmt.format(n.z)} ${n.z === 1 ? "Zeile" : "Zeilen"}`}
                  </p>
                )}
                {n.d && <p>{n.d}</p>}
                {n.g && <code className="cg-sig">{n.g}</code>}
                {view === "ablauf" && sel !== root && (
                  <button type="button" className="btn btn--small" onClick={() => setRoot(sel)}>
                    Ablauf ab hier zeigen
                  </button>
                )}
                <div className="cg-modes" role="group" aria-label="Im Netz hervorheben" hidden={view !== "netz"}>
                  {MODES.map((m) => (
                    <button key={m.m} type="button" title={m.hint} aria-pressed={mode === m.m} onClick={() => setMode(m.m)}>
                      {m.label}
                    </button>
                  ))}
                </div>
                <p className="cg-sum">
                  <b>Dahinter stecken:</b> {sumUp(far.hinter)}.
                  <br />
                  <b>Davon hängen ab:</b> {sumUp(far.vor)}.
                </p>
                {n.c &&
                  (src?.i === sel ? (
                    <Source text={src.text} />
                  ) : (
                    <button type="button" className="btn btn--small" onClick={loadSrc}>
                      Code ansehen
                    </button>
                  ))}
                <div className="cg-links">
                  <Links key={`o${sel}`} list={outs[sel!]} side={1} names={OUT} nodes={g!.nodes} rad={rad} onPick={pick} />
                  <Links key={`i${sel}`} list={ins[sel!]} side={0} names={IN} nodes={g!.nodes} rad={rad} onPick={pick} />
                </div>
              </>
            ) : view === "karte" && g && areaKey ? (
              <AreaPanel g={g} area={area} areaKey={areaKey} rad={rad} onPick={pick} />
            ) : view === "karte" ? (
              <>
                <h2 className="t-3">So liest du die Karte</h2>
                <p>Links steht, was Besucher sehen. Rechts laufen die Sammler. In der Mitte liegen die Daten: Rechts wird geschrieben, links gelesen.</p>
                <p>
                  Klick einen Bereich an, dann siehst du nur seine Verbindungen und hier seinen Inhalt. Klick dort eine Seite oder Funktion an, dann siehst du ihren Ablauf bis zu den Tabellen.
                </p>
                <p className="muted">
                  Ohne Auswahl sind nur die kräftigsten Verbindungen gezeichnet. Helfer wie <code>num</code> (schreibt 1234 als 1.234) und Typen wie <code>TrackerEvent</code> (Form eines Ereignisses)
                  stecken überall und sind hier ausgeblendet.
                </p>
                {g && (
                  <button type="button" className="btn btn--small" onClick={() => setAreaKey("helfer")}>
                    Helfer und Typen ansehen
                  </button>
                )}
              </>
            ) : (
              <>
                <h2 className="t-3">Überblick</h2>
                {g && (
                  <p>
                    <b>{numberFmt.format(g.nodes.length)}</b> Bausteine und <b>{numberFmt.format(g.edges.length)}</b> Verbindungen aus {numberFmt.format(g.files)} Dateien mit {numberFmt.format(g.lines)} Zeilen. Jeder
                    Kreis ist ein Bereich, große Punkte sind besonders stark vernetzt. Beim Heranzoomen erscheinen die Namen.
                  </p>
                )}
                <p>Gute Startpunkte:</p>
                <ul className="cg-list">
                  {STARTS.map((s) => {
                    const k = s.slice(0, s.indexOf(":"));
                    const i = g?.nodes.findIndex((x) => x.t === k && x.n === s.slice(k.length + 1)) ?? -1;
                    return i < 0 ? null : (
                      <li key={s}>
                        <button type="button" onClick={() => pick(i)}>
                          <Mark t={g!.nodes[i].t} /> {g!.nodes[i].n}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <p>Am stärksten vernetzt:</p>
                <ul className="cg-list">
                  {top.slice(0, 12).map((i) => (
                    <li key={i}>
                      <button type="button" onClick={() => pick(i)}>
                        <Mark t={g!.nodes[i].t} /> {g!.nodes[i].n} <small>{numberFmt.format(outs[i].length + ins[i].length)}</small>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="muted">
                  Ziehen verschiebt, Mausrad zoomt nach einem Klick ins Netz.
                  {g && ` Stand ${new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }).format(new Date(g.made))}.`}
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
