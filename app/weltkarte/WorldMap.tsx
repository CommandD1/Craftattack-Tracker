"use client";

import { LoadBar } from "@/components/LoadBar";
import { momentHref, momentHrefAt } from "@/lib/media/momentHref";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ArrowUpDown, CalendarDays, CircleDashed, Clapperboard, ExternalLink, Eye, Flag, Flame, Footprints, Hammer, House, Landmark, Layers, MapPin, MapPinned, Maximize, Minimize, Minus, Mountain, MousePointerClick, Move, Pause, Pickaxe, Play, Plus, Route, Scan, Signpost, Skull, Timer, X, ZoomIn } from "lucide-react";
import { Seg } from "@/components/Seg";
import { Head } from "@/components/Head";
import { McIcon } from "@/components/McIcon";
import { MomentLink } from "@/components/MomentLink";
import { dayDmFmt, dayTimeFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DayLinks } from "@/components/DayLinks";
import { isoDayFmt } from "@/lib/ui/dateFormats";
import { type BasePin, type DeathPin, type MarkSel, baseShown, deathShown, drawMarks, nearestMark } from "./worldDraw";
import { areaStats, draw, fitView, type WorldTiles, HEAD, hotspots, nearest, nextTime, parsePoints, placeAt, playerColor, type MapPlayer, type Mode, type Points, type Scene, type View } from "./worldDraw";
import { PrefixTag } from "@/components/PrefixTag";
import { type Place, PlaceList } from "./PlaceList";
import { BUILD_CATS } from "@/lib/preview/buildSitesShared";
import type { CellDetail } from "@/lib/preview/buildSites";
import type { TerritoryData } from "@/lib/preview/territories";
import type { BuildLayer, Site } from "@/lib/world/buildLayer";
import type { ClipLayer, ClipPin } from "@/lib/world/worldClips";
import { BUILDINGS, buildingCenter, type Building } from "@/lib/world/buildings";
import { type BuildCell, type ClaimImage, type LayerKey, type TrailData, buildCells, buildRaster, buildingAt, buildingLabelAt, claimImage, clipAt, drawBuildings, type LabelBox, drawBuild, drawClips, drawTerritory, drawTour, drawTrails, shownCells, shownClips, territoryAt, topValue, tourAt } from "./layers";
import { TOUR, TOUR_STOPS, TOUR_VIDEO, type TourMark, type TourStop } from "@/lib/world/serverTour";
import { type Area, AreaPanel, ClipList, CatIcon, CatLegend, CatPicker, CellPanel, HotspotList, type People, PHead, SiteLists } from "./LayerPanels";
import { smoothScroll } from "@/lib/ui/reducedMotion";
import { berlinDay, berlinHour } from "@/lib/core/berlin";

/**
 * Karte der gelesenen Koordinaten: Heatmap, Wege und Zeitraffer (kombinierbar), je Dimension, mit Spieler- und
 * Zeitauswahl, dazu Tode, Basen und die Ebenen Gebiete und Baustellen. Ziehen verschiebt, Strg/⌘ + Mausrad und zwei
 * Finger zoomen. Ein Klick: Markierung oder Baustellen-Feld, sonst ein Punkt (Wege, Zeitraffer) oder die Auswertung
 * des Kreises um die Stelle (Heatmap). Ansicht und Dimension stehen in der Adresse (?ansicht=, ?dim=).
 */

const DIMS = [
  { key: 0, label: "Oberwelt", icon: "grass_block" },
  { key: 1, label: "Nether", icon: "netherrack" },
  { key: 2, label: "End", icon: "end_stone" },
] as const;
const VIEWS: { key: Mode; label: string; hint: string; Icon: typeof Flame }[] = [
  { key: "heat", label: "Heatmap", hint: "Wo am meisten gespielt wurde. Klick in die Karte: Auswertung der Stelle", Icon: Flame },
  { key: "ways", label: "Wege", hint: "Die Wege der Spieler. Klick auf einen Punkt: wer, wann, Aufnahme", Icon: Route },
  { key: "lapse", label: "Zeitraffer", hint: "Spieler als Köpfe im Zeitverlauf", Icon: Timer },
];
const SPEEDS = [
  { key: "60", label: "1 min/s" },
  { key: "600", label: "10 min/s" },
  { key: "3600", label: "1 h/s" },
] as const;
const DAY = 86_400;
/** Tag (Beginn in s, Berlin) als JJJJ-MM-TT */
const isoOf = (sec: number) => isoDayFmt.format((sec + DAY / 2) * 1000);
const clampK = (k: number) => Math.max(0.005, Math.min(8, k));
/** Radius der Gebietsauswertung: 30 Bildpunkte, 16–512 Blöcke */
const areaR = (k: number) => Math.round(Math.max(16, Math.min(512, 30 / k)));
const dayOfSec = (t: number) => berlinDay(t * 1000);
const hourOfSec = (t: number) => berlinHour(t * 1000);

/** Adresse anpassen, ohne neu zu laden (Links und Neuladen behalten die Ansicht) */
function setParam(k: string, v: string | null) {
  const u = new URL(window.location.href);
  if (v) u.searchParams.set(k, v);
  else u.searchParams.delete(k);
  window.history.replaceState(window.history.state, "", u);
}

/**
 * Ausschnitt steht hinter dem # (`#sicht=x,z,k`): So entsteht nicht für jede Kartenbewegung eine eigene Seite im
 * Seiten-Cache, und der Server baut die Karte beim Auffrischen nicht neu auf.
 */
function readSight(): View | null {
  const m = /^#sicht=(-?\d+),(-?\d+),(\d*\.?\d+)$/.exec(window.location.hash);
  return m ? { x: Number(m[1]), z: Number(m[2]), k: clampK(Number(m[3])) } : null;
}
function writeSight(v: View | null) {
  const u = new URL(window.location.href);
  u.hash = v ? `sicht=${Math.round(v.x)},${Math.round(v.z)},${Number(v.k.toPrecision(3))}` : "";
  window.history.replaceState(window.history.state, "", u);
}

