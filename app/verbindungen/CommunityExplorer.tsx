"use client";

import { Seg } from "@/components/Seg";
import { playerHref } from "@/lib/ui/playerHref";
import { utcDayDmFmt } from "@/lib/ui/dateFormats";
import { readSelectedPlayer, writeSelectedPlayer } from "@/lib/ui/selectedPlayer";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { NetzView, NaeheView } from "./CommunityViews";
import { recolor } from "./GroupViews";
import { Head } from "@/components/Head";
import dynamic from "next/dynamic";
import { Box, GitFork, Group, Library, MessageCircle, MessagesSquare, Mic, Network, Rocket, Ruler, SlidersHorizontal, Tag, Tv, Type, type LucideIcon } from "lucide-react";

// 3D und Baum erst beim Öffnen laden (WebGL bzw. Baumberechnung nur im Browser)
const Net3dView = dynamic(() => import("./Net3dView"), { ssr: false });
const TreeView = dynamic(() => import("./TreeView"), { ssr: false });
import { PlayerSearch } from "@/components/PlayerSearch";
import type { GraphEdge, GraphNode } from "@/components/ConnectionGraph";
import type { CommunityCtx } from "./communityCtx";
import { filterEdges } from "@/lib/community/explorerFilter";
import { sumDays, unpackDaily, type DailyNetwork, type PackedDailyNetwork } from "@/lib/community/dailyNetwork";
import { CA_HINT, CA_LABEL, CA_MODES, caParam, type CaMode } from "@/lib/players/onlineSpans";
import { applyMins, DEFAULT_WEIGHTS, KIND_INFO, LINK_KINDS, MIN_INFO, POINTS_KNEE, weigh } from "@/lib/community/connectionWeights";
import { analyzeGroups, groupName, resolutionForCount } from "@/lib/community/groups";
import { type Direction } from "@/lib/community/network";
import { loadOpen, loadSettings, parseSettings, sameWeights, saveOpen, saveSettings, SETTINGS_DEFAULTS, type CommunitySettings, type Show } from "@/lib/community/communitySettings";
import { num, dec2Fmt } from "@/lib/ui/format";

export type CommunityView = "netz" | "distanz" | "baum" | "3d";
const VIEWS: { key: CommunityView; label: string; hint: string; icon: LucideIcon }[] = [
  { key: "netz", label: "Netz", hint: "Alle Verbindungen als Netz; mit Spieler seine Verbindungen", icon: Network },
  { key: "distanz", label: "Distanz", hint: "Wer allen am nächsten steht; mit Spieler alle nach ihrer Distanz zu ihm", icon: Ruler },
  { key: "baum", label: "Baum", hint: "Nur die stärksten Verbindungen: jeder hängt an seinem stärksten Partner", icon: GitFork },
  { key: "3d", label: "3D", hint: "Das Netz als Raum zum Drehen", icon: Box },
];

const SHOW: { key: Show; label: string; hint: string }[] = [
  { key: "alle", label: "Alle", hint: "Alle Spieler" },
  { key: "online", label: "Online", hint: "Nur Spieler, die gerade auf dem Server sind" },
  { key: "live", label: "Live", hint: "Nur Spieler, die gerade streamen" },
];

// Kurz, damit alle drei in eine Zeile passen; die Erklärung steht im Tooltip
const CA_ITEMS = CA_MODES.map((key) => ({ key, label: key === "beide" ? "Beide" : CA_LABEL[key], hint: CA_HINT[key] }));
const DIRECTIONS: { key: Direction; label: string; hint: string }[] = [
  { key: "von", label: "Von ihm", hint: "Wen er raidet, bei wem er schreibt, und weiter über deren Verbindungen" },
  { key: "zu", label: "Zu ihm", hint: "Wer ihn raidet oder bei ihm schreibt, und wer wiederum zu denen" },
  { key: "gegenseitig", label: "Gegenseitig", hint: "Nur Verbindungen, die in beide Richtungen gehen" },
];

/** Mindeststärke in Stufen: fein bei kleinen Werten, bis zu den stärksten Verbindungen */
const MIN_STEPS = [0, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10, 12.5, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 400, 500];

const dayLabel = (d: string) => utcDayDmFmt.format(Date.parse(`${d}T12:00:00Z`));

/** Abschnitte der Seitenleiste und ob sie anfangs offen sind (breit / schmal) */
type Section = "verteilung" | "filter" | "ansicht";
const OPEN_WIDE: Record<Section, boolean> = { verteilung: true, filter: true, ansicht: true };
const OPEN_NARROW: Record<Section, boolean> = { verteilung: false, filter: false, ansicht: false };

