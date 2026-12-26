"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { MousePointerClick, Move, Play, ZoomIn } from "lucide-react";
import { momentHrefAt } from "@/lib/media/momentHref";
import { Seg } from "@/components/Seg";
import { dayDmFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { grid, world, type View, type WorldTiles } from "@/app/weltkarte/worldDraw";
import { McIcon } from "@/components/McIcon";
import { MINE, MINE_RATIO, RESOURCE } from "@/lib/preview/buildSitesShared";
import type { CellDetail } from "@/lib/preview/buildSites";

/** „Nur Abbau“: je Feld mindestens so viel abgebaut */
const MINE_MIN = 150;

/**
 * Baustellen-Karte: Zellen (CELL Blöcke) nach platzierten bzw. abgebauten Blöcken, über der rekonstruierten Oberwelt.
 * Zeitregler: bis zu einem Tag aufsummiert oder nur dieser Tag; Abspielen lässt die Baustellen Tag für Tag wachsen.
 */
export type Site = { x: number; z: number; dim: number; placed: number; broken: number; who: [string, number][]; from: string; to: string; kind?: string; days?: number; y?: number; blocks?: [string, string, number][] };

const DIMS = [
  { key: "0", label: "Oberwelt" },
  { key: "1", label: "Nether" },
  { key: "2", label: "End" },
] as const;
const WHAT = [
  { key: "p", label: "Gebaut", hint: "Platzierte Blöcke" },
  { key: "b", label: "Abgebaut", hint: "Abgebaute Blöcke" },
  { key: "m", label: "Nur Abbau", hint: `Felder, in denen fast nur abgebaut wird (gebaut höchstens ${MINE_RATIO * 100} %): Farmen und Rohstoffe` },
] as const;
const NOUN = { p: "gebaut", b: "abgebaut", m: "abgebaut, kaum gebaut" } as const;
const SPAN = [
  { key: "sum", label: "Bis zum Tag", hint: "Alles bis zum gewählten Tag" },
  { key: "day", label: "Nur der Tag" },
] as const;
const clampK = (k: number) => Math.max(0.01, Math.min(8, k));
const timeFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayLabel = (d: string) => dayDmFmt.format(Date.parse(`${d}T12:00:00Z`));

export function BuildMap({ cell, days, cells, sites, mines, sources, kinds, names, world: w, endpoint, players }: { endpoint: string; players: string[]; cell: number; days: string[]; cells: number[]; sites: Site[]; mines: Site[]; sources: Site[]; kinds: Record<string, number>; names: Record<string, string>; world: { one: string[]; eight: string[]; base: string; under?: { x: number; z: number; s: number } | null } | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ x: 0, z: 0, k: 0.12 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const frame = useRef(0);
  const [dim, setDim] = useState<"0" | "1" | "2">("0");
  const [what, setWhat] = useState<"p" | "b" | "m">("p");
  const [span, setSpan] = useState<"sum" | "day">("sum");
  const [day, setDay] = useState(days.length - 1);
  const [playing, setPlaying] = useState(false);
  const [showWorld, setShowWorld] = useState(true);
  const [hover, setHover] = useState<{ x: number; z: number; v: number } | null>(null);
  // angeklicktes Feld: Einzelheiten vom Server (Spieler, Tage, Blockarten im Gebiet)
  const [pick, setPick] = useState<{ x: number; z: number } | null>(null);
  const [detail, setDetail] = useState<{ key: string; d: CellDetail | null } | null>(null);
  const pickKey = pick ? `${dim},${pick.x},${pick.z},${day},${span}` : "";
  const tiles = useMemo<WorldTiles | null>(() => (w && (w.one.length || w.eight.length) ? { one: new Set(w.one), eight: new Set(w.eight), href: (l, x, z) => `${w.base}/${l}_${x}_${z}`, under: w.under ? { ...w.under, src: `${w.base}/vorkarte` } : null } : null), [w]);

  // Zellen der Ansicht: Schlüssel "cx,cz" → Wert (gebaut, abgebaut oder bei „Nur Abbau“ abgebaut, wo kaum gebaut wurde)
  const sumCells = useCallback(
    (upTo: number, only: boolean) => {
      const m = new Map<string, [number, number]>(), d = Number(dim);
      for (let i = 0; i < cells.length; i += 6) {
        if (cells[i + 1] !== d || cells[i] > upTo || (only && cells[i] !== upTo)) continue;
        const key = `${cells[i + 2]},${cells[i + 3]}`;
        const e = m.get(key) ?? m.set(key, [0, 0]).get(key)!;
        e[0] += cells[i + 4];
        e[1] += cells[i + 5];
      }
      const out = new Map<string, number>();
      for (const [key, [p, b]] of m) {
        const v = what === "p" ? p : what === "b" ? b : b >= MINE_MIN && p <= b * MINE_RATIO ? b : 0;
        if (v) out.set(key, v);
      }
      return out;
    },
    [cells, dim, what],
  );
  const shown = useMemo(() => sumCells(day, span === "day"), [sumCells, day, span]);
  // Farbskala über die ganze Staffel (sonst wird jeder frühe Tag gleich „heiß“)
  const top = useMemo(() => Math.max(1, ...sumCells(days.length - 1, false).values()), [sumCells, days.length]);
  const kindAt = useCallback((cx: number, cz: number) => kinds[`${dim},${Math.floor((cx * cell) / MINE)},${Math.floor((cz * cell) / MINE)}`] as number | undefined, [kinds, dim, cell]);
  // Legende: Ressourcen, die in der Ansicht vorkommen
  const legend = useMemo(() => {
    if (what !== "m") return [];
    const seen = new Set<number>();
    for (const key of shown.keys()) {
      const [cx, cz] = key.split(",").map(Number), k = kindAt(cx, cz);
      if (k !== undefined) seen.add(k);
    }
    return [...seen].sort((a, b) => a - b);
  }, [what, shown, kindAt]);
  const total = useMemo(() => [...shown.values()].reduce((a, b) => a + b, 0), [shown]);

  const repaintRef = useRef<() => void>(() => {});
  const repaint = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(() => repaintRef.current());
  }, []);
  const paint = useEffectEvent(() => {
    frame.current = 0;
    const c = canvas.current;
    if (!c) return;
    const r = window.devicePixelRatio || 1, cw = c.clientWidth, ch = c.clientHeight;
    if (c.width !== Math.round(cw * r) || c.height !== Math.round(ch * r)) [c.width, c.height] = [Math.round(cw * r), Math.round(ch * r)];
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(r, 0, 0, r, 0, 0);
    g.fillStyle = "#14111c";
    g.fillRect(0, 0, cw, ch);
    const v = view.current;
    if (tiles && showWorld && dim === "0") {
      world(g, tiles, v, cw, ch, repaint);
      g.fillStyle = "rgb(20 17 28 / 0.45)";
      g.fillRect(0, 0, cw, ch);
    }
    // nah dran durchsichtiger, damit die Landschaft darunter erkennbar bleibt
    const fade = v.k >= 1 ? 0.55 : v.k >= 0.4 ? 0.8 : 1;
    const s = Math.max(1.5, cell * v.k), hue = what === "p" ? 38 : what === "b" ? 190 : 0, ref = Math.log1p(span === "day" ? top / 8 : top);
    for (const [key, val] of shown) {
      const [cx, cz] = key.split(",").map(Number);
      const px = (cx * cell - v.x) * v.k + cw / 2, pz = (cz * cell - v.z) * v.k + ch / 2;
      if (px + s < 0 || pz + s < 0 || px > cw || pz > ch) continue;
      const f = Math.min(1, Math.log1p(val) / ref);
      // „Nur Abbau“: Farbe nach Ressource (aus den Top 10), unbekannt grau
      const rk = what === "m" ? kindAt(cx, cz) : undefined;
      g.fillStyle = what === "m" ? `hsl(${rk === undefined ? 0 : RESOURCE[rk].hue} ${rk === undefined ? 0 : 85}% ${35 + f * 35}% / ${(0.3 + f * 0.6) * fade})` : `hsl(${hue} 95% ${35 + f * 35}% / ${(0.3 + f * 0.6) * fade})`;
      g.fillRect(px, pz, s, s);
    }
    if (pick) {
      g.strokeStyle = "#ffd23f";
      g.lineWidth = 3;
      g.strokeRect((pick.x * cell - v.x) * v.k + cw / 2, (pick.z * cell - v.z) * v.k + ch / 2, s, s);
    }
    if (hover) {
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      g.strokeRect((hover.x * cell - v.x) * v.k + cw / 2, (hover.z * cell - v.z) * v.k + ch / 2, s, s);
    }
    grid(g, v, cw, ch);
  });
  useEffect(() => {
    repaintRef.current = () => paint();
  }, []);
  useEffect(repaint, [shown, hover, pick, showWorld, dim, repaint]);
  // Einzelheiten laden, wenn sich Feld, Tag oder Zeitraum ändern
  useEffect(() => {
    if (!pick) return;
    const key = pickKey;
    const ctl = new AbortController();
    fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, signal: ctl.signal, body: JSON.stringify({ dim: Number(dim), cx: pick.x, cz: pick.z, upTo: day, only: span === "day", players }) })
      .then((r) => (r.ok ? (r.json() as Promise<CellDetail>) : null))
      .then((d) => setDetail({ key, d }))
      .catch(() => {});
    return () => ctl.abort();
  }, [pick, pickKey, endpoint, dim, day, span, players]);

  // Startansicht: Mitte der größten Baustellen der Dimension
  useEffect(() => {
    const c = canvas.current;
    const list = sites.filter((x) => x.dim === Number(dim)).slice(0, 6);
    if (c && list.length) {
      const xs = list.map((x) => x.x), zs = list.map((x) => x.z);
      const wide = Math.max(600, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) * 1.3;
      view.current = { x: (Math.max(...xs) + Math.min(...xs)) / 2, z: (Math.max(...zs) + Math.min(...zs)) / 2, k: clampK(Math.min(c.clientWidth, c.clientHeight) / wide) };
    }
    repaint();
  }, [dim, sites, repaint]);

  const zoom = useCallback(
    (f: number, px?: number, py?: number) => {
      const c = canvas.current;
      if (!c) return;
      const v = view.current, dx = (px ?? c.clientWidth / 2) - c.clientWidth / 2, dy = (py ?? c.clientHeight / 2) - c.clientHeight / 2;
      const k = clampK(v.k * f);
      view.current = { x: v.x + dx / v.k - dx / k, z: v.z + dy / v.k - dy / k, k };
      repaint();
    },
    [repaint],
  );
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.004), e.offsetX, e.offsetY);
    };
    c.addEventListener("wheel", wheel, { passive: false });
    const size = new ResizeObserver(repaint);
    size.observe(c);
    return () => {
      c.removeEventListener("wheel", wheel);
      size.disconnect();
    };
  }, [repaint, zoom]);

  // Abspielen: ein Tag je 0,6 s
  const step = useEffectEvent(() => {
    if (day >= days.length - 1) setPlaying(false);
    else setDay(day + 1);
  });
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => step(), 600);
    return () => clearInterval(id);
  }, [playing]);

  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!pointers.current.size) moved.current = false;
    pointers.current.set(e.pointerId, at(e));
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = at(e), old = pointers.current.get(e.pointerId), c = e.currentTarget, v = view.current;
    if (!old) {
      const bx = Math.floor((v.x + (p.x - c.clientWidth / 2) / v.k) / cell), bz = Math.floor((v.z + (p.y - c.clientHeight / 2) / v.k) / cell);
      const val = shown.get(`${bx},${bz}`) ?? 0;
      setHover(val ? { x: bx, z: bz, v: val } : null);
      return;
    }
    if (!moved.current && Math.hypot(p.x - old.x, p.y - old.y) < 4) return;
    moved.current = true;
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const a = Math.hypot(old.x - other.x, old.y - other.y), b = Math.hypot(p.x - other.x, p.y - other.y);
      view.current = { ...v, x: v.x - (p.x - old.x) / 2 / v.k, z: v.z - (p.y - old.y) / 2 / v.k };
      if (a > 0) zoom(b / a, (p.x + other.x) / 2, (p.y + other.y) / 2);
    } else view.current = { ...v, x: v.x - (p.x - old.x) / v.k, z: v.z - (p.y - old.y) / v.k };
    pointers.current.set(e.pointerId, p);
    repaint();
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const single = pointers.current.size === 1;
    pointers.current.delete(e.pointerId);
    if (!single || moved.current) return;
    // Klick ohne Ziehen: Feld auswählen (leeres Feld oder dasselbe nochmal: abwählen)
    const p = at(e), c = e.currentTarget, v = view.current;
    const bx = Math.floor((v.x + (p.x - c.clientWidth / 2) / v.k) / cell), bz = Math.floor((v.z + (p.y - c.clientHeight / 2) / v.k) / cell);
    setPick(shown.has(`${bx},${bz}`) && !(pick?.x === bx && pick?.z === bz) ? { x: bx, z: bz } : null);
  };
  const goTo = (s: Site) => {
    setDim(String(s.dim) as "0" | "1" | "2");
    requestAnimationFrame(() => {
      view.current = { x: s.x, z: s.z, k: 1.5 };
      repaint();
    });
  };
  const list = (what === "m" ? mines : sites).filter((s) => s.dim === Number(dim));
  const here = sources.filter((x) => x.dim === Number(dim));
  const lists: [string, Site[]][] = [...(what === "m" && here.length ? [["Fundorte je Ressource", here] as [string, Site[]]] : []), ...(list.length ? [[what === "m" ? "Abbaugebiete" : "Größte Baustellen", list] as [string, Site[]]] : [])];

  return (
    <div className="wm bs">
      <div className="wm-bar">
        <Seg label="Was" caption="Was" items={WHAT} value={what} onPick={setWhat} />
        <Seg label="Dimension" caption="Dimension" items={DIMS} value={dim} onPick={(k) => { setDim(k); setHover(null); setPick(null); }} />
        <div className="gb__seg" role="group" aria-label="Zoom">
          <button type="button" aria-label="Kleiner" onClick={() => zoom(1 / 1.6)}>−</button>
          <button type="button" aria-label="Größer" onClick={() => zoom(1.6)}>+</button>
        </div>
        {tiles && dim === "0" && (
          <div className="gb__seg" role="group" aria-label="Hintergrund">
            <button type="button" aria-pressed={showWorld} onClick={() => setShowWorld(!showWorld)}>Landschaft</button>
          </div>
        )}
      </div>
      <div className="wm-lapse">
        <div className="gb__seg">
          <button type="button" aria-pressed={playing} onClick={() => { if (!playing && day >= days.length - 1) setDay(0); setPlaying(!playing); }}>
            {playing ? "Pause" : "▶ Abspielen"}
          </button>
        </div>
        <Seg label="Zeitraum" items={SPAN} value={span} onPick={setSpan} />
        <label className="wm-lapse__time">
          <b>{span === "sum" ? `bis ${dayLabel(days[day])}` : dayLabel(days[day])}</b>
          <input type="range" min={0} max={days.length - 1} value={day} onChange={(e) => { setPlaying(false); setDay(Number(e.target.value)); }} />
        </label>
      </div>
      <div className="wm-map">
        <canvas ref={canvas} role="img" aria-label="Karte der Baustellen" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => setHover(null)} />
        <p className="wm-read" aria-hidden="true">
          {hover ? `x ${hover.x * cell}…${hover.x * cell + cell - 1}, z ${hover.z * cell}…${hover.z * cell + cell - 1} · ${num(hover.v)} ${NOUN[what]}${what === "m" && kindAt(hover.x, hover.z) !== undefined ? ` · ${RESOURCE[kindAt(hover.x, hover.z)!].label}` : ""}` : `${num(total)} Blöcke ${NOUN[what]}`}
        </p>
      </div>
      {pick && <CellPanel cell={cell} x={pick.x} z={pick.z} dim={DIMS[Number(dim)].label} span={span === "sum" ? `bis ${dayLabel(days[day])}` : dayLabel(days[day])} d={detail?.key === pickKey ? detail.d : undefined} names={names} onClose={() => setPick(null)} />}
      {legend.length > 0 && (
        <ul className="bs-legend" aria-label="Ressourcen">
          {legend.map((k) => (
            <li key={k} style={{ "--c": `hsl(${RESOURCE[k].hue} 85% 55%)` } as CSSProperties}>
              {RESOURCE[k].label}
            </li>
          ))}
          <li style={{ "--c": "hsl(0 0% 55%)" } as CSSProperties}>unbekannt</li>
        </ul>
      )}
      <p className="wm-hints">
        <span title="Ziehen verschiebt die Karte"><Move size={16} aria-hidden /> ziehen</span>
        <span title="Strg + Mausrad oder zwei Finger zoomen"><ZoomIn size={16} aria-hidden /> Strg + Rad</span>
        <span title="Feld anklicken: wer, wann und welche Blöcke"><MousePointerClick size={16} aria-hidden /> Feld anklicken</span>
      </p>
      {lists.map(([title, items]) => (
        <div className="bs-sites" key={title}>
          <h3 className="t-3">{title}</h3>
          <ol>
            {items.map((s) => (
              <li key={`${s.dim}:${s.x}:${s.z}`}>
                <button type="button" onClick={() => goTo(s)} title="Auf der Karte zeigen">
                  {s.kind ? (
                    <span>
                      <b>{s.kind}</b> · {num(s.broken)} abgebaut · {num(s.placed)} gebaut
                    </span>
                  ) : (
                    <span>
                      <b>{num(s.placed)}</b> gebaut · {num(s.broken)} abgebaut
                    </span>
                  )}
                  {s.blocks && s.blocks.length > 0 && (
                    <span className="bs-sites__blocks">
                      {s.blocks.map(([k, n, c]) => (
                        <span key={k} title={`${n}: ${num(c)}`}>
                          <McIcon k={k} name={n} size={18} /> {num(c)}
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="bs-sites__who">{s.who.map(([id]) => names[id] ?? id).join(", ")}</span>
                  <span className="bs-sites__when">
                    x {s.x}, z {s.z}{s.y !== undefined ? `, Höhe ${s.y}` : ""}{s.days ? ` · an ${s.days} ${s.days === 1 ? "Tag" : "Tagen"}` : ""} · {s.from === s.to ? dayLabel(s.from) : `${dayLabel(s.from)}–${dayLabel(s.to)}`}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

/** Einzelheiten zum angeklickten Feld */
function CellPanel({ cell, x, z, dim, span, d, names, onClose }: { cell: number; x: number; z: number; dim: string; span: string; d: CellDetail | null | undefined; names: Record<string, string>; onClose: () => void }) {
  const max = d ? Math.max(1, ...d.who.map(([, p, b]) => p + b)) : 1;
  const dmax = d ? Math.max(1, ...d.days.map(([, p, b]) => Math.max(p, b))) : 1;
  return (
    <div className="bs-cell" aria-live="polite">
      <div className="bs-cell__head">
        <b>
          {dim} · x {x * cell}…{x * cell + cell - 1}, z {z * cell}…{z * cell + cell - 1}
        </b>
        <span>{span}</span>
        <button type="button" onClick={onClose} aria-label="Schließen" title="Schließen">×</button>
      </div>
      {d === undefined ? (
        <p className="bs-cell__wait">lädt …</p>
      ) : !d ? (
        <p className="bs-cell__wait">Keine Daten.</p>
      ) : (
        <>
          <p className="bs-cell__figs">
            <span><i className="is-p" />{num(d.placed)} gebaut</span>
            <span><i className="is-b" />{num(d.broken)} abgebaut</span>
            {d.y !== null && <span title="mittlere Höhe beim Abbau">Höhe {d.y}</span>}
            {d.days.length > 0 && <span>an {d.days.length} {d.days.length === 1 ? "Tag" : "Tagen"}</span>}
          </p>
          <ul className="bs-cell__who">
            {d.who.slice(0, 8).map(([id, p, b]) => (
              <li key={id} title={`${names[id] ?? id}: ${num(p)} gebaut, ${num(b)} abgebaut`}>
                <span>{names[id] ?? id}</span>
                <span className="bs-cell__bar">
                  <i className="is-p" style={{ width: `${(p / max) * 100}%` }} />
                  <i className="is-b" style={{ width: `${(b / max) * 100}%` }} />
                </span>
                <span>{num(p)} / {num(b)}</span>
              </li>
            ))}
          </ul>
          {d.days.length > 1 && (
            <svg className="bs-cell__days" viewBox={`0 0 ${d.days.length * 10} 40`} preserveAspectRatio="none" role="img" aria-label="Gebaut und abgebaut je Tag">
              {d.days.map(([day, p, b], i) => (
                <g key={day}>
                  <title>{`${dayLabel(day)}: ${num(p)} gebaut, ${num(b)} abgebaut`}</title>
                  <rect x={i * 10} y={0} width={10} height={40} fill="transparent" />
                  <rect className="is-p" x={i * 10 + 1} y={40 - (p / dmax) * 40} width={4} height={(p / dmax) * 40} />
                  <rect className="is-b" x={i * 10 + 5} y={40 - (b / dmax) * 40} width={4} height={(b / dmax) * 40} />
                </g>
              ))}
            </svg>
          )}
          {d.visits.length > 0 && (
            <ul className="bs-cell__vods" aria-label="Aufzeichnungen">
              {d.visits.map(([id, a, b]) => (
                <li key={`${id}-${a}`}>
                  <a href={momentHrefAt(id, a)} target="_blank" rel="noopener noreferrer" title="Twitch-VOD, ist es gelöscht: YouTube-Upload oder Clip">
                    <Play size={14} aria-hidden /> {names[id] ?? id} · {timeFmt.format(a)}
                    {b - a >= 60_000 && <span> · {Math.round((b - a) / 60_000)} min</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {d.blocks.length > 0 && (
            <p className="bs-sites__blocks" title={`Abgebaute Blockarten im Gebiet ${MINE} × ${MINE} (aus den Top 10 der Spieler, ganze Staffel)`}>
              {d.blocks.map(([k, n, c]) => (
                <span key={k} title={`${n}: ${num(c)}`}>
                  <McIcon k={k} name={n} size={18} /> {num(c)}
                </span>
              ))}
            </p>
          )}
        </>
      )}
    </div>
  );
}