export function WorldMap({
  endpoint,
  n,
  days,
  ends,
  until: last,
  vods,
  players,
  initial,
  world,
  deaths = [],
  bases = [],
  focus,
  deathsOn = false,
  initialRange,
  building = -1,
  basesOn,
  landOn = true,
  layersOn = [],
  viewsOn,
  initialDim,
  terrDay,
}: {
  endpoint: string;
  n: number;
  days: number[];
  /** Ende je Tag in `days` (Sekunden), falls `days` Lücken hat (nur Tage der gewählten Spieler) */
  ends?: number[];
  until: number;
  vods: [string, number][];
  players: MapPlayer[];
  /** Spieler-ID, vorgewählt (?spieler=) */
  initial?: string[];
  /** Rekonstruierte Oberwelt: Kachelliste und Adresse der Kacheln */
  world?: { one: string[]; eight: string[]; base: string; v?: number; under?: { x: number; z: number; s: number } | null } | null;
  /** Tode (Ort kurz davor) und Basen */
  deaths?: DeathPin[];
  bases?: BasePin[];
  /** Startansicht auf eine Stelle (?x=&z=, ?tod=, ?basis=) statt auf alle Punkte */
  focus?: { x: number; z: number; dim: number; k?: number; sel?: MarkSel };
  /** Tode von Anfang an zeigen (?tode=1) */
  deathsOn?: boolean;
  /** Indizes in `days`: nur diesen Zeitraum zeigen (?tag= oder ?zeit=von_bis) */
  initialRange?: [number, number];
  /** Index in BUILDINGS: dieses Bauwerk öffnen (?bauwerk=) */
  building?: number;
  /** Basen zeigen oder nicht (?basen=1|0), sonst je nach Ebenen */
  basesOn?: boolean;
  /** Landschaft zeigen (?land=0: aus) */
  landOn?: boolean;
  /** Ebenen von Anfang an (?ebene=gebiete,baustellen) */
  layersOn?: LayerKey[];
  /** Ansichten von Anfang an (?ansicht=heat,ways) */
  viewsOn?: Mode[];
  /** Dimension ohne Fokus (?dim=) */
  initialDim?: number;
  /** Stand der Gebiete, wenn sie älter sind als die Punkte */
  terrDay?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<View>(focus ? { x: focus.x, z: focus.z, k: focus.k ?? 1.2 } : { x: 0, z: 0, k: 0.15 });
  const focusPending = useRef(!!focus);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const frame = useRef(0);
  const [points, setPoints] = useState<Points | null>(null);
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  /** So oft wurde die Seite schon neu geholt, weil Karte und Punkte nicht zusammenpassten */
  const refreshed = useRef(0);
  const [dim, setDimState] = useState(focus?.dim ?? initialDim ?? 0);
  const [mark, setMark] = useState<MarkSel>(focus?.sel ?? null);
  const [showDeaths, setShowDeaths] = useState(deathsOn || focus?.sel?.kind === "tod");
  // Basen verdecken die Gebiete-Beschriftung: mit der Ebene Gebiete erst auf Wunsch
  const [showBases, setShowBases] = useState(basesOn ?? !layersOn.includes("gebiete"));
  const [picked] = useState<ReadonlySet<number>>(() => new Set(players.flatMap((p, i) => (initial?.includes(p.id) ? [i] : []))));
  // Mit Ebenen ohne Positionen starten (sonst verdeckt die Heatmap sie), mit Spielerwahl die Wege
  const [views, setViewsState] = useState<ReadonlySet<Mode>>(() => new Set(viewsOn ?? (layersOn.length ? [] : initial?.length ? ["ways"] : ["heat"])));
  const [d0, setD0] = useState(initialRange?.[0] ?? 0);
  const [d1, setD1] = useState(initialRange?.[1] ?? days.length - 1);
  const [now, setNow] = useState(days[0] ?? 0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]["key"]>("600");
  const [hover, setHover] = useState(-1);
  const [cursor, setCursor] = useState<{ x: number; z: number } | null>(null);
  const [sel, setSel] = useState(-1);
  const [area, setArea] = useState<{ x: number; z: number; r: number } | null>(null);
  const [full, setFull] = useState(false);
  const [showWorld, setShowWorld] = useState(landOn);
  // Ebenen: Daten erst beim Einschalten laden (/weltkarte/ebene)
  const [layers, setLayers] = useState<ReadonlySet<LayerKey>>(() => new Set(layersOn));
  const [terr, setTerr] = useState<TerritoryData | null>(null);
  const [build, setBuild] = useState<BuildLayer | null>(null);
  const [clipData, setClipData] = useState<ClipLayer | null>(null);
  const [trailData, setTrailData] = useState<TrailData | null>(null);
  const [timeOpen, setTimeOpen] = useState(false);
  const [clipHover, setClipHover] = useState(-1);
  const [clipSel, setClipSel] = useState(-1);
  // Kästchen am gewählten Clip direkt auf der Karte (Position wird beim Zeichnen nachgeführt)
  const clipPop = useRef<HTMLDivElement>(null);
  const [tourHover, setTourHover] = useState(-1);
  const [tourSel, setTourSel] = useState(-1);
  // Bauwerke: Maus über Umriss/Schild, gewähltes Schild (Kästchen wie bei Clips)
  const [bwHover, setBwHover] = useState(-1);
  const [bwSel, setBwSel] = useState(building);
  const bwBoxes = useRef<LabelBox[]>([]);
  const bwPop = useRef<HTMLDivElement>(null);
  const [layerFail, setLayerFail] = useState<LayerKey | null>(null);
  const [showClaims, setShowClaims] = useState(false);
  // abgewählte Kategorien der Baustellen (leer = alle)
  const [off, setOff] = useState<ReadonlySet<number>>(() => new Set());
  const [growing, setGrowing] = useState(false);
  const [terrHover, setTerrHover] = useState<string | null>(null);
  const [cellHover, setCellHover] = useState<{ x: number; z: number; v: number } | null>(null);
  const [cellPick, setCellPick] = useState<{ x: number; z: number } | null>(null);
  const [detail, setDetail] = useState<{ key: string; d: CellDetail | null } | null>(null);
  const people = useMemo<People>(() => Object.fromEntries(players.map((p) => [p.id, { name: p.name, uuid: p.uuid }])), [players]);
  const pickedIds = useMemo(() => (picked.size ? new Set([...picked].map((i) => players[i].id)) : null), [picked, players]);
  const tiles = useMemo<WorldTiles | null>(
    () => (world && (world.one.length || world.eight.length) ? { one: new Set(world.one), eight: new Set(world.eight), href: (l, x, z) => `${world.base}/${l}_${x}_${z}?v=${world.v ?? 0}`, under: world.under ? { ...world.under, src: `${world.base}/vorkarte?v=${world.v ?? 0}` } : null } : null),
    [world],
  );

  const from = days[d0] ?? 0;
  const until = ends?.[d1] ?? days[d1 + 1] ?? last + 1;
  const time = Math.max(from, Math.min(until - 1, now));
  const heatOn = views.has("heat"), waysOn = views.has("ways"), lapseOn = views.has("lapse");
  const scene = useMemo<Scene>(() => ({ heat: heatOn, ways: waysOn, lapse: lapseOn, dim, picked, from, until, now: time }), [heatOn, waysOn, lapseOn, dim, picked, from, until, time]);

  const onTerr = layers.has("gebiete") && !!terr && dim === 0;
  const onBuild = layers.has("baustellen") && !!build;
  const onClips = layers.has("clips") && !!clipData;
  const onTour = layers.has("tour") && dim === 0;
  const onBw = layers.has("bauwerke") && dim === 0;
  const onTrails = layers.has("pfade") && !!trailData && dim < 2;
  const idIdx = useMemo(() => new Map(players.map((p, i) => [p.id, i])), [players]);
  const clipColor = useCallback((id: string) => playerColor(idIdx.get(id) ?? 0), [idIdx]);
  const clipsShown = useMemo(() => (onClips ? shownClips(clipData.clips, dim, from, until, pickedIds) : []), [onClips, clipData, dim, from, until, pickedIds]);
  // Zeitraum der Weltkarte als Tages-Index der Baustellen
  const [b0, b1] = useMemo(() => {
    if (!build) return [0, -1];
    const lo = isoOf(days[d0] ?? 0), hi = isoOf(days[d1] ?? 0);
    let a = build.days.findIndex((d) => d >= lo), z = -1;
    build.days.forEach((d, i) => { if (d <= hi) z = i; });
    if (a < 0) a = build.days.length;
    return [a, z];
  }, [build, days, d0, d1]);
  const raw = useMemo(() => (onBuild ? buildCells(build, dim, b0, b1) : new Map<string, BuildCell>()), [onBuild, build, dim, b0, b1]);
  const cells = useMemo(() => shownCells(raw, off), [raw, off]);
  // Blöcke je Kategorie in der Ansicht (Legende, Auswahl)
  const catSum = useMemo(() => {
    const a = new Array<number>(BUILD_CATS.length).fill(0);
    for (const c of raw.values()) c.v.forEach((v, i) => (a[i] += v));
    return a;
  }, [raw]);
  // Farbskala über die ganze Staffel (sonst wird jeder frühe Tag gleich „heiß“), für einen einzelnen Tag niedriger
  const topAll = useMemo(() => {
    if (!onBuild) return 1;
    // ganze Staffel gewählt: dieselben Zellen, nicht noch einmal rechnen
    return b0 <= 0 && b1 >= build.days.length - 1 ? topValue(cells) : topValue(shownCells(buildCells(build, dim, 0, build.days.length - 1), off));
  }, [onBuild, build, dim, off, b0, b1, cells]);
  const top = d0 === d1 ? topAll / 8 : topAll;
  const raster = useMemo(() => (onBuild ? buildRaster(cells, top) : null), [onBuild, cells, top]);
  const owner = useMemo(() => new Map((terr?.cells ?? []).map(([x, z, p]) => [`${x},${z}`, p])), [terr]);
  const claimMark = terrHover?.startsWith("c:") ? terrHover.slice(2) : null;
  const claimImg = useMemo<ClaimImage | null>(() => (onTerr && showClaims && typeof document !== "undefined" ? claimImage(terr.claims, claimMark) : null), [onTerr, showClaims, terr, claimMark]);
  const pickKey = cellPick ? `${dim},${cellPick.x},${cellPick.z},${b0},${b1}` : "";

  // Auswertung des Kreises (Heatmap-Klick) und meistbesuchte Orte der Ansicht
  const areaInfo = useMemo<Area | null>(() => {
    if (!points || !area) return null;
    const st = areaStats(points, scene, area.x, area.z, area.r, dayOfSec, hourOfSec);
    if (!st) return null;
    const href = (i: number) => {
      const [vod, t0] = vods[points.vod[i]], id = players[points.player[i]].id;
      return String(vod).startsWith("live-") ? momentHrefAt(id, points.t[i] * 1000) : momentHref(String(vod), Math.max(0, points.t[i] - t0));
    };
    return {
      ...area,
      sec: st.sec,
      who: st.who.map(([pl, s]) => [players[pl].id, s]),
      days: st.days,
      hours: st.hours,
      visits: st.visits.map(([pl, a, b]) => [players[pl].id, points.t[a] * 1000, points.t[b] * 1000, href(a)]),
      first: st.first,
      last: st.last,
    };
    // `scene.now` ist für die Auswertung egal: nicht bei jedem Bild des Zeitraffers neu rechnen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, area, scene.dim, scene.from, scene.until, scene.picked, vods, players]);
  const spots = useMemo(() => {
    if (!points || !heatOn) return [];
    return hotspots(points, { ...scene, now: 0 }, 128, 9).map((h) => ({ ...h, who: h.who.map(([pl, s]) => [players[pl].id, s] as [string, number]) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, heatOn, scene.dim, scene.from, scene.until, scene.picked, players]);

  // Nach einem neuen Kartenexport kann die Seite noch aus dem Cache stammen und eine andere Punktzahl erwarten: dann die
  // Seite neu holen (neuer Stand = neue Adresse `endpoint`, der Effekt läuft noch einmal)
  useEffect(() => {
    const stop = new AbortController();
    let again: ReturnType<typeof setTimeout> | undefined;
    fetch(endpoint, { signal: stop.signal })
      .then((r) => (r.ok && r.body ? new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => {
        setPoints(parsePoints(b, n, players.length));
        setFailed(false);
      })
      .catch(() => {
        if (stop.signal.aborted) return;
        if (refreshed.current >= 2) return setFailed(true);
        refreshed.current++;
        router.refresh();
        // Kam kein neuer Stand, bleibt der Effekt still: dann doch die Fehlermeldung zeigen
        again = setTimeout(() => setFailed(true), 8000);
      });
    return () => {
      stop.abort();
      clearTimeout(again);
    };
  }, [endpoint, n, players.length, router]);

  const wantTerr = layers.has("gebiete") && !terr, wantBuild = layers.has("baustellen") && !build, wantClips = layers.has("clips") && !clipData, wantTrails = layers.has("pfade") && !trailData;
  useEffect(() => {
    const stop = new AbortController();
    const load = <T,>(ebene: LayerKey, set: (d: T) => void) =>
      fetch(`/weltkarte/ebene?${new URLSearchParams([["ebene", ebene], ["v", endpoint.split("v=")[1] ?? ""], ...(initial ?? []).map((id) => ["spieler", id])])}`, { signal: stop.signal })
        .then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(String(r.status)))))
        .then(set)
        .catch(() => { if (!stop.signal.aborted) setLayerFail(ebene); });
    if (wantTerr) void load<TerritoryData>("gebiete", setTerr);
    if (wantBuild) void load<BuildLayer>("baustellen", setBuild);
    if (wantClips) void load<ClipLayer>("clips", setClipData);
    if (wantTrails) void load<TrailData>("pfade", setTrailData);
    return () => stop.abort();
  }, [wantTerr, wantBuild, wantClips, wantTrails, initial, endpoint]);
  // Einzelheiten zum angeklickten Feld der Baustellen
  useEffect(() => {
    if (!cellPick || !build || b1 < b0) return;
    const key = pickKey, ctl = new AbortController();
    fetch("/weltkarte/feld", { method: "POST", headers: { "content-type": "application/json" }, signal: ctl.signal, body: JSON.stringify({ dim, cx: cellPick.x, cz: cellPick.z, from: b0, upTo: b1, players: initial ?? [] }) })
      .then((r) => (r.ok ? (r.json() as Promise<CellDetail>) : null))
      .then((d) => setDetail({ key, d }))
      .catch(() => {});
    return () => ctl.abort();
  }, [cellPick, pickKey, build, dim, b0, b1, initial]);

  // Auswahl ändern: der angeklickte Punkt gehört dann evtl. nicht mehr dazu
  const reset = () => {
    setSel(-1);
    setClipSel(-1);
    setTourSel(-1);
    setBwSel(-1);
    setHover(-1);
    setMark(null);
  };
  // Etwas anderes wird ausgewählt: auch die Auswertung der Stelle und das Baustellen-Feld schließen
  const resetAll = () => {
    reset();
    setArea(null);
    setCellPick(null);
  };
  const toggleLayer = (k: LayerKey) => {
    const next = new Set(layers);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setLayers(next);
    setLayerFail(null);
    // Kästchen einer ausgeblendeten Ebene nicht beim Einblenden wieder öffnen
    setBwSel(-1);
    setClipSel(-1);
    setTourSel(-1);
    setCellPick(null);
    setCellHover(null);
    setTerrHover(null);
    if (k === "gebiete") {
      setShowBases(!next.has("gebiete"));
      setParam("basen", null);
    }
    setParam("ebene", next.size ? [...next].join(",") : null);
  };
  const toggleView = (k: Mode) => {
    const next = new Set(views);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setViewsState(next);
    reset();
    if (k === "lapse") setPlaying(next.has("lapse"));
    if (!next.has("heat")) setArea(null);
    setParam("ansicht", VIEWS.filter((v) => next.has(v.key)).map((v) => v.key).join(",") || "keine");
  };
  const setDim = (k: number) => {
    setDimState(k);
    resetAll();
    setParam("dim", k ? String(k) : null);
  };

  const paintRef = useRef<() => void>(() => {});
  const repaint = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(() => paintRef.current());
  }, []);
  // Ausschnitt in die Adresse, sobald die Karte kurz still steht; die Startansicht selbst bleibt ohne
  const home = useRef<View | null>(null);
  const sightTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const noteSight = () => {
    clearTimeout(sightTimer.current);
    sightTimer.current = setTimeout(() => {
      const v = view.current;
      if (v !== home.current) writeSight(v);
      else if (readSight()) writeSight(null);
    }, 500);
  };
  useEffect(() => () => clearTimeout(sightTimer.current), []);
  const paint = useEffectEvent(() => {
    frame.current = 0;
    const c = canvas.current;
    if (!c || !points) return;
    noteSight();
    const r = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) {
      c.width = Math.round(w * r);
      c.height = Math.round(h * r);
    }
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(r, 0, 0, r, 0, 0);
    const v = view.current;
    const under =
      onTerr || onBuild
        ? () => {
            if (onTerr) drawTerritory(g, terr, v, w, h, { only: pickedIds, hover: terrHover, claims: claimImg, name: (id) => people[id]?.name ?? id });
            if (onBuild) drawBuild(g, build, raster, v, w, h, { hover: cellHover, pick: cellPick });
          }
        : undefined;
    draw(g, points, players, scene, v, w, h, sel >= 0 ? sel : hover, repaint, showWorld ? tiles : null, { under, veil: onTerr, area: areaInfo ? area : null });
    if (onTrails) drawTrails(g, trailData, dim, v, w, h);
    if (onClips) drawClips(g, clipData.clips, clipsShown, v, w, h, clipColor, clipSel >= 0 ? clipSel : clipHover);
    const pop = clipPop.current;
    if (pop && onClips && clipSel >= 0) {
      const c = clipData.clips[clipSel];
      const px = (c[3] - v.x) * v.k + w / 2, pz = (c[4] - v.z) * v.k + h / 2;
      pop.hidden = px < 0 || pz < 0 || px > w || pz > h;
      // Links/rechts am Rand halten, oben zu wenig Platz: unter den Clip
      pop.style.left = `${Math.min(Math.max(px, 150), w - 150)}px`;
      pop.style.top = `${pz}px`;
      pop.dataset.below = pz < 170 ? "1" : "";
    }
    if (onTour) drawTour(g, v, w, h, tourSel >= 0 ? tourSel : tourHover);
    drawMarks(g, players, scene, view.current, w, h, showDeaths ? deaths : null, showBases ? bases : null, mark, repaint);
    // Bauwerke zuletzt: Namensschilder über Basen und Punkten
    if (onBw) {
      bwBoxes.current = drawBuildings(g, v, w, h, bwSel >= 0 ? bwSel : bwHover);
      const pop = bwPop.current;
      if (pop && bwSel >= 0) {
        const [bx, bz] = buildingCenter(BUILDINGS[bwSel]);
        const px = (bx - v.x) * v.k + w / 2, pz = (bz - v.z) * v.k + h / 2;
        pop.hidden = px < 0 || pz < 0 || px > w || pz > h;
        pop.style.left = `${Math.min(Math.max(px, 150), w - 150)}px`;
        pop.style.top = `${pz}px`;
        pop.dataset.below = pz < 190 ? "1" : "";
      }
    } else bwBoxes.current = [];
  });
  const fit = useCallback(
    (s: Scene) => {
      const c = canvas.current;
      if (c && points) view.current = home.current = fitView(points, s, c.clientWidth, c.clientHeight);
      repaint();
    },
    [points, repaint],
  );

  useEffect(() => {
    paintRef.current = () => paint();
  }, []);
  // Clip-Kästchen erscheint erst nach dem Zeichnen: einmal nachzeichnen, damit es an seinem Clip sitzt
  useEffect(() => {
    if (clipSel >= 0 || bwSel >= 0) repaint();
  }, [clipSel, bwSel, repaint]);
  useEffect(repaint, [points, scene, hover, sel, repaint, showWorld, tiles, mark, showDeaths, showBases, onTerr, onBuild, raster, terrHover, claimImg, cellHover, cellPick, pickedIds, areaInfo, area, full, onClips, clipsShown, clipSel, clipHover, onTour, tourSel, tourHover, onTrails, trailData, dim, onBw, bwSel, bwHover]);

  // Startansicht, sobald die Daten da sind und bei jedem Wechsel der Dimension
  const terrFit = useRef(layersOn.includes("gebiete") && !focus);
  const started = useRef(false);
  const start = useEffectEvent(() => {
    const sight = started.current ? null : readSight();
    started.current = true;
    if (sight) {
      view.current = sight;
      focusPending.current = terrFit.current = false;
      repaint();
      return;
    }
    // Angesteuerte Stelle (Link von Ereignis, Profil, Unterwegs): einmal dort bleiben statt alles zu zeigen
    if (focusPending.current) {
      focusPending.current = false;
      home.current = view.current;
      repaint();
      return;
    }
    fit(scene);
  });
  useEffect(() => {
    if (points) start();
  }, [points, dim]);
  // Gewähltes Bauwerk und Zeitraum in die Adresse
  useEffect(() => setParam("bauwerk", bwSel >= 0 ? BUILDINGS[bwSel].id : null), [bwSel]);
  const ranged = useRef(false);
  useEffect(() => {
    const [a, b] = initialRange ?? [0, days.length - 1];
    if (growing || (!ranged.current && d0 === a && d1 === b)) return;
    ranged.current = true;
    // Ein ?tag= in der Adresse bleibt stehen, `zeit` geht vor: dann auch die ganze Staffel ausschreiben
    const all = d0 === 0 && d1 === days.length - 1 && !initialRange;
    const t = setTimeout(() => setParam("zeit", all ? null : `${isoOf(days[d0])}_${isoOf(days[d1])}`), 400);
    return () => clearTimeout(t);
  }, [d0, d1, growing, days, initialRange]);
  // (nach der Startansicht, damit sie nicht überschrieben wird) Über /gebiete gekommen: einmal auf die Viertel zoomen, sobald die Gebiete da sind
  useEffect(() => {
    const c = canvas.current;
    if (!terr || !points || !terrFit.current || !c || !terr.viertel.length) return;
    terrFit.current = false;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [, a, b, cc, d] of terr.viertel) [x0, z0, x1, z1] = [Math.min(x0, a), Math.min(z0, b), Math.max(x1, cc), Math.max(z1, d)];
    view.current = home.current = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, k: clampK(Math.min(c.clientWidth / (x1 - x0 + 300), c.clientHeight / (z1 - z0 + 300))) };
    repaint();
  }, [terr, points, repaint]);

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
      // im Vollbild zoomt das Rad auch ohne Strg (die Seite scrollt dort nicht)
      if (!e.ctrlKey && !e.metaKey && !document.fullscreenElement) return;
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.004), e.offsetX, e.offsetY);
    };
    // Zwei Finger gehören der Karte: sonst würde der Browser mit ihnen scrollen und die Geste abbrechen
    const two = (e: TouchEvent) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); };
    c.addEventListener("wheel", wheel, { passive: false });
    c.addEventListener("touchstart", two, { passive: false });
    c.addEventListener("touchmove", two, { passive: false });
    const size = new ResizeObserver(repaint);
    size.observe(c);
    const fs = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", fs);
    return () => {
      c.removeEventListener("wheel", wheel);
      c.removeEventListener("touchstart", two);
      c.removeEventListener("touchmove", two);
      size.disconnect();
      document.removeEventListener("fullscreenchange", fs);
    };
  }, [repaint, zoom]);

  // Zeitraffer: läuft mit der Bildrate, überspringt Zeiten ohne Punkte
  const advance = useEffectEvent((dt: number) => {
    if (!points) return;
    const t = nextTime(points, scene, time + dt * Number(speed));
    if (t >= until) setPlaying(false);
    else setNow(t);
  });
  const running = playing && lapseOn;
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

  // Baustellen abspielen: ab dem ersten Tag jeden Tag einen weiter (0,6 s)
  const grow = useEffectEvent(() => {
    if (d1 >= days.length - 1) setGrowing(false);
    else setD1(d1 + 1);
  });
  useEffect(() => {
    if (!growing) return;
    const id = setInterval(() => grow(), 600);
    return () => clearInterval(id);
  }, [growing]);

  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const block = (p: { x: number; y: number }, c: HTMLCanvasElement) => ({ x: view.current.x + (p.x - c.clientWidth / 2) / view.current.k, z: view.current.z + (p.y - c.clientHeight / 2) / view.current.k });
  const find = (b: { x: number; z: number }) => (points ? nearest(points, scene, b.x, b.z, (lapseOn ? HEAD : 10) / view.current.k) : -1);
  const cellOf = (b: { x: number; z: number }) => (build ? { x: Math.floor(b.x / build.cell), z: Math.floor(b.z / build.cell) } : null);

  // Ein Finger scrollt die Seite, zwei bewegen und zoomen die Karte (im Vollbild reicht einer)
  const [twoHint, setTwoHint] = useState(false);
  const hintTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hintTimer.current), []);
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
      const c = onBuild ? cellOf(b) : null, cv = c ? (cells.get(`${c.x},${c.z}`)?.val ?? 0) : 0;
      setCellHover(c && cv ? { ...c, v: cv } : null);
      setTerrHover(onTerr ? territoryAt(terr, owner, b.x, b.z, showClaims, pickedIds) : null);
      setClipHover(onClips ? clipAt(clipData.clips, clipsShown, view.current, e.currentTarget.clientWidth, e.currentTarget.clientHeight, p.x, p.y) : -1);
      setTourHover(onTour ? tourAt(view.current, e.currentTarget.clientWidth, e.currentTarget.clientHeight, p.x, p.y) : -1);
      setBwHover(onBw ? buildingAt(bwBoxes.current, p.x, p.y, b.x, b.z) : -1);
      return;
    }
    if (!moved.current && Math.hypot(p.x - old.x, p.y - old.y) < 4) return;
    moved.current = true;
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (!other && e.pointerType === "touch" && !full) {
      setTwoHint(true);
      clearTimeout(hintTimer.current);
      hintTimer.current = setTimeout(() => setTwoHint(false), 1400);
      return;
    }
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
    // Schild eines Bauwerks anklicken (vor allem anderen; die Fläche selbst bleibt für die Auswertung frei)
    const bi = !m && onBw ? buildingLabelAt(bwBoxes.current, p.x, p.y) : -1;
    setBwSel(bi);
    if (bi >= 0) {
      setSel(-1);
      setClipSel(-1);
      setTourSel(-1);
      setArea(null);
      setCellPick(null);
      return;
    }
    // Marker der Servertour anklicken (vor Clips)
    const ti = !m && onTour ? tourAt(view.current, c.clientWidth, c.clientHeight, p.x, p.y) : -1;
    setTourSel(ti);
    if (ti >= 0) {
      setSel(-1);
      setClipSel(-1);
      setArea(null);
      setCellPick(null);
      return;
    }
    // Clip anklicken (vor Baustellen und Punkten)
    const ci = !m && onClips ? clipAt(clipData.clips, clipsShown, view.current, c.clientWidth, c.clientHeight, p.x, p.y) : -1;
    setClipSel(ci);
    if (ci >= 0) {
      setSel(-1);
      setArea(null);
      setCellPick(null);
      return;
    }
    const b = block(p, c), cl = !m && onBuild ? cellOf(b) : null;
    // Feld der Baustellen anklicken (dasselbe nochmal: abwählen)
    if (cl && cells.has(`${cl.x},${cl.z}`)) {
      setCellPick(cellPick?.x === cl.x && cellPick?.z === cl.z ? null : cl);
      setSel(-1);
      setArea(null);
      return;
    }
    setCellPick(null);
    const pt = m ? -1 : find(b);
    setSel(pt);
    // sonst: Auswertung der Stelle (Heatmap)
    setArea(!m && pt < 0 && heatOn ? { x: Math.round(b.x), z: Math.round(b.z), r: areaR(view.current.k) } : null);
  };

  const goTo = (x: number, z: number, m: MarkSel) => {
    view.current = { x, z, k: Math.max(view.current.k, 1) };
    resetAll();
    setMark(m);
    repaint();
  };
  const goArea = (x: number, z: number) => {
    view.current = { x, z, k: Math.max(view.current.k, 0.6) };
    resetAll();
    setArea({ x, z, r: 64 });
    repaint();
    box.current?.scrollIntoView({ behavior: smoothScroll(), block: "nearest" });
  };
  const here = useMemo(() => {
    if (!points || !lapseOn) return null;
    let on = 0, away = 0;
    players.forEach((_, i) => {
      if (picked.size && !picked.has(i)) return;
      const q = placeAt(points, i, time);
      if (q) if (points.dim[q.i] === dim) on++; else away++;
    });
    return { on, away };
  }, [points, lapseOn, picked, players, time, dim]);

  const info = (i: number) => {
    if (!points || i < 0) return null;
    const p = players[points.player[i]], [vod, t0] = vods[points.vod[i]];
    return { p, vod, off: Math.max(0, points.t[i] - t0), at: points.t[i] * 1000, when: dayTimeFmt.format(points.t[i] * 1000), x: points.x[i], y: points.y[i], z: points.z[i] };
  };
  const hovered = info(hover), selected = info(sel);
  const hoverClaim = terr && terrHover?.startsWith("c:") ? terr.claims.find((c) => `c:${c.n}` === terrHover) : undefined;
  const hoverRegion = terr && terrHover && !hoverClaim ? terr.regions.filter((r) => r.p === terrHover).sort((a, b) => b.pts - a.pts)[0] : undefined;
  const face = (id: string, size = 18) => <Head id={id} uuid={people[id]?.uuid} name={people[id]?.name ?? id} size={size} src={32} />;
  // Anzeige oben links: Punkt, Baustellen-Feld, Gebiet oder Koordinate unter der Maus
  const hc = onClips && clipHover >= 0 ? clipData.clips[clipHover] : null, ht = onTour && tourHover >= 0 && tourHover < TOUR.length ? TOUR[tourHover] : null, hs = onTour && tourHover >= TOUR.length ? TOUR_STOPS[tourHover - TOUR.length] : null;
  const hb = onBw && bwHover >= 0 ? BUILDINGS[bwHover] : null;
  const under: ReactNode = hs ? (
    <>
      <Signpost size={13} aria-hidden /> {face(hs[0])} {people[hs[0]]?.name ?? hs[0]} · {clock(hs[3])}
    </>
  ) : ht ? (
    <>
      <TourChip m={ht} /> {ht[4] ? <>{face(ht[4])} {people[ht[4]]?.name ?? ht[4]}{ht[5] < 2 && " ?"}</> : !ht[5] && "?"}{ht[7] && ` · ${ht[7]}`}
    </>
  ) : hc ? (
    <>
      <Clapperboard size={13} aria-hidden /> {face(hc[1])} „{hc[8]}“ · <Eye size={13} aria-hidden /> {num(hc[7])}
    </>
  ) : hovered ? (
    <>
      {face(hovered.p.id)} {hovered.p.name} · {hovered.when} · {hovered.x}, {hovered.y}, {hovered.z}
    </>
  ) : cellHover && build ? (
    (() => {
      const c = raw.get(`${cellHover.x},${cellHover.z}`)!;
      const cats = c.v.map((v, i) => [i, v] as const).filter(([i, v]) => v >= 1 && !off.has(i)).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const tot = cats.reduce((a, [, v]) => a + v, 0) || 1;
      return (
        <>
          <Hammer size={13} aria-label="gebaut" /> {num(c.p)}{c.yp !== null && <small> <ArrowUpDown size={11} aria-hidden />{c.yp}</small>} · <Pickaxe size={13} aria-label="abgebaut" /> {num(c.b)}{c.yb !== null && <small> <ArrowUpDown size={11} aria-hidden />{c.yb}</small>}
          {cats.map(([i, v]) => (
            <span key={i}> · <CatIcon ci={i} size={14} /> {Math.round((v / tot) * 100)} %</span>
          ))}
        </>
      );
    })()
  ) : hoverClaim ? (
    <>
      <MapPinned size={13} aria-hidden /> {hoverClaim.n} {hoverClaim.real.length ? <>→ {hoverClaim.real.slice(0, 4).map(([id]) => <span key={id}>{face(id, 16)}</span>)}</> : "· blieb leer"}
    </>
  ) : hoverRegion ? (
    <>
      <Flag size={13} aria-hidden /> {face(hoverRegion.p)} {people[hoverRegion.p]?.name ?? hoverRegion.p} · {hoverRegion.days} Tage
      {hoverRegion.w.length > 0 && <> · {hoverRegion.w.map(([id]) => <span key={id}>{face(id, 16)}</span>)}</>}
    </>
  ) : cursor ? (
    `x ${Math.round(cursor.x)}, z ${Math.round(cursor.z)}`
  ) : (
    "Norden ist oben"
  );
  // Im Umriss eines Bauwerks dessen Namen davor: Spieler, Zeit und Koordinaten bleiben lesbar
  const readout: ReactNode = hb && !hc && !ht && !hs ? (
    <>
      <Landmark size={13} aria-hidden /> {hb.name} · {under}
    </>
  ) : (
    under
  );
  const siteLists: [string, Site[]][] = onBuild
    ? ([
        ["Größte Baustellen", BUILD_CATS.some((c, i) => c.side === "p" && !off.has(i)) ? build.sites : []],
        ["Abbaugebiete", BUILD_CATS.some((c, i) => c.side === "b" && !off.has(i)) ? build.mines : []],
        ["Fundorte je Ressource", build.sources.filter((x) => x.cat === undefined || !off.has(x.cat))],
      ] as [string, Site[]][])
        .map(([t, l]) => [t, l.filter((x) => x.dim === dim)] as [string, Site[]])
        .filter(([, l]) => l.length > 0)
    : [];
  const goToSite = (st: Site) => {
    setDim(st.dim);
    requestAnimationFrame(() => {
      view.current = { x: st.x, z: st.z, k: 1.5 };
      repaint();
    });
  };
  /** Zu einem Ort springen und ihn auswählen (Liste der Orte) */
  const show = (x: number, z: number, select: () => void) => {
    view.current = { x, z, k: Math.max(view.current.k, 1) };
    resetAll();
    select();
    repaint();
    box.current?.scrollIntoView({ behavior: smoothScroll(), block: "nearest" });
  };
  // Alles, was gerade als Marker auf der Karte steht (Tode erst mit gewählten Spielern, siehe DeathList)
  const places: Place[] = [
    ...(onBw
      ? BUILDINGS.map((b, i) => {
          const [x, z] = [0, 1].map((o) => {
            const v = b.poly.filter((_, k) => k % 2 === o);
            return Math.round((Math.min(...v) + Math.max(...v)) / 2);
          });
          return { key: `bw-${b.id}`, kind: "Bauwerk", name: b.name, x, z, go: () => show(x, z, () => setBwSel(i)) };
        })
      : []),
    ...(showBases ? bases.flatMap((b, i) => (baseShown(b, scene) ? [{ key: `basis-${i}`, kind: "Basis", name: players[b.pl].name, x: Math.round(b.x), z: Math.round(b.z), go: () => show(b.x, b.z, () => setMark({ kind: "basis", i })) }] : [])) : []),
    ...(onTour ? TOUR.map((m, i) => ({ key: `tour-${i}`, kind: "Servertour", name: m[7] ?? (m[4] ? (people[m[4]]?.name ?? m[4]) : `Marker ${m[0]}`), x: m[2], z: m[3], go: () => show(m[2], m[3], () => setTourSel(i)) })) : []),
    ...(onClips ? clipsShown.map((i) => clipData.clips[i]).reverse().map((c) => ({ key: `clip-${c[0]}`, kind: "Clip", name: `${people[c[1]]?.name ?? c[1]}: ${c[8]}`, x: c[3], z: c[4], go: () => show(c[3], c[4], () => setClipSel(clipData.clips.indexOf(c))) })) : []),
  ];
  const keys = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = (e.shiftKey ? 240 : 80) / view.current.k;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) {
      view.current = { ...view.current, x: view.current.x + d[0] * step, z: view.current.z + d[1] * step };
      repaint();
    } else if (e.key === "+" || e.key === "=") zoom(1.6);
    else if (e.key === "-") zoom(1 / 1.6);
    else if (e.key === "0") fit(scene);
    else return;
    e.preventDefault();
  };
  const spanLabel = d0 === d1 ? dayDmFmt.format((days[d0] + DAY / 2) * 1000) : `${dayDmFmt.format((days[d0] + DAY / 2) * 1000)}–${dayDmFmt.format((days[d1] + DAY / 2) * 1000)}`;
  const toggle = (on: boolean, set: () => void, Icon: typeof Flame, label: string, hint: string, show = true) =>
    show && (
      <button type="button" aria-pressed={on} onClick={set} title={hint}>
        <Icon size={15} aria-hidden /> <span className="wm-lbl">{label}</span>
      </button>
    );

  return (
    <div className="wm">
      {/* Was die Karte zeigt: Ansichten, Markierungen, Ebenen (alles kombinierbar) */}
      <div className="wm-bar">
        <div className="gb__seg" role="group" aria-label="Ansicht">
          {VIEWS.map((v) => toggle(views.has(v.key), () => toggleView(v.key), v.Icon, v.label, v.hint))}
        </div>
        <div className="gb__seg" role="group" aria-label="Ebenen">
          {toggle(layers.has("bauwerke"), () => toggleLayer("bauwerke"), Landmark, "Bauwerke", "Bekannte Bauwerke mit Namen; Schild anklicken für mehr. Umrisse ungefähr (aus Karte bzw. Laufwegen)", dim === 0)}
          {toggle(layers.has("pfade"), () => toggleLayer("pfade"), Footprints, "Trampelpfade", "Wege, die viele verschiedene Spieler gehen: dicker und heller = mehr Spieler", dim < 2)}
          {toggle(showDeaths, () => { setShowDeaths(!showDeaths); setMark(null); setParam("tode", showDeaths ? null : "1"); }, Skull, "Tode", "Wo Spieler gestorben sind: letzte gelesene Position kurz vor dem Tod", deaths.length > 0)}
          {toggle(showBases, () => { setShowBases(!showBases); setMark(null); setParam("basen", showBases ? "0" : "1"); }, House, "Basen", "Basis: Marker auf Gustafs Karte (Servertour), sonst der Ort an den meisten Tagen", bases.length > 0 && dim === 0)}
        </div>
        <details className="wm-more" open={layers.has("gebiete") || layers.has("baustellen") || layers.has("clips") || layers.has("tour") || undefined}>
          <summary title="Gebiete, Baustellen, Clips, Servertour">
            <Layers size={15} aria-hidden /> Mehr
          </summary>
          <div className="gb__seg" role="group" aria-label="Weitere Ebenen">
            {toggle(layers.has("gebiete"), () => toggleLayer("gebiete"), Flag, "Gebiete", `Gebiete: wo Spieler an mehreren Tagen verweilen und die Mehrheit stellen (nur Oberwelt)${terrDay ? ` · Stand ${terrDay}` : ""}`, dim === 0)}
            {toggle(layers.has("baustellen"), () => toggleLayer("baustellen"), Hammer, "Baustellen", "Baustellen: platzierte und abgebaute Blöcke, verteilt auf die Positionen der Spieler (Raster 32 Blöcke)")}
            {toggle(layers.has("clips"), () => toggleLayer("clips"), Clapperboard, "Clips", "Twitch-Clips am Ort ihres Entstehens: im Clip abgelesen oder aus den Positionen davor und danach geschätzt (Kreis = Unsicherheit)")}
            {toggle(layers.has("tour"), () => toggleLayer("tour"), Signpost, "Servertour", "Servertour von EinfachGustaf (Video vom 12.11.): Base-Marker von seiner Weltkarte, Linie = Route in Reihenfolge des Videos", dim === 0)}
          </div>
        </details>
        <button type="button" className="wm-when" aria-expanded={timeOpen || lapseOn || d0 > 0 || d1 < days.length - 1} onClick={() => setTimeOpen(!timeOpen)} title="Zeitraum wählen">
          <CalendarDays size={15} aria-hidden /> {d0 === 0 && d1 === days.length - 1 ? "Ganze Staffel" : spanLabel}
        </button>
        {(wantTerr || wantBuild || wantClips || wantTrails) && !layerFail && <LoadBar small label="Ebene" />}
        {layerFail && <span className="wm-layers__wait">Ebene konnte nicht geladen werden.</span>}
      </div>

      {/* Wann: Zeitraum, dazu der Zeitraffer */}
      <div className="wm-time">
        {(timeOpen || lapseOn || d0 > 0 || d1 < days.length - 1) && (
        <div className="wm-days">
          <label>
            <span>Von <b>{dayDmFmt.format((from + DAY / 2) * 1000)}</b></span>
            <input type="range" min={0} max={days.length - 1} value={d0} onChange={(e) => { const k = Number(e.target.value); setD0(k); setD1(Math.max(d1, k)); reset(); }} />
          </label>
          <label>
            <span>Bis <b>{dayDmFmt.format((days[d1] + DAY / 2) * 1000)}</b></span>
            <input type="range" min={0} max={days.length - 1} value={d1} onChange={(e) => { const k = Number(e.target.value); setD1(k); setD0(Math.min(d0, k)); reset(); }} />
          </label>
        </div>
        )}
        {lapseOn && (
          <div className="wm-lapse">
            <div className="gb__seg">
              <button type="button" aria-pressed={playing} disabled={!points} aria-label={playing ? "Pause" : "Abspielen"} title={playing ? "Pause" : "Abspielen"} onClick={() => { if (!playing && points && nextTime(points, scene, time + 60) >= until) setNow(from); setPlaying(!playing); }}>
                {playing ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />}
              </button>
            </div>
            <Seg label="Tempo" items={SPEEDS} value={speed} onPick={setSpeed} />
            <label className="wm-lapse__time">
              <b>{dayTimeFmt.format(time * 1000)}</b>
              <input type="range" min={from} max={until - 1} step={60} value={time} onChange={(e) => setNow(Number(e.target.value))} />
            </label>
          </div>
        )}
      </div>

      {onBuild && (
        <div className="wm-bar">
          <CatPicker off={off} setOff={(x) => { setOff(x); setCellPick(null); }} amount={catSum} />
          <div className="gb__seg">
            <button type="button" aria-pressed={growing} title="Baustellen Tag für Tag wachsen lassen" onClick={() => { if (!growing) { setD0(0); if (d1 >= days.length - 1) setD1(0); } setGrowing(!growing); }}>
              {growing ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />} <span className="wm-lbl">{growing ? "Pause" : "Wachsen"}</span>
            </button>
          </div>
        </div>
      )}
      {layers.has("gebiete") && dim === 0 && (
        <div className="wm-bar">
          <div className="gb__seg">
            <button type="button" aria-pressed={showClaims} onClick={() => setShowClaims(!showClaims)} title="Vor dem Start (10.10.) eingezeichnete Bauplätze">
              <MapPinned size={15} aria-hidden /> <span className="wm-lbl">Geplant 10.10.</span>
            </button>
          </div>
          {terrDay && <span className="wm-layers__wait">Gebiete: Stand {terrDay}</span>}
        </div>
      )}

      <div className={`wm-map${full ? " is-full" : ""}`} ref={box}>
        <canvas ref={canvas} tabIndex={0} role="application" aria-label="Karte der Positionen. Pfeiltasten verschieben, Plus und Minus zoomen, 0 zeigt alles. Alle Orte stehen in der Liste darunter." onKeyDown={keys} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => { setHover(-1); setCursor(null); }} />
        {!points && (failed ? <p className="wm-note">Die Karte konnte nicht geladen werden.</p> : <LoadBar label="Karte" />)}
        <p className="wm-read" aria-hidden="true">{readout}</p>
        {twoHint && (
          <p className="wm-note wm-note--two" aria-hidden="true">
            <Move size={18} /> Zwei Finger
          </p>
        )}
        {onBw && bwSel >= 0 && (
          <div className="wm-pop" ref={bwPop} role="dialog" aria-label={BUILDINGS[bwSel].name} onPointerDown={(e) => e.stopPropagation()}>
            <BuildingPop b={BUILDINGS[bwSel]} people={people} onClose={() => { setBwSel(-1); repaint(); }} />
          </div>
        )}
        {onClips && clipSel >= 0 && (
          <div className="wm-pop" ref={clipPop} role="dialog" aria-label="Clip" onPointerDown={(e) => e.stopPropagation()}>
            <ClipPop c={clipData.clips[clipSel]} people={people} onClose={() => { setClipSel(-1); repaint(); }} />
          </div>
        )}
        <div className="gb__seg wm-ov wm-ov--dim" role="group" aria-label="Dimension">
          {DIMS.map((d) => (
            <button key={d.key} type="button" aria-pressed={dim === d.key} onClick={() => setDim(d.key)} title={d.label} aria-label={d.label}>
              <McIcon k={d.icon} name={d.label} size={24} />
            </button>
          ))}
        </div>
        {!!tiles && dim === 0 && (
          <div className="gb__seg wm-ov wm-ov--world">
            <button type="button" aria-pressed={showWorld} onClick={() => { setShowWorld(!showWorld); setParam("land", showWorld ? "0" : null); }} title="Landschaft: die Oberwelt aus den Minimaps in den Streams (Lücken aus EinfachGustafs Weltkarte)" aria-label="Landschaft">
              <Mountain size={16} aria-hidden />
            </button>
          </div>
        )}
        <div className="gb__seg wm-ov wm-ov--full">
          <button type="button" aria-label={full ? "Vollbild beenden" : "Vollbild"} title={full ? "Vollbild beenden" : "Vollbild"} onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void box.current?.requestFullscreen())}>
            {full ? <Minimize size={16} aria-hidden /> : <Maximize size={16} aria-hidden />}
          </button>
        </div>
        <div className="gb__seg wm-ov wm-ov--zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Größer" title="Größer (Strg + Mausrad)" onClick={() => zoom(1.6)}><Plus size={16} aria-hidden /></button>
          <button type="button" aria-label="Kleiner" title="Kleiner" onClick={() => zoom(1 / 1.6)}><Minus size={16} aria-hidden /></button>
          <button type="button" aria-label="Alles zeigen" title="Alles zeigen" onClick={() => fit(scene)}><Scan size={16} aria-hidden /></button>
        </div>
      </div>

      <div className="wm-status" aria-live={running ? "off" : "polite"}>
        {onTour && tourSel >= 0 ? (
          tourSel < TOUR.length ? <TourInfo m={TOUR[tourSel]} people={people} /> : <TourStopInfo s={TOUR_STOPS[tourSel - TOUR.length]} people={people} />
        ) : onClips && clipSel >= 0 ? (
          <ClipInfo c={clipData.clips[clipSel]} people={people} />
        ) : mark?.kind === "tod" && deaths[mark.i] ? (
          <DeathInfo d={deaths[mark.i]} p={players[deaths[mark.i].pl]} people={people} />
        ) : mark?.kind === "basis" && bases[mark.i] ? (
          <BaseInfo b={bases[mark.i]} p={players[bases[mark.i].pl]} people={people} />
        ) : selected ? (
          <span className="wm-row">
            <PHead id={selected.p.id} people={people} size={24} />
            <span title="Zeitpunkt">{selected.when}</span>
            <span title="Position x, y, z"><MapPin size={14} aria-hidden /> {selected.x}, {selected.y}, {selected.z}</span>
            {/* Über /moment: VOD, sonst YouTube oder Clip; Live-Mitschnitte (Kanäle ohne VOD, ID live-…) nur über Spieler + Zeit */}
            <MomentLink href={String(selected.vod).startsWith("live-") ? momentHrefAt(selected.p.id, selected.at) : momentHref(String(selected.vod), selected.off)}>Ansehen</MomentLink>
            <DayLinks day={isoDayFmt.format(selected.at)} players={[selected.p.id]} kinds={["zeitstrahl"]} labels={false} />
          </span>
        ) : here ? (
          <span className="wm-row" title="Spieler mit Position zu diesem Zeitpunkt">
            <Timer size={14} aria-hidden /> {here.on} hier{here.away > 0 && `, ${here.away} in einer anderen Dimension`}
          </span>
        ) : (
          <span className="wm-hints">
            <span data-in="touch"><Move size={16} aria-hidden /> zwei Finger bewegen und zoomen</span>
            <span data-in="mouse" title="Ziehen verschiebt die Karte, mit der Tastatur die Pfeiltasten"><Move size={16} aria-hidden /> ziehen</span>
            <span data-in="mouse" title="Strg + Mausrad oder zwei Finger zoomen"><ZoomIn size={16} aria-hidden /> Strg + Rad</span>
            <span title={heatOn ? "Klick in die Heatmap: wer, wann und wie lange an dieser Stelle" : "Klick auf einen Punkt: wer, wann, Aufnahme"}><MousePointerClick size={16} aria-hidden /> {heatOn ? "Klick = Auswertung" : "Klick = wer, wann"}</span>
          </span>
        )}
      </div>

      <PlaceList places={places} />

      {areaInfo && <AreaPanel a={areaInfo} people={people} dim={dim} onClose={() => setArea(null)} />}
      {cellPick && build && (
        <CellPanel cell={build.cell} x={cellPick.x} z={cellPick.z} span={spanLabel} d={detail?.key === pickKey ? detail.d : undefined} people={people} onClose={() => setCellPick(null)} />
      )}
      {onBuild && <CatLegend off={off} setOff={setOff} amount={catSum} />}

      {showDeaths && picked.size > 0 && picked.size <= 3 && (
        <DeathList list={deaths.map((d, i) => ({ d, i })).filter(({ d }) => deathShown(d, scene))} players={players} people={people} sel={mark?.kind === "tod" ? mark.i : -1} onPick={(i) => goTo(deaths[i].x, deaths[i].z, { kind: "tod", i })} />
      )}
      {onClips && <ClipList list={clipsShown.slice(-8).reverse().map((i) => clipData.clips[i])} people={people} onPick={(c) => { view.current = { x: c[3], z: c[4], k: Math.max(view.current.k, 1) }; resetAll(); setClipSel(clipData.clips.indexOf(c)); repaint(); }} />}
      {heatOn && <HotspotList list={spots} people={people} onPick={goArea} />}
      {siteLists.length > 0 && <SiteLists lists={siteLists} people={people} onPick={goToSite} />}
    </div>
  );
}