type ExplorerProps = {
  nodes: GraphNode[];
  /** Tagesnetz des anfangs gewählten Datenmodus; die anderen werden beim Umschalten nachgeladen */
  initialDaily: PackedDailyNetwork;
  /** Feste Gruppen der Staffel (Mitglieder), wie auf /gruppen */
  fixed: string[][];
  initialView: CommunityView;
  initialCa: CaMode;
  initialFocus: string;
  /** Aus der Adresse (?gruppen=1 / ?gruppen=0); sonst gilt die gespeicherte Einstellung */
  initialGroups: boolean | null;
};

/** Ansicht, Filter und Spieler (in der Adresse) und die übrigen Einstellungen (im Browser gespeichert) */
function useSavedState({ nodes, initialView, initialCa, initialFocus, initialGroups }: Pick<ExplorerProps, "nodes" | "initialView" | "initialCa" | "initialFocus" | "initialGroups">) {
  const [view, setView] = useState<CommunityView>(initialView);
  const [ca, setCa] = useState<CaMode>(initialCa);
  const [focus, setFocus] = useState(initialFocus);
  const [s, setS] = useState<CommunitySettings>(SETTINGS_DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<Record<Section, boolean>>(OPEN_WIDE);
  const [sidebar, setSidebar] = useState(true);
  const set = useCallback((patch: Partial<CommunitySettings>) => setS((p) => ({ ...p, ...patch })), []);

  // Gespeichertes erst nach dem ersten Rendern lesen, sonst passt das Server-HTML nicht
  useEffect(() => {
    const saved = loadSettings();
    const narrow = window.matchMedia("(width < 1100px)").matches;
    const o = loadOpen();
    /* eslint-disable react-hooks/set-state-in-effect -- einmalig nach dem Hydrieren */
    if (saved || initialGroups !== null) setS({ ...(saved ?? SETTINGS_DEFAULTS), ...(initialGroups !== null ? { groups: initialGroups } : {}) });
    setOpen({ ...(narrow ? OPEN_NARROW : OPEN_WIDE), ...(o && !narrow ? (o as Record<Section, boolean>) : {}) });
    if (o?.leiste === false && !narrow) setSidebar(false);
    // ohne ?spieler= den seitenübergreifend gewählten Spieler übernehmen (lib/ui/selectedPlayer.ts)
    if (!initialFocus && !new URL(window.location.href).searchParams.has("spieler")) {
      const stored = readSelectedPlayer();
      if (stored && nodes.some((n) => n.id === stored)) setFocus(stored);
    }
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (loaded) saveSettings(s);
  }, [s, loaded]);
  useEffect(() => {
    if (loaded && !window.matchMedia("(width < 1100px)").matches) saveOpen({ ...open, leiste: sidebar });
  }, [open, sidebar, loaded]);

  // gewählten Spieler für die anderen Seiten merken („Alle Spieler“ vergisst ihn)
  useEffect(() => {
    if (loaded) writeSelectedPlayer(focus || null);
  }, [focus, loaded]);

  // Ansicht, Filter und Spieler in der Adresse halten
  useEffect(() => {
    const u = new URL(window.location.href);
    const put = (k: string, v: string) => (v ? u.searchParams.set(k, v) : u.searchParams.delete(k));
    put("ansicht", view === "netz" ? "" : view);
    u.searchParams.delete("server");
    put("ca", caParam(ca));
    put("spieler", focus);
    // Gruppen sind Standard: nur das Abschalten steht in der Adresse
    if (loaded) put("gruppen", s.groups ? "" : "0");
    // Mit null, damit Next.js die Adresse übernimmt (sonst setzt die Minuten-Aktualisierung sie zurück)
    window.history.replaceState(null, "", u);
  }, [view, ca, focus, s.groups, loaded]);

  return { view, setView, ca, setCa, focus, setFocus, s, setS, open, setOpen, sidebar, setSidebar, set };
}

/** Verbindungen im Zeitraum nach allen Filtern, mit Stärke und Gruppen */
function useConnections(nodes: GraphNode[], data: DailyNetwork, s: CommunitySettings, from: number, to: number, fixed: string[][]) {
  const last = data.days.length - 1;
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const name = useCallback((id: string) => byId.get(id)?.name ?? id, [byId]);

  // Ein Filter für alle Ansichten: Mindestwerte je Art, Spieler (online/live), Mindeststärke, gegenseitig
  const filter = useCallback((all: ReturnType<typeof sumDays>) => filterEdges(all, byId, s), [byId, s]);
  // Ganze Staffel nur einmal summieren (Standard-Zeitraum und Gruppenfarben)
  const full = useMemo(() => (last < 0 ? [] : sumDays(data, 0, last)), [data, last]);
  const summed = useMemo(() => (from === 0 && to === last ? full : sumDays(data, from, to)), [data, from, to, last, full]);
  // Nach den Mindestwerten je Art (darauf beziehen sich Mindeststärke-Stufen und „von … Verbindungen“)
  const raw = useMemo(() => summed.map((e) => applyMins(e, s.mins)), [summed, s.mins]);
  const counts = useMemo(() => filter(summed), [filter, summed]);
  // Mindeststärke-Stufen bis zur stärksten Verbindung (darüber bliebe nichts übrig)
  const minSteps = useMemo(() => {
    const top = Math.max(0, ...raw.map((e) => weigh(e, s.weights).weight));
    const steps = MIN_STEPS.filter((v) => v <= top);
    return s.min > (steps.at(-1) ?? 0) ? [...steps, s.min] : steps;
  }, [raw, s.weights, s.min]);
  const weighted: GraphEdge[] = useMemo(() => counts.map((e) => ({ ...e, ...weigh(e, s.weights) })), [counts, s.weights]);
  // Standard: feste Gruppen. Eigene nur rechnen, wenn sie gezeigt werden (die Suche nach der Anzahl ist teuer)
  const given = s.groups && s.count === 0 && fixed.length ? fixed : undefined;
  const resolution = useMemo(() => (!s.groups || !s.count ? 1 : resolutionForCount(counts, s.weights, s.count)), [counts, s.weights, s.count, s.groups]);
  // Gruppenfarben aus der ganzen Staffel (gleiche Einstellungen), damit Gruppen beim Verschieben des Zeitraums ihre Farbe behalten
  const season = useMemo(() => filter(full), [full, filter]);
  const anchorColor = useMemo(() => {
    if (!s.groups || given || (from === 0 && to === last)) return null;
    const a = analyzeGroups(season, s.weights, resolution);
    const color = new Map<string, string>();
    for (const g of a.groups) for (const m of g.members) color.set(m.id, g.color);
    return (id: string) => color.get(id) ?? null;
  }, [season, s.weights, resolution, from, to, last, s.groups, given]);
  const analysis = useMemo(() => {
    const a = analyzeGroups(counts, s.weights, resolution, given);
    return anchorColor ? recolor(a, anchorColor) : a;
  }, [counts, s.weights, resolution, anchorColor, given]);
  const groupColor = useCallback((id: string) => analysis.groups[analysis.groupOf.get(id) ?? -1]?.color ?? null, [analysis]);

  return { byId, name, raw, counts, minSteps, weighted, analysis, groupColor };
}

/** Summen für die Kacheln */
function sumsOf(counts: ReturnType<typeof sumDays>) {
  const raids = counts.reduce((a, e) => a + e.raidsAB + e.raidsBA, 0);
  const chats = counts.reduce((a, e) => a + e.chats, 0);
  const msgs = counts.reduce((a, e) => a + e.msgsAB + e.msgsBA, 0);
  const titleHours = Math.round(counts.reduce((a, e) => a + e.titleAB + e.titleBA, 0) / 3600);
  const voiceHours = Math.round(counts.reduce((a, e) => a + (e.voiceSeconds ?? 0), 0) / 3600);
  const costreamHours = Math.round(counts.reduce((a, e) => a + (e.costreamSeconds ?? 0), 0) / 3600);
  const shelf = counts.reduce((a, e) => a + (e.shelfAB ?? 0) + (e.shelfBA ?? 0), 0);
  const clan = counts.filter((e) => e.clanDays).length;
  const linked = new Set(counts.flatMap((e) => [e.a, e.b])).size;
  return { raids, chats, msgs, titleHours, voiceHours, costreamHours, shelf, clan, linked };
}

/** Tagesnetz des gewählten Datenmodus; andere Modi werden beim ersten Umschalten geladen, bis dahin bleibt der vorige stehen */
function useDaily(ca: CaMode, initialCa: CaMode, initial: PackedDailyNetwork): DailyNetwork {
  const [byMode, setByMode] = useState<Partial<Record<CaMode, DailyNetwork>>>(() => ({ [initialCa]: unpackDaily(initial) }));
  const [shown, setShown] = useState<CaMode>(initialCa);
  useEffect(() => {
    if (byMode[ca]) return;
    let off = false;
    fetch("/verbindungen/daten", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ca }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ daily: PackedDailyNetwork }>) : null))
      .then((j) => {
        if (off || !j) return;
        setByMode((m) => ({ ...m, [ca]: unpackDaily(j.daily) }));
        setShown(ca);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [ca, byMode]);
  return (byMode[ca] ?? byMode[shown])!;
}

