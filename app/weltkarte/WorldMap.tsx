"use client";

import { momentHref, momentHrefAt } from "@/lib/media/momentHref";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent } from "react";
import { House, MousePointerClick, Move, Skull, ZoomIn } from "lucide-react";
import { Head } from "@/components/Head";
import { Seg } from "@/components/Seg";
import { dayDmFmt, dayTimeFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import Link from "next/link";
import { playerHref } from "@/lib/ui/playerHref";
import { type BasePin, type DeathPin, type MarkSel, baseShown, deathShown, drawMarks, nearestMark } from "./worldDraw";
import { draw, fitView, type Waypoint, type WorldTiles, HEAD, nearest, nextTime, parsePoints, placeAt, playerColor, type MapPlayer, type Mode, type Points, type Scene, type View } from "./worldDraw";

/**
 * Karte der gelesenen Koordinaten: Heatmap, Wege oder Zeitraffer, je Dimension, mit Spieler- und Zeitauswahl.
 * Ziehen verschiebt, Strg/⌘ + Mausrad und zwei Finger zoomen, ein Klick zeigt den Punkt mit Link zum VOD.
 */

const DIMS = [
  { key: "0", label: "Oberwelt" },
  { key: "1", label: "Nether" },
  { key: "2", label: "End" },
] as const;
const MODES: { key: Mode; label: string }[] = [
  { key: "heat", label: "Heatmap" },
  { key: "ways", label: "Wege" },
  { key: "lapse", label: "Zeitraffer" },
];
const SPEEDS = [
  { key: "60", label: "1 min/s" },
  { key: "600", label: "10 min/s" },
  { key: "3600", label: "1 h/s" },
] as const;
const DAY = 86_400;
const clampK = (k: number) => Math.max(0.005, Math.min(8, k));

export function WorldMap({
  endpoint,
  n,
  days,
  until: last,
  vods,
  players,
  initial,
  world,
  deaths = [],
  bases = [],
  focus,
  deathsOn = false,
}: {
  endpoint: string;
  n: number;
  days: number[];
  until: number;
  vods: [string, number][];
  players: MapPlayer[];
  /** Spieler-ID, vorgewählt (?spieler=) */
  initial?: string;
  /** Rekonstruierte Oberwelt: Kachelliste und Adresse der Kacheln */
  world?: { one: string[]; eight: string[]; waypoints?: Waypoint[]; base: string } | null;
  /** Tode (Ort kurz davor) und Basen */
  deaths?: DeathPin[];
  bases?: BasePin[];
  /** Startansicht auf eine Stelle (?x=&z=, ?tod=, ?basis=) statt auf alle Punkte */
  focus?: { x: number; z: number; dim: number; sel?: MarkSel };
  /** Tode von Anfang an zeigen (?tode=1) */
  deathsOn?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>(focus ? { x: focus.x, z: focus.z, k: 1.2 } : { x: 0, z: 0, k: 0.15 });
  const focusPending = useRef(!!focus);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const frame = useRef(0);
  const [points, setPoints] = useState<Points | null>(null);
  const [failed, setFailed] = useState(false);
  const [dim, setDim] = useState(focus?.dim ?? 0);
  const [mark, setMark] = useState<MarkSel>(focus?.sel ?? null);
  const [showDeaths, setShowDeaths] = useState(deathsOn || focus?.sel?.kind === "tod");
  const [showBases, setShowBases] = useState(true);
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set(players.flatMap((p, i) => (p.id === initial ? [i] : []))));
  const [mode, setMode] = useState<Mode>(initial ? "ways" : "heat");
  const [d0, setD0] = useState(0);
  const [d1, setD1] = useState(days.length - 1);
  const [now, setNow] = useState(days[0] ?? 0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]["key"]>("600");
  const [hover, setHover] = useState(-1);
  const [cursor, setCursor] = useState<{ x: number; z: number } | null>(null);
  const [sel, setSel] = useState(-1);
  const [showWorld, setShowWorld] = useState(true);
  const [showWp, setShowWp] = useState(true);
  const wps = useMemo(() => world?.waypoints ?? [], [world]);
  const tiles = useMemo<WorldTiles | null>(
    () => (world && (world.one.length || world.eight.length) ? { one: new Set(world.one), eight: new Set(world.eight), href: (l, x, z) => `${world.base}/${l}_${x}_${z}` } : null),
    [world],
  );

  const from = days[d0] ?? 0;
  const until = days[d1 + 1] ?? last + 1;
  const time = Math.max(from, Math.min(until - 1, now));
  const scene = useMemo<Scene>(() => ({ mode, dim, picked, from, until, now: time }), [mode, dim, picked, from, until, time]);
  const order = useMemo(() => players.map((p, i) => ({ ...p, i })).filter((p) => p.n > 0).sort((a, b) => b.n - a.n), [players]);

  useEffect(() => {
    const stop = new AbortController();
    fetch(endpoint, { signal: stop.signal })
      .then((r) => (r.ok && r.body ? new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => setPoints(parsePoints(b, n, players.length)))
      .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, [endpoint, n, players.length]);

  const paintRef = useRef<() => void>(() => {});
  const repaint = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(() => paintRef.current());
  }, []);
  const paint = useEffectEvent(() => {
    frame.current = 0;
    const c = canvas.current;
    if (!c || !points) return;
    const r = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) {
      c.width = Math.round(w * r);
      c.height = Math.round(h * r);
    }
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(r, 0, 0, r, 0, 0);
    draw(g, points, players, scene, view.current, w, h, sel >= 0 ? sel : hover, repaint, showWorld ? tiles : null, showWp ? wps : null);
    drawMarks(g, players, scene, view.current, w, h, showDeaths ? deaths : null, showBases ? bases : null, mark, repaint);
  });
  const fit = useCallback(
    (s: Scene) => {
      const c = canvas.current;
      if (c && points) view.current = fitView(points, s, c.clientWidth, c.clientHeight);
      repaint();
    },
    [points, repaint],
  );

  useEffect(() => {
    paintRef.current = () => paint();
  }, []);
  useEffect(repaint, [points, scene, hover, sel, repaint, showWorld, tiles, showWp, wps, mark, showDeaths, showBases]);

  // Startansicht, sobald die Daten da sind und bei jedem Wechsel der Dimension
  const start = useEffectEvent(() => {
    // Angesteuerte Stelle (Link von Ereignis, Profil, Unterwegs): einmal dort bleiben statt alles zu zeigen
    if (focusPending.current) {
      focusPending.current = false;
      repaint();
      return;
    }
    fit(scene);
  });
  useEffect(() => {
    if (points) start();
  }, [points, dim]);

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

  // Zeitraffer: läuft mit der Bildrate, überspringt Zeiten ohne Punkte
  const advance = useEffectEvent((dt: number) => {
    if (!points) return;
    const t = nextTime(points, scene, time + dt * Number(speed));
    if (t >= until) setPlaying(false);
    else setNow(t);
  });
  const running = playing && mode === "lapse";
  useEffect(() => {
    if (!running) return;
    let prev = performance.now(), id = 0;
    const tick = (t: number) => {
      if (t - prev >= 40) {
        advance(Math.min(0.25, (t - prev) / 1000));
        prev = t;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running]);

  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const block = (p: { x: number; y: number }, c: HTMLCanvasElement) => ({ x: view.current.x + (p.x - c.clientWidth / 2) / view.current.k, z: view.current.z + (p.y - c.clientHeight / 2) / view.current.k });
  const find = (b: { x: number; z: number }) => (points ? nearest(points, scene, b.x, b.z, (mode === "lapse" ? HEAD : 10) / view.current.k) : -1);

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!pointers.current.size) moved.current = false;
    pointers.current.set(e.pointerId, at(e));
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = at(e), old = pointers.current.get(e.pointerId);
    if (!old) {
      const b = block(p, e.currentTarget);
      setCursor(b);
      setHover(find(b));
      return;
    }
    if (!moved.current && Math.hypot(p.x - old.x, p.y - old.y) < 4) return;
    moved.current = true;
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    const v = view.current;
    if (other) {
      const a = Math.hypot(old.x - other.x, old.y - other.y), b = Math.hypot(p.x - other.x, p.y - other.y);
      view.current = { ...v, x: v.x - (p.x - old.x) / 2 / v.k, z: v.z - (p.y - old.y) / 2 / v.k };
      if (a > 0) zoom(b / a, (p.x + other.x) / 2, (p.y + other.y) / 2);
    } else view.current = { ...v, x: v.x - (p.x - old.x) / v.k, z: v.z - (p.y - old.y) / v.k };
    pointers.current.set(e.pointerId, p);
    repaint();
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const had = pointers.current.delete(e.pointerId);
    if (!had || e.type !== "pointerup" || moved.current) return;
    const c = e.currentTarget, p = at(e);
    const m = nearestMark(showDeaths ? deaths : null, showBases ? bases : null, scene, view.current, c.clientWidth, c.clientHeight, p.x, p.y);
    setMark(m);
    setSel(m ? -1 : find(block(p, c)));
  };

  // Auswahl ändern: der angeklickte Punkt gehört dann evtl. nicht mehr dazu
  const reset = () => {
    setSel(-1);
    setHover(-1);
    setMark(null);
  };
  const goTo = (x: number, z: number, m: MarkSel) => {
    view.current = { x, z, k: Math.max(view.current.k, 1) };
    setSel(-1);
    setMark(m);
    repaint();
  };
  const toggle = (i: number) => {
    const s = new Set(picked);
    if (!s.delete(i)) s.add(i);
    setPicked(s);
    reset();
  };
  const here = useMemo(() => {
    if (!points || mode !== "lapse") return null;
    let on = 0, away = 0;
    players.forEach((_, i) => {
      if (picked.size && !picked.has(i)) return;
      const q = placeAt(points, i, time);
      if (q) if (points.dim[q.i] === dim) on++; else away++;
    });
    return { on, away };
  }, [points, mode, picked, players, time, dim]);

  const info = (i: number) => {
    if (!points || i < 0) return null;
    const p = players[points.player[i]], [vod, t0] = vods[points.vod[i]];
    return { p, vod, off: Math.max(0, points.t[i] - t0), at: points.t[i] * 1000, when: dayTimeFmt.format(points.t[i] * 1000), pos: `${points.x[i]}, ${points.y[i]}, ${points.z[i]}` };
  };
  const hovered = info(hover), selected = info(sel);

  return (
    <div className="wm">
      <div className="wm-bar">
        <Seg label="Ansicht" items={MODES} value={mode} onPick={(m) => { setMode(m); reset(); if (m !== "lapse") setPlaying(false); }} />
        <Seg label="Dimension" items={DIMS} value={String(dim) as "0" | "1" | "2"} onPick={(k) => { setDim(Number(k)); reset(); }} />
        <div className="gb__seg" role="group" aria-label="Zoom">
          <button type="button" aria-label="Kleiner" onClick={() => zoom(1 / 1.6)}>−</button>
          <button type="button" aria-label="Größer" onClick={() => zoom(1.6)}>+</button>
          <button type="button" onClick={() => fit(scene)}>Alles zeigen</button>
        </div>
        {tiles && dim === 0 && (
          <div className="gb__seg" role="group" aria-label="Hintergrund">
            <button type="button" aria-pressed={showWorld} onClick={() => setShowWorld(!showWorld)} title="Die Oberwelt, zusammengesetzt aus den Minimaps in den Streams">
              Landschaft
            </button>
          </div>
        )}
        {(deaths.length > 0 || bases.length > 0) && (
          <div className="gb__seg" role="group" aria-label="Markierungen">
            {deaths.length > 0 && (
              <button type="button" aria-pressed={showDeaths} onClick={() => { setShowDeaths(!showDeaths); setMark(null); }} title="Wo Spieler gestorben sind: letzte gelesene Position kurz vor dem Tod">
                <Skull size={14} aria-hidden /> Tode
              </button>
            )}
            {bases.length > 0 && dim === 0 && (
              <button type="button" aria-pressed={showBases} onClick={() => { setShowBases(!showBases); setMark(null); }} title="Basis: der Ort, an dem ein Spieler an den meisten Tagen war (ohne Spawn und andere gemeinsame Orte)">
                <House size={14} aria-hidden /> Basen
              </button>
            )}
          </div>
        )}
        {wps.length > 0 && dim === 0 && (
          <div className="gb__seg" role="group" aria-label="Waypoints">
            <button type="button" aria-pressed={showWp} onClick={() => setShowWp(!showWp)} title="Waypoints der Spieler, erkannt auf ihren Minimaps">
              Waypoints
            </button>
          </div>
        )}
      </div>

      <div className="wm-days">
        <label>
          Von <b>{dayDmFmt.format((from + DAY / 2) * 1000)}</b>
          <input type="range" min={0} max={days.length - 1} value={d0} onChange={(e) => { const k = Number(e.target.value); setD0(k); setD1(Math.max(d1, k)); reset(); }} />
        </label>
        <label>
          Bis <b>{dayDmFmt.format((days[d1] + DAY / 2) * 1000)}</b>
          <input type="range" min={0} max={days.length - 1} value={d1} onChange={(e) => { const k = Number(e.target.value); setD1(k); setD0(Math.min(d0, k)); reset(); }} />
        </label>
      </div>

      {mode === "lapse" && (
        <div className="wm-lapse">
          <div className="gb__seg">
            <button type="button" aria-pressed={playing} disabled={!points} onClick={() => { if (!playing && points && nextTime(points, scene, time + 60) >= until) setNow(from); setPlaying(!playing); }}>
              {playing ? "Pause" : "Start"}
            </button>
          </div>
          <Seg label="Tempo" items={SPEEDS} value={speed} onPick={setSpeed} />
          <label className="wm-lapse__time">
            <b>{dayTimeFmt.format(time * 1000)}</b>
            <input type="range" min={from} max={until - 1} step={60} value={time} onChange={(e) => setNow(Number(e.target.value))} />
          </label>
        </div>
      )}

      <div className="wm-map">
        <canvas ref={canvas} role="img" aria-label="Karte der Positionen" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => { setHover(-1); setCursor(null); }} />
        {!points && <p className="wm-note">{failed ? "Die Karte konnte nicht geladen werden." : "Karte wird geladen …"}</p>}
        <p className="wm-read" aria-hidden="true">
          {hovered ? `${hovered.p.name} · ${hovered.when} · ${hovered.pos}` : cursor ? `x ${Math.round(cursor.x)}, z ${Math.round(cursor.z)}` : "Norden ist oben"}
        </p>
      </div>
      <p className="wm-status" aria-live={running ? "off" : "polite"}>
        {mark?.kind === "tod" && deaths[mark.i] ? (
          <DeathInfo d={deaths[mark.i]} p={players[deaths[mark.i].pl]} />
        ) : mark?.kind === "basis" && bases[mark.i] ? (
          <BaseInfo b={bases[mark.i]} p={players[bases[mark.i].pl]} />
        ) : selected ? (
          <>
            <Link href={playerHref(selected.p.id)}><b>{selected.p.name}</b></Link> · {selected.when} · {selected.pos}
            {/* Über /moment: VOD, sonst YouTube oder Clip; Live-Mitschnitte (Kanäle ohne VOD, ID live-…) nur über Spieler + Zeit */}
            <>
                {" · "}
                <a
                  href={String(selected.vod).startsWith("live-") ? momentHrefAt(selected.p.id, selected.at) : momentHref(String(selected.vod), selected.off)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Twitch-VOD, sonst YouTube oder Clip"
                >
                  Ansehen
                </a>
              </>
          </>
        ) : here ? (
          <>
            {here.on} Spieler hier{here.away > 0 && `, ${here.away} in einer anderen Dimension`}
          </>
        ) : (
          <span className="wm-hints">
            <span title="Ziehen verschiebt die Karte"><Move size={16} aria-hidden /> ziehen</span>
            <span title="Strg + Mausrad oder zwei Finger zoomen"><ZoomIn size={16} aria-hidden /> Strg + Rad</span>
            <span title="Ein Klick auf einen Punkt zeigt, wer wann dort war"><MousePointerClick size={16} aria-hidden /> Punkt = wer, wann</span>
          </span>
        )}
      </p>

      {showWp && dim === 0 && picked.size > 0 && picked.size <= 3 && (
        <WaypointList list={wps.filter((w) => order.some((p) => picked.has(p.i) && p.id === w.p))} players={players} onPick={(w) => { view.current = { x: w.x, z: w.z, k: Math.max(view.current.k, 1) }; repaint(); }} />
      )}

      {showBases && dim === 0 && bases.length > 0 && (
        <BaseList list={bases.map((b, i) => ({ b, i })).filter(({ b }) => baseShown(b, scene))} players={players} sel={mark?.kind === "basis" ? mark.i : -1} onPick={(i) => goTo(bases[i].x, bases[i].z, { kind: "basis", i })} />
      )}
      {showDeaths && picked.size > 0 && picked.size <= 3 && (
        <DeathList list={deaths.map((d, i) => ({ d, i })).filter(({ d }) => deathShown(d, scene))} players={players} sel={mark?.kind === "tod" ? mark.i : -1} onPick={(i) => goTo(deaths[i].x, deaths[i].z, { kind: "tod", i })} />
      )}

      <div className="wm-players">
        <button type="button" className="wm-chip" aria-pressed={!picked.size} onClick={() => { setPicked(new Set()); reset(); }}>
          Alle Spieler
        </button>
        {order.map((p) => (
          <button key={p.id} type="button" className="wm-chip" aria-pressed={picked.has(p.i)} title={`${num(p.n)} Positionen`} onClick={() => toggle(p.i)} style={{ borderLeftColor: playerColor(p.i) }}>
            <Head id={p.id} uuid={p.uuid} name={p.name} size={20} decorative />
            {p.name}
          </button>
        ))}
      </div>
    </div>
  );
}

const dayFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "UTC" });
/** Waypoints der gewählten Spieler; ein Klick zeigt die Stelle auf der Karte */
function WaypointList({ list, players, onPick }: { list: Waypoint[]; players: MapPlayer[]; onPick: (w: Waypoint) => void }) {
  if (!list.length) return <p className="wm-wps__none">Für diese Spieler sind keine Waypoints erkannt.</p>;
  const name = new Map(players.map((p) => [p.id, p.name]));
  const day = (d: string) => dayFmt.format(new Date(`${d}T12:00:00Z`));
  return (
    <div className="wm-wps">
      <h3 className="wm-wps__h">Waypoints</h3>
      <ul>
        {list.map((w) => (
          <li key={`${w.p}${w.x},${w.z}`}>
            <button type="button" onClick={() => onPick(w)}>
              <span className="wm-wps__dot" style={{ background: w.c }} aria-hidden />
              {name.get(w.p) ?? w.p}: x {w.x}, z {w.z}
              <span className="wm-wps__when">{w.from === w.to ? `gesehen am ${day(w.from)}` : `gesehen ${day(w.from)} bis ${day(w.to)}`}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const pos = (x: number, z: number, y?: number) => (y === undefined ? `x ${x}, z ${z}` : `x ${x}, y ${y}, z ${z}`);
const DIM_NAME = ["Oberwelt", "Nether", "End"];

function DeathInfo({ d, p }: { d: DeathPin; p: MapPlayer }) {
  return (
    <>
      <Skull size={14} aria-hidden /> <Link href={playerHref(p.id)}><b>{p.name}</b></Link> · {d.text || "gestorben"} · {dayTimeFmt.format(d.t * 1000)} · {pos(d.x, d.z, d.y)}
      {d.dim ? ` (${DIM_NAME[d.dim]})` : ""} · <Link href={`/ereignis/${encodeURIComponent(d.id)}`}>Ereignis</Link> ·{" "}
      <a href={momentHrefAt(p.id, d.t * 1000)} target="_blank" rel="noopener noreferrer" title="Twitch-VOD, sonst YouTube oder Clip">
        Ansehen
      </a>
    </>
  );
}

function BaseInfo({ b, p }: { b: BasePin; p: MapPlayer }) {
  return (
    <>
      <House size={14} aria-hidden /> Basis von <Link href={playerHref(p.id)}><b>{p.name}</b></Link> · {pos(b.x, b.z)} · <span title="Beobachtete Zeit an diesem Ort, solange live">{num(Math.round(b.hours))} h an {num(b.days)} Tagen</span> ·{" "}
      <Link href={`/unterwegs?spieler=${encodeURIComponent(p.id)}`}>Orte und Treffen</Link>
    </>
  );
}

/** Basen (gezeigte Spieler); ein Klick fährt hin, der Name führt zum Profil */
function BaseList({ list, players, sel, onPick }: { list: { b: BasePin; i: number }[]; players: MapPlayer[]; sel: number; onPick: (i: number) => void }) {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => players[a.b.pl].name.localeCompare(players[b.b.pl].name, "de"));
  return (
    <div className="wm-wps">
      <h3 className="wm-wps__h"><House size={16} aria-hidden /> Basen</h3>
      <ul>
        {sorted.map(({ b, i }) => (
          <li key={players[b.pl].id}>
            <Link href={playerHref(players[b.pl].id)} className="wm-wps__name">
              <Head id={players[b.pl].id} uuid={players[b.pl].uuid} name={players[b.pl].name} size={16} decorative /> {players[b.pl].name}
            </Link>
            <button type="button" aria-pressed={sel === i} onClick={() => onPick(i)} title="Auf der Karte zeigen">
              {pos(b.x, b.z)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Tode der gewählten Spieler im Zeitraum */
function DeathList({ list, players, sel, onPick }: { list: { d: DeathPin; i: number }[]; players: MapPlayer[]; sel: number; onPick: (i: number) => void }) {
  if (!list.length) return <p className="wm-wps__none">Keine Tode mit bekannter Position in diesem Zeitraum und dieser Dimension.</p>;
  return (
    <div className="wm-wps">
      <h3 className="wm-wps__h"><Skull size={16} aria-hidden /> Tode</h3>
      <ul>
        {list.map(({ d, i }) => (
          <li key={d.id}>
            <button type="button" aria-pressed={sel === i} onClick={() => onPick(i)} title="Auf der Karte zeigen">
              <span className="wm-wps__dot" style={{ background: playerColor(d.pl) }} aria-hidden />
              {d.text || players[d.pl].name}
              <span className="wm-wps__when">{dayTimeFmt.format(d.t * 1000)}</span>
            </button>
            <Link href={`/ereignis/${encodeURIComponent(d.id)}`} className="wm-wps__link">Ereignis</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