const DIM_NAME = ["Oberwelt", "Nether", "End"];

const SURE = ["Zuordnung offen", "Zuordnung vermutet", "Zuordnung sicher"];
/** Schild mit Buchstabe wie auf Gustafs Karte */
function TourChip({ m }: { m: TourMark }) {
  return (
    <span className="wm-tour-chip" style={{ background: m[1], color: parseInt(m[1].slice(1, 3), 16) * 0.3 + parseInt(m[1].slice(3, 5), 16) * 0.59 + parseInt(m[1].slice(5, 7), 16) * 0.11 > 170 ? "#111" : "#fff" }} title={SURE[m[5]]}>
      {m[0]}
    </span>
  );
}
function TourInfo({ m, people }: { m: TourMark; people: People }) {
  const t = m[6];
  return (
    <span className="wm-row">
      <Signpost size={15} aria-label="Servertour" /> <TourChip m={m} />
      {m[4] ? <PHead id={m[4]} people={people} size={24} extra={SURE[m[5]]} /> : !m[5] && <span title={SURE[0]}>?</span>}
      {m[5] === 1 && <span title={SURE[1]}>vermutlich</span>}
      {m[7] && <span>{m[7]}</span>}
      <span title="Position x, z (etwa ±10 Blöcke)"><MapPin size={14} aria-hidden /> {m[2]}, {m[3]}</span>
      {t !== null && <MomentLink href={momentHref(TOUR_VIDEO, t)}>{clock(t)}</MomentLink>}
    </span>
  );
}
const clock = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
/** Halt im Video ohne Marker auf Gustafs Karte */
function TourStopInfo({ s, people }: { s: TourStop; people: People }) {
  return (
    <span className="wm-row">
      <Signpost size={15} aria-label="Servertour" /> <PHead id={s[0]} people={people} size={24} extra="Halt ohne Marker auf Gustafs Karte" />
      <span title={s[4] === "bau" ? "Ort: Bauplatz vom 10.10." : "Ort: häufigster Aufenthalt"}><MapPin size={14} aria-hidden /> {s[1]}, {s[2]}{s[4] === "bau" && " ?"}</span>
      <MomentLink href={momentHref(TOUR_VIDEO, s[3])}>{clock(s[3])}</MomentLink>
    </span>
  );
}