/** Einstellungen, gefilterte Verbindungen und Summen */
function useExplorer({
  nodes,
  initialDaily,
  fixed,
  initialView,
  initialCa,
  initialFocus,
  initialGroups,
}: ExplorerProps) {
  const { view, setView, ca, setCa, focus, setFocus, s, setS, open, setOpen, sidebar, setSidebar, set } = useSavedState({ nodes, initialView, initialCa, initialFocus, initialGroups });

  // Zeitraum: von–bis als Tage; „bis“ leer = immer der neueste Tag
  const data = useDaily(ca, initialCa, initialDaily);
  const last = data.days.length - 1;
  const [range, setRange] = useState<{ from: number; to: number | null }>({ from: 0, to: null });
  const to = range.to === null ? last : Math.min(range.to, last);
  const from = Math.min(range.from, to);
  const pickRange = (f: number, t: number) => setRange({ from: f, to: t >= last ? null : t });

  // Baum ohne Gruppen: die (teure) Gruppensuche gar nicht erst rechnen, gespeicherte Einstellung bleibt
  const sUsed = useMemo(() => (view === "baum" && s.groups ? { ...s, groups: false } : s), [s, view]);
  const { byId, name, raw, counts, minSteps, weighted, analysis, groupColor } = useConnections(nodes, data, sUsed, from, to, fixed);

  const select = useCallback((id: string) => setFocus((cur) => (cur === id && id ? cur : id)), [setFocus]);
  const [hover, setHover] = useState<string | null>(null);
  const c: CommunityCtx = { nodes, byId, name, counts, weighted, weights: s.weights, analysis, groupColor, s, set, focus, select, hover, setHover };

  const { raids, chats, msgs, titleHours, voiceHours, costreamHours, shelf, clan, linked } = sumsOf(counts);
  const activeCount = raw.filter((e) => weigh(e, s.weights).weight > 0).length;
  const sizes = analysis.groups.map((g) => g.members.length);
  const changed = JSON.stringify(s) !== JSON.stringify(parseSettings(null)) || from !== 0 || to !== last;
  const fg = s.groups && focus ? analysis.groupOf.get(focus) : undefined;
  const minCount = LINK_KINDS.filter((k) => s.mins[k] > 0).length;
  const linkedFocus = !!focus && counts.some((e) => e.a === focus || e.b === focus);

  // Verteilung: Name anklicken = nur das zählt, nochmal anklicken = wieder ausgewogen
  const activeKinds = LINK_KINDS.filter((k) => s.weights[k] > 0);
  const solo = activeKinds.length === 1 ? activeKinds[0] : null;
  const balanced = sameWeights(s.weights, DEFAULT_WEIGHTS);
  const soloPick = (k: (typeof LINK_KINDS)[number]) =>
    set({
      weights:
        solo === k
          ? DEFAULT_WEIGHTS
          : (Object.fromEntries(LINK_KINDS.map((x) => [x, x === k ? s.weights[k] || DEFAULT_WEIGHTS[k] : 0])) as CommunitySettings["weights"]),
    });

  // „Selbst einstellen“ offen? Im Browser gemerkt (wie die Abschnitte darin)
  const [adv, setAdvState] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- gespeicherte Wahl erst nach dem Hydrieren lesen
      if (localStorage.getItem("ac.verbindungen.selbst") === "1") setAdvState(true);
    } catch {}
  }, []);
  const setAdv = (o: boolean) => {
    setAdvState(o);
    try {
      localStorage.setItem("ac.verbindungen.selbst", o ? "1" : "0");
    } catch {}
  };

  const sec = (k: Section, title: string, summary: React.ReactNode, body: React.ReactNode) => (
    <details className="cs__sec" open={open[k]} onToggle={(e) => setOpen((o) => ({ ...o, [k]: (e.target as HTMLDetailsElement).open }))}>
      <summary>
        <span className="eyebrow">{title}</span>
        <span className="muted cs__sum">{summary}</span>
      </summary>
      <div className="cs__body">{body}</div>
    </details>
  );

  return { adv, setAdv, raids, chats, voiceHours, costreamHours, titleHours, msgs, shelf, clan, counts, activeCount, s, fg, linked, analysis, sidebar, view, setView, setSidebar, nodes, focus, select, set, ca, setCa, changed, setS, setRange, name, byId, linkedFocus, sizes, last, from, to, data, pickRange, sec, balanced, solo, soloPick, minCount, minSteps, c };
}
type ExplorerView = ReturnType<typeof useExplorer>;

/**
 * Verbindungen: Netz und Distanz (Gruppen abschaltbar) sind nur verschiedene Blicke auf dieselben Daten. Alle Einstellungen
 * (Zeitraum, Verteilung, Filter, Gruppen) gelten für jede Ansicht; ein gewählter Spieler bleibt beim Wechsel
 * gewählt und macht jede Ansicht spielerspezifisch. Ansicht, Filter und Spieler stehen in der Adresse, die übrigen
 * Einstellungen bleiben im Browser gespeichert.
 */
export function CommunityExplorer(props: Parameters<typeof useExplorer>[0]) {
  const v = useExplorer(props);
  const { sidebar } = v;
  return (
    <div className="stack" style={{ "--stack": "16px" } as React.CSSProperties}>
      <Kennzahlen v={v} />

      <div className="conn__layout" data-nosidebar={!sidebar || undefined}>
        <Leiste v={v} />

        <Hauptbild v={v} />
      </div>
    </div>
  );
}

/** Kennzahlen als schmale Reihe: Symbol, Zahl, Stichwort; Erklärung beim Überfahren */
function Kennzahlen({ v }: { v: ExplorerView }) {
  const { raids, chats, voiceHours, costreamHours, titleHours, msgs, shelf, clan, counts, activeCount, s, fg, linked, analysis, focus } = v;
  // Gewählter Spieler bleibt auf den Zielseiten gewählt
  const sp = focus ? `spieler=${encodeURIComponent(focus)}` : "";
  const items: { icon: LucideIcon; tone: string; value: string; label: string; href?: string; hint: string }[] = [
    { icon: Rocket, tone: "twitch", value: num(raids), label: "Raids", href: "/raids", hint: "Raids von einem Stream in den anderen" },
    { icon: MessagesSquare, tone: "diamond", value: num(chats), label: "geteilte Chats", href: `/ereignisse?t=shared_chat_start${sp && `&${sp}`}`, hint: "Je Paar von Spielern, die gemeinsam im geteilten Chat waren" },
    { icon: Tv, tone: "redstone", value: `${num(costreamHours)} Std`, label: "gemeinsam live", href: `/zeitstrahl?ansicht=gemeinsam${sp && `&${sp}`}`, hint: "Zeit, in der Paare über „Gemeinsam streamen“ zusammen live waren (je Paar gezählt)" },
    { icon: Mic, tone: "amethyst", value: `${num(voiceHours)} Std`, label: "Voicechat", href: `/voicechat${sp && `?${sp}`}`, hint: "Gemeinsame Zeit von Paaren in derselben Voicechat-Gruppe, gelesen aus den Stream-Aufnahmen (je Paar gezählt)" },
    { icon: Type, tone: "grass", value: `${num(titleHours)} Std`, label: "im Titel", href: `/ereignisse?t=stream_title${sp && `&${sp}`}`, hint: "Stream-Zeit, in der Spieler einen anderen im Titel nannten („WG mit @…“), höchstens 8 Std je Tag und Paar" },
    { icon: MessageCircle, tone: "gold", value: num(msgs), label: "Chat-Nachrichten", href: `/treffpunkt${sp && `?${sp}`}`, hint: "Nachrichten von Spielern im Twitch-Chat eines anderen Spielers" },
    { icon: Library, tone: "pink", value: num(shelf), label: "Regal", href: "/twitch#tw-regal", hint: "Empfehlungen eines Spielers für einen anderen im Streamer-Regal auf Twitch (seit 16.12.)" },
    { icon: Tag, tone: "dirt", value: num(clan), label: "Clantag-Paare", href: "/praefixe", hint: "Paare, die an mindestens einem Tag im Ingame-Chat dasselbe Präfix trugen" },
    { icon: Network, tone: "ender", value: num(counts.length), label: "Verbindungen", hint: `${num(counts.length)} von ${num(activeCount)} Verbindungen nach den Filtern` },
    {
      icon: Group,
      tone: "sky",
      value: !s.groups ? num(linked) : fg !== undefined ? num(analysis.groups[fg].members.length) : num(analysis.groups.length),
      label: !s.groups ? "Spieler im Netz" : fg !== undefined ? "in seiner Gruppe" : "Gruppen",
      hint: s.groups ? "Gruppen: wer untereinander deutlich enger verbunden ist als mit dem Rest" : "Spieler mit mindestens einer Verbindung",
    },
  ];
  return (
    <ul className="cfigs" aria-label="Kennzahlen">
      {items.map((it) => {
        const I = it.icon;
        const body = (
          <>
            <I className="cfigs__ic" width={16} height={16} aria-hidden="true" />
            <b className="num">{it.value}</b> <span>{it.label}</span>
          </>
        );
        return (
          <li key={it.label} data-tone={it.tone}>
            {it.href ? (
              <Link href={it.href} prefetch={false} title={it.hint}>
                {body}
              </Link>
            ) : (
              <span title={it.hint}>{body}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Seitenleiste mit allen Einstellungen */
function Leiste({ v }: { v: ExplorerView }) {
  const { sidebar, view, setView, setSidebar, nodes, focus, select, s, set, ca, setCa, changed, setS, setRange } = v;
  return (
    sidebar && (
      <aside className="conn__side box cs" data-tone="white" id="comm-settings" aria-label="Einstellungen">
        <div className="cs__head">
          <div className="gb__seg comm__views" role="tablist" aria-label="Ansicht">
            {VIEWS.map((v) => (
              <button key={v.key} type="button" role="tab" aria-selected={view === v.key} title={v.hint} onClick={() => setView(v.key)}>
                <v.icon width={15} height={15} aria-hidden="true" /> {v.label}
              </button>
            ))}
          </div>
          <button type="button" className="pick__x cs__hide" onClick={() => setSidebar(false)} aria-label="Einstellungen ausblenden" title="Einstellungen ausblenden">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2.5" /></svg>
          </button>
        </div>
        <div className="comm__player">
          <PlayerSearch players={nodes} value={focus} onChange={select} label="Spieler auswählen" empty={{ label: "Alle Spieler" }} />
        </div>
        <ProfilLink v={v} />
        <div className="cs__toggles">
          {v.view !== "baum" && (
            <Toggle on={s.groups} onClick={() => set({ groups: !s.groups })} title="Wer untereinander deutlich enger verbunden ist als mit dem Rest (Louvain). Sagt nichts über echte Freundschaften.">
              <Group width={14} height={14} aria-hidden="true" /> Gruppen
            </Toggle>
          )}
          <Seg label="Daten" caption="Daten" items={CA_ITEMS} value={ca} onPick={setCa} />
        </div>
        <Zeitraum v={v} />
        <DistanzAbschnitt v={v} />
        {/* Zum Herumspielen: standardmäßig zu, damit der Graph ohne Einstellungen bedienbar bleibt */}
        <details className="cs__adv" open={v.adv} onToggle={(e) => v.setAdv((e.target as HTMLDetailsElement).open)}>
          <summary title="Gewichtung, Filter und Gruppenzahl selbst einstellen">
            <SlidersHorizontal width={15} height={15} aria-hidden="true" /> Selbst einstellen
            {changed && <span className="cs__changed" title="Eigene Einstellungen aktiv">geändert</span>}
          </summary>
          <GruppenZeile v={v} />
          <Verteilung v={v} />
          <Filter v={v} />
        </details>
        {changed && (
          <button
            type="button"
            className="linkbtn cs__reset"
            onClick={() => {
              setS({ ...SETTINGS_DEFAULTS });
              setRange({ from: 0, to: null });
            }}
          >
            Alles zurücksetzen
          </button>
        )}
      </aside>
    )
  );
}

/** Link zum gewählten Spieler */
function ProfilLink({ v }: { v: ExplorerView }) {
  const { focus, name, byId, fg, linkedFocus, analysis } = v;
  return (
    focus && (
      <Link className="cs__profile" href={playerHref(focus)} title={`Profil von ${name(focus)} öffnen`}>
        <Head id={focus} uuid={byId.get(focus)?.uuid} name={name(focus)} size={24} decorative />
        <span>
          <b>Profil von {name(focus)}</b>
          {(fg !== undefined || !linkedFocus) && <small className="muted">{fg !== undefined ? groupName(analysis.groups[fg], name) : "in diesem Zeitraum ohne Verbindung"}</small>}
        </span>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2.5" /></svg>
      </Link>
    )
  );
}

/** Anzahl der Gruppen */
function GruppenZeile({ v }: { v: ExplorerView }) {
  const { s, analysis, sizes, set, view, focus } = v;
  return (
    s.groups &&
    view !== "baum" && (
      <div className="cs__groupbar">
        <Seg
          label="Einteilung"
          items={[
            { key: "fest", label: "Feste Gruppen", hint: "Die Gruppen der Staffel, wie auf der Seite „Gruppen“" },
            { key: "eigene", label: "Eigene Anzahl", hint: "Nach den Einstellungen unten neu eingeteilt" },
          ]}
          value={s.count ? "eigene" : "fest"}
          onPick={(k) => set({ count: k === "fest" ? 0 : s.count || 6 })}
        />
        {s.count > 0 && <label className="cs__row" title={`Gewünschte Zahl, so nah wie möglich. Gefunden: ${num(analysis.groups.length)} Gruppen, größte ${num(Math.max(0, ...sizes))} Spieler, ${num(sizes.filter((n) => n === 1).length)} allein`}>
          <span>Anzahl</span>
          <input type="range" min={2} max={40} step={1} value={s.count} onChange={(e) => set({ count: Number(e.target.value) })} />
          <b className="num">{num(s.count)}</b>
        </label>}
        {view === "netz" && !focus && (
          <Toggle on={s.groupMap} onClick={() => set({ groupMap: !s.groupMap })} title="Nur die Anführer, Linien = Verbindungen zwischen den Gruppen">
            Ein Kopf je Gruppe
          </Toggle>
        )}
      </div>
    )
  );
}

/** Tage von–bis */
function Zeitraum({ v }: { v: ExplorerView }) {
  const { last, from, to, data, pickRange } = v;
  return (
    last >= 0 && (
      <div className="cs__time">
        <span className="eyebrow">Zeitraum</span>
        <span className="cs__dates">{from === to ? dayLabel(data.days[to]) : `${dayLabel(data.days[from])} – ${dayLabel(data.days[to])}`}</span>
        <DayRange last={last} from={from} to={to} label={(i) => dayLabel(data.days[i])} onChange={pickRange} />
      </div>
    )
  );
}

/** Richtung und Ringe der Distanz-Ansicht */
function DistanzAbschnitt({ v }: { v: ExplorerView }) {
  const { view, sec, focus, s, set, linked } = v;
  return (
    view === "distanz" &&
    sec(
      "ansicht",
      focus ? "Distanz" : "Zentralität",
      focus ? `${s.scale === "naehe" ? "nach Nähe" : "nach Schritten"} · ${DIRECTIONS.find((d) => d.key === s.dir)!.label}` : DIRECTIONS.find((d) => d.key === s.dir)!.label,
      <>
        <Seg label="Richtung" caption="Richtung" items={DIRECTIONS} value={s.dir} onPick={(dir) => set({ dir })} />
        {focus && (
          <>
            <Seg
              label="Ringe"
              items={[
                { key: "naehe", label: "Nach Nähe", hint: "Abstand zur Mitte = Nähe (stärkere Verbindungen weiter innen)" },
                { key: "schritte", label: "Nach Schritten", hint: "Ein Ring je Schritt über andere Spieler" },
              ]}
              value={s.scale}
              onPick={(scale) => set({ scale })}
            />
            <label className="cs__row" title="So viele der Nächsten zeigen">
              <span>Spieler</span>
              <input type="range" min={5} max={Math.max(10, linked - 1)} step={1} value={s.maxNodes === 0 ? Math.max(10, linked - 1) : s.maxNodes} onChange={(e) => set({ maxNodes: Number(e.target.value) >= linked - 1 ? 0 : Number(e.target.value) })} />
              <b className="num">{s.maxNodes === 0 ? "alle" : s.maxNodes}</b>
            </label>
            <Toggle on={s.showAll} onClick={() => set({ showAll: !s.showAll })} title="Spieler ohne Weg zu ihm am Rand zeigen">
              Nicht verbundene außen
            </Toggle>
          </>
        )}
      </>,
    )
  );
}

/** Was wie viel zählt */
function Verteilung({ v }: { v: ExplorerView }) {
  const { sec, balanced, solo, s, soloPick, set } = v;
  return (
    sec(
      "verteilung",
      "Verteilung",
      balanced ? "ausgewogen" : solo ? `nur ${KIND_INFO[solo].label}` : "eigene",
      <>
        {LINK_KINDS.map((k) => {
          const w = s.weights[k];
          return (
            <div key={k} className="cs__row" data-off={w === 0 || undefined}>
              <button
                type="button"
                className="cs__kind"
                aria-pressed={solo === k}
                onClick={() => soloPick(k)}
                title={`${KIND_INFO[k].hint}. ${solo === k ? "Anklicken: wieder alles ausgewogen" : "Anklicken: nur das zählt"}`}
              >
                <i style={{ background: KIND_INFO[k].color }} aria-hidden="true" /> {KIND_INFO[k].label}
              </button>
              <input
                type="range"
                min={0}
                max={5}
                step={0.25}
                value={w}
                onChange={(e) => set({ weights: { ...s.weights, [k]: Number(e.target.value) } })}
                aria-label={`Gewicht ${KIND_INFO[k].label}`}
                aria-valuetext={w === 0 ? "aus" : `Faktor ${dec2Fmt.format(w)}`}
                title={w === 0 ? "zählt nicht" : `${KIND_INFO[k].unit(w)}; über ${POINTS_KNEE} P. je Paar wächst es langsamer`}
              />
              <b className="num">{w === 0 ? "aus" : `×${dec2Fmt.format(w)}`}</b>
            </div>
          );
        })}
        {!balanced && (
          <button type="button" className="linkbtn cs__balance" onClick={() => set({ weights: DEFAULT_WEIGHTS })}>
            Ausgewogen
          </button>
        )}
      </>,
    )
  );
}

/** Mindestwerte und Auswahl */
function Filter({ v }: { v: ExplorerView }) {
  const { sec, minCount, s, set, minSteps } = v;
  return (
    sec(
      "filter",
      "Filter",
      [minCount ? `${minCount} Mindestwert${minCount === 1 ? "" : "e"}` : null, s.min ? `ab ${dec2Fmt.format(s.min)} P.` : null, s.mutual ? "gegenseitig" : null, s.show !== "alle" ? SHOW.find((x) => x.key === s.show)!.label : null].filter(Boolean).join(" · ") || "keine",
      <>
        <span className="cs__sub muted">Mindestwert je Paar: darunter zählt die Art nicht</span>
        {LINK_KINDS.map((k) => {
          const st = MIN_INFO[k].steps;
          const v = s.mins[k];
          return (
            <label key={k} className="cs__row cs__row--min" data-off={s.weights[k] === 0 || undefined} title={MIN_INFO[k].hint}>
              <span className="cs__kind">
                <i style={{ background: KIND_INFO[k].color }} aria-hidden="true" /> {KIND_INFO[k].label}
              </span>
              <input
                type="range"
                min={0}
                max={st.length - 1}
                step={1}
                value={Math.max(0, st.findIndex((x) => x >= v))}
                onChange={(e) => set({ mins: { ...s.mins, [k]: st[Number(e.target.value)] } })}
                aria-label={`Mindestwert ${KIND_INFO[k].label}`}
                aria-valuetext={v === 0 ? "alle" : `ab ${MIN_INFO[k].label(v)}`}
              />
              <b className="num">{v === 0 ? "alle" : MIN_INFO[k].label(v)}</b>
            </label>
          );
        })}
        <div className="cs__toggles">
          <Seg label="Spieler" caption="Spieler" items={SHOW} value={s.show} onPick={(show) => set({ show })} />
          <Toggle on={s.mutual} onClick={() => set({ mutual: !s.mutual })} title="Nur, wenn beide etwas für den anderen tun: raiden sich, schreiben beieinander, nennen sich im Titel oder teilen einen Chat">
            Nur gegenseitige
          </Toggle>
        </div>
        <label className="cs__row" title="Schwächere Verbindungen ausblenden (gilt auch für Distanz und Gruppen)">
          <span>Mindeststärke</span>
          <input
            type="range"
            min={0}
            max={minSteps.length - 1}
            step={1}
            value={Math.max(0, minSteps.findIndex((v) => v >= s.min))}
            onChange={(e) => set({ min: minSteps[Number(e.target.value)] })}
            aria-valuetext={s.min === 0 ? "alle" : `ab ${dec2Fmt.format(s.min)} Punkten`}
          />
          <b className="num">{s.min === 0 ? "alle" : `${dec2Fmt.format(s.min)} P.`}</b>
        </label>
      </>,
    )
  );
}

/** Netz, Distanz, Baum oder 3D */
function Hauptbild({ v }: { v: ExplorerView }) {
  const { sidebar, setSidebar, last, view, c } = v;
  return (
    <div className="conn__main">
      {!sidebar && (
        <button type="button" className="btn btn--small cs__open" data-tone="white" onClick={() => setSidebar(true)} aria-controls="comm-settings" aria-expanded="false">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M11 3L6 8l5 5" fill="none" stroke="currentColor" strokeWidth="2.5" /></svg> Einstellungen
        </button>
      )}
      {last < 0 ? (
        <p className="muted">Noch keine Verbindungen erfasst.</p>
      ) : view === "3d" ? (
        <Net3dView c={c} />
      ) : view === "baum" ? (
        <TreeView c={c} />
      ) : view === "netz" ? (
        <NetzView c={c} />
      ) : (
        <NaeheView c={c} />
      )}
    </div>
  );
}

/** Schalter: an = dunkel, aus = ausgegraut */
function Toggle({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button type="button" className="cs__toggle" aria-pressed={on} onClick={onClick} title={title}>
      {children}
    </button>
  );
}

/** Zeitraum als ein Regler mit zwei Griffen (von, bis); die Griffe schieben sich gegenseitig */
function DayRange({ last, from, to, label, onChange }: { last: number; from: number; to: number; label: (i: number) => string; onChange: (from: number, to: number) => void }) {
  const f = last > 0 ? from / last : 0;
  const t = last > 0 ? to / last : 1;
  return (
    <div className="cs__range" style={{ "--a": f, "--b": t } as React.CSSProperties}>
      <input
        type="range"
        min={0}
        max={Math.max(0, last)}
        step={1}
        value={from}
        onChange={(e) => {
          const v = Number(e.target.value);
          onChange(v, Math.max(v, to));
        }}
        aria-label="Von"
        aria-valuetext={label(from)}
      />
      <input
        type="range"
        min={0}
        max={Math.max(0, last)}
        step={1}
        value={to}
        onChange={(e) => {
          const v = Number(e.target.value);
          onChange(Math.min(v, from), v);
        }}
        aria-label="Bis"
        aria-valuetext={label(to)}
      />
    </div>
  );
}