/** Kästchen auf der Karte: Fokus auf „Schließen“, Esc schließt, danach Fokus zurück (Liste) bzw. auf die Karte */
function usePopFocus(onClose: () => void) {
  const x = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement, map = x.current?.closest(".wm-map")?.querySelector("canvas");
    x.current?.focus({ preventScroll: true });
    return () => {
      // Nur wenn der Fokus mit dem Kästchen verschwunden ist, nicht wenn schon etwas anderes gewählt wurde
      if (document.activeElement && document.activeElement !== document.body) return;
      (before instanceof HTMLElement && before !== document.body && before.isConnected ? before : map)?.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return x;
}

/** Kästchen am Bauwerk: Name, Erbauer, Hinweis, Ort (Link zum Teilen) */
function BuildingPop({ b, people, onClose }: { b: Building; people: People; onClose: () => void }) {
  const closeBtn = usePopFocus(onClose);
  const [x, z] = buildingCenter(b);
  return (
    <>
      <button ref={closeBtn} type="button" className="wm-pop__x" onClick={onClose} aria-label="Schließen"><X size={16} aria-hidden /></button>
      <b className="wm-pop__title wm-pop__who"><Landmark size={15} aria-hidden /> {b.name}</b>
      {b.by.length > 0 && (
        <span className="wm-pop__by">
          {b.by.map(([id, name]) => (
            <Link key={id} href={`/spieler/${encodeURIComponent(id)}`} prefetch={false} title={name} aria-label={name}>
              <Head id={id} uuid={people[id]?.uuid} name={name} size={26} src={32} decorative />
            </Link>
          ))}
        </span>
      )}
      {b.note && <span className="wm-pop__note">{b.note}</span>}
      <span className="wm-pop__meta">
        <Link href={`/weltkarte?bauwerk=${b.id}`} prefetch={false} title="Link zu diesem Bauwerk"><MapPin size={13} aria-hidden /> {x}, {z}</Link>
        {b.rough && (
          <span title={b.rough === "ort" ? "Nur die Stelle ist bekannt, der Kreis zeigt nicht die Größe" : "Umriss nach den Laufwegen der Spieler geschätzt"}>
            <CircleDashed size={13} aria-hidden /> {b.rough === "ort" ? "nur die Stelle bekannt" : "Umriss geschätzt"}
          </span>
        )}
      </span>
    </>
  );
}

/** Kästchen am Clip auf der Karte: wer, was, wann und direkt zum Clip */
function ClipPop({ c, people, onClose }: { c: ClipPin; people: People; onClose: () => void }) {
  const closeBtn = usePopFocus(onClose);
  return (
    <>
      <button ref={closeBtn} type="button" className="wm-pop__x" onClick={onClose} aria-label="Schließen"><X size={16} aria-hidden /></button>
      <span className="wm-pop__who"><PHead id={c[1]} people={people} size={24} /></span>
      <b className="wm-pop__title">„{c[8]}“</b>
      <span className="wm-pop__meta">
        <span title="Aufrufe"><Eye size={13} aria-hidden /> {num(c[7])}</span>
        <span title="Zeitpunkt">{dayTimeFmt.format(c[2] * 1000)}</span>
        <span title={c[6] ? `geschätzt, auf etwa ${c[6]} Blöcke genau` : "im Clip abgelesen"}><MapPin size={13} aria-hidden /> {c[3]}, {c[4]}{c[6] ? ` ± ${c[6]}` : ""}</span>
      </span>
      <a className="btn btn--small wm-pop__go" href={`https://clips.twitch.tv/${encodeURIComponent(c[0])}`} target="_blank" rel="noopener noreferrer" data-kind="clip">
        <Play size={14} aria-hidden /> Clip ansehen
      </a>
    </>
  );
}

function ClipInfo({ c, people }: { c: ClipPin; people: People }) {
  return (
    <span className="wm-row">
      <Clapperboard size={15} aria-label="Clip" /> <PHead id={c[1]} people={people} size={24} />
      <span>„{c[8]}“</span>
      <span title="Aufrufe"><Eye size={14} aria-hidden /> {num(c[7])}</span>
      <span title="Zeitpunkt">{dayTimeFmt.format(c[2] * 1000)}</span>
      <span title={c[6] ? `geschätzt aus den Positionen davor und danach, auf etwa ${c[6]} Blöcke genau` : "im Clip abgelesen"}>
        <MapPin size={14} aria-hidden /> {c[3]}, {c[4]}{c[6] ? <small> ± {c[6]}</small> : null}
      </span>
      <a href={`https://clips.twitch.tv/${encodeURIComponent(c[0])}`} target="_blank" rel="noopener noreferrer" title="Clip auf Twitch ansehen" data-kind="clip">
        <ExternalLink size={14} aria-hidden /> Twitch
      </a>
      <DayLinks day={isoDayFmt.format(c[2] * 1000)} players={[c[1]]} kinds={["zeitstrahl"]} labels={false} />
    </span>
  );
}

function DeathInfo({ d, p, people }: { d: DeathPin; p: MapPlayer; people: People }) {
  return (
    <span className="wm-row">
      <Skull size={15} aria-label="Tod" /> <PHead id={p.id} people={people} size={24} />
      <span>{d.text || "gestorben"}</span>
      <span title="Zeitpunkt">{dayTimeFmt.format(d.t * 1000)}</span>
      <span title={`Position x, y, z${d.dim ? ` (${DIM_NAME[d.dim]})` : ""}`}><MapPin size={14} aria-hidden /> {d.x}, {d.y}, {d.z}</span>
      <Link href={`/ereignis/${encodeURIComponent(d.id)}`} title="Ereignis">Ereignis</Link>
      <MomentLink href={momentHrefAt(p.id, d.t * 1000)}>Ansehen</MomentLink>
      <DayLinks day={isoDayFmt.format(d.t * 1000)} players={[p.id]} kinds={["zeitstrahl"]} labels={false} />
    </span>
  );
}

function BaseInfo({ b, p, people }: { b: BasePin; p: MapPlayer; people: People }) {
  return (
    <span className="wm-row">
      <House size={15} aria-label="Basis" />
      {b.pf && (
        <Link href="/praefixe" style={{ textDecoration: "none" }}>
          <PrefixTag p={b.pf} title="Zuletzt getragenes Präfix im Ingame-Chat" />
        </Link>
      )}
      <PHead id={p.id} people={people} size={24} />
      <span title="Position"><MapPin size={14} aria-hidden /> {b.x}, {b.z}</span>
      {b.hours !== null && b.days !== null && <span title="Beobachtete Zeit an diesem Ort, solange live">{num(Math.round(b.hours))} h · {num(b.days)} Tage</span>}
      {b.tour && <span title="Marker auf Gustafs Karte in seiner Servertour (12.11.)">Servertour{b.note ? ` · ${b.note}` : ""}</span>}
      {p.n > 0 && <Link href={`/unterwegs?spieler=${encodeURIComponent(p.id)}`} title="Orte und Treffen"><MapPin size={14} aria-hidden /> Unterwegs</Link>}
    </span>
  );
}

/** Tode der gewählten Spieler im Zeitraum */
function DeathList({ list, players, people, sel, onPick }: { list: { d: DeathPin; i: number }[]; players: MapPlayer[]; people: People; sel: number; onPick: (i: number) => void }) {
  if (!list.length) return <p className="wm-wps__none"><Skull size={14} aria-hidden /> Keine Tode mit bekannter Position in diesem Zeitraum und dieser Dimension.</p>;
  return (
    <div className="wm-wps">
      <h3 className="wm-wps__h"><Skull size={16} aria-hidden /> Tode</h3>
      <ul>
        {list.map(({ d, i }) => {
          const p = players[d.pl];
          return (
            <li key={d.id}>
              <button type="button" aria-pressed={sel === i} onClick={() => onPick(i)} title={`${p.name}: auf der Karte zeigen`} style={{ borderLeftColor: playerColor(d.pl) }}>
                <Head id={p.id} uuid={people[p.id]?.uuid} name={p.name} size={20} src={32} decorative />
                {d.text || p.name}
                <span className="wm-wps__when">{dayTimeFmt.format(d.t * 1000)}</span>
              </button>
              <Link href={`/ereignis/${encodeURIComponent(d.id)}`} className="wm-wps__link">Ereignis</Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
