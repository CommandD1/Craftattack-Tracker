"use client";

import { useEffect, useRef, useState } from "react";
import { Footprints, Group, LogIn, Mic, Pause, Play, Rabbit, Radio, Tv, Turtle } from "lucide-react";
import { Seg } from "@/components/Seg";
import { PlayerSearch } from "@/components/PlayerSearch";
import { GanttLiveSegment } from "@/components/GanttLiveSegment";
import { readSelectedPlayer, writeSelectedPlayer } from "@/lib/ui/selectedPlayer";
import { postJson } from "@/lib/ui/postJson";
import { headUrl } from "@/lib/ui/format";
import { Icon } from "@/components/Icons";
import { H, makePlan, type Plan } from "./plan";
import { Explain } from "@/components/Explain";

export interface TreffpunktData {
  day: string;
  /** folgender Tag mit Daten (für den nahtlosen Übergang) oder null */
  next: string | null;
  /** Beginn des Tages (00:00 Berlin) in ms */
  start: number;
  players: { id: string; name: string; uuid: string | null }[];
  /** je Spieler [von, bis) in Minuten ab `start` */
  online: Record<string, [number, number][]>;
  /** je Spieler [von, bis, Gruppe) in Minuten ab `start` */
  voice: Record<string, [number, number, number][]>;
  /** Farbnummer je Gruppe */
  colors: number[];
  /** Live-Abschnitte je Spieler (Minuten ab `start`), Aufzeichnung mit Position am Abschnittsanfang (Sekunden) */
  live: Record<string, { a: number; b: number; vod: { kind: "twitch" | "youtube"; id: string; offset: number } | null; youtube?: boolean }[]>;
  /** AFK-Abschnitte je Spieler (Minuten ab `start`), Art: Mobs oder Blöcke farmen */
  afk: Record<string, [number, number, string | null][]>;
  /** Nachrichten von Spielern im Twitch-Chat anderer Spieler: [Minute ab `start`, von, an, Text] */
  chat: [number, string, string, string][];
  /** Ingame-Chat: [Minute ab `start`, Spieler, Text] */
  ingame: [number, string, string][];
  /** Raids auf Spieler des Tages: [Minute, Raidender (Spieler-ID, falls Teilnehmer, sonst null), Name, Ziel, Zuschauer] */
  raids: [number, string | null, string, string, number][];
  /** Live, aber nicht auf dem Server (äußerer Ring): Abschnitte [von, bis, 0 = Twitch / 1 = nur YouTube] */
  ring: { id: string; name: string; uuid: string | null; spans: [number, number, number][] }[];
}

/** Tempo: Spielminuten je Sekunde */
const SPEEDS = [
  { key: "3", label: <><Turtle size={15} aria-hidden /> <span className="wb__sl">Gemütlich</span></>, hint: "3 Spielminuten je Sekunde" },
  { key: "8", label: <><Footprints size={15} aria-hidden /> <span className="wb__sl">Normal</span></>, hint: "8 Spielminuten je Sekunde" },
  { key: "20", label: <><Rabbit size={15} aria-hidden /> <span className="wb__sl">Turbo</span></>, hint: "20 Spielminuten je Sekunde" },
] as const;
type Speed = (typeof SPEEDS)[number]["key"];

/** Fröhliche Blasenfarben (Farbnummer der Gruppe → Farbe) */
const PALETTE = ["#ff8fab", "#7bdff2", "#b2f7a5", "#ffd166", "#c3a6ff", "#ff9f6e", "#6ee7c8", "#f7a8ff", "#a0c4ff", "#fdffb6"];

/** Sternchen, wenn eine Blase entsteht */
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: string };
/** Was auf dem Bildschirm steht (gleitet weich zum Plan) */
type Shown = { x: number; y: number; on: boolean; grp: number; lastGrp: number; hop: number; ev: number };
/** ein geplanter Tag mit dem, was davon gerade zu sehen ist */
type Bubble = { x: number; y: number; r: number; s: number; live: boolean; col: string };
type Day = { data: TreffpunktData; plan: Plan; imgs: HTMLImageElement[]; shown: Shown[]; visits?: { speed: number; list: Visit[] }; raidFx?: RaidFx[]; idx?: Map<string, number>; ringImgs?: HTMLImageElement[]; ring?: RingState };
/** Außenring: Sichtbarkeit und Winkel je Kopf (Echtzeit), Heimatwinkel je Live-Abschnitt, eigene Raids */
type RingState = { a: Float64Array; ang: Float64Array; home: (number | null)[][]; raids: { t: number; q: number }[][]; lastT: number };
/** so weit voraus (Spielminuten) wandert ein Kopf auf dem Außenring schon zu dem, den er gleich raidet */
const RAID_LOOK = 90;
/** Wandertempo auf dem Außenring in Bogenmaß je Spielminute (etwa Gehtempo) */
const RING_V = 0.045;
const wrapAng = (d: number) => ((((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
/** Besuch eines Kopfes bei einem anderen, um ihm Twitch-Nachrichten zu sagen (alles in Spielminuten) */
type Visit = { p: number; q: number; a: number; b: number; ramp: number; msgs: { t: number; e: number; text: string }[] };

const clock = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dateFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: "Europe/Berlin" });

const TWITCH = "#9146ff";
const YOUTUBE = "#ff0033";
/** Live-Abschnitt (mit Plattform) bzw. AFK-Art zur Minute t, sonst null */
const liveAt = (D: TreffpunktData, id: string, t: number) => D.live[id]?.find((x) => x.a <= t && t < x.b) ?? null;
const afkAt = (D: TreffpunktData, id: string, t: number) => D.afk[id]?.find(([a, b]) => a <= t && t < b) ?? null;
const AFK_LABEL: Record<string, string> = { mobs: "AFK, farmt Mobs", blocks: "AFK, baut Blöcke ab" };
/** Zusatz „live“/„AFK“ für Sätze und Tooltips */
function status(D: TreffpunktData, id: string, t: number) {
  const l = liveAt(D, id, t);
  const a = afkAt(D, id, t);
  return [l ? (l.youtube ? "live auf YouTube" : "live") : "", a ? (a[2] ? AFK_LABEL[a[2]] : "AFK") : ""].filter(Boolean);
}

/** Was der fokussierte Spieler gerade tut, in einem Satz */
function describe(P: Plan, D: TreffpunktData, fp: number, k: number): string {
  const extra = status(D, D.players[fp].id, k * P.dtm);
  return [doing(P, D, fp, k), ...extra].join(" · ");
}

function doing(P: Plan, D: TreffpunktData, fp: number, k: number): string {
  const i = fp * P.K + k;
  if (P.vis[i] <= 0) {
    let j = k;
    while (j < P.K && P.vis[fp * P.K + j] <= 0) j++;
    if (j >= P.K) return "ist offline und kommt an diesem Tag nicht mehr";
    return `ist offline und kommt um ${clock.format(D.start + j * P.dtm * 60_000)} Uhr`;
  }
  const g = P.grp[i];
  if (g < 0) return "ist online, aber gerade in keiner Gruppe";
  const mates = D.players.flatMap((pl, q) => (q !== fp && P.grp[q * P.K + k] === g ? [pl.name] : []));
  return mates.length ? `sitzt mit ${mates.join(", ")} zusammen` : "sitzt in einer Gruppe";
}

/**
 * Alle Besuche des Tages im Voraus: Der Absender macht sich `ramp` vor der Nachricht auf den Weg, bleibt `hold` nach der
 * letzten Nachricht an den Empfänger stehen und geht dann zurück auf seinen geplanten Weg. Beides wächst mit dem Tempo, damit
 * die Sprechblase auch bei „Turbo“ lesbar bleibt. Folgen mehrere Nachrichten an denselben, bleibt der Kopf dort.
 */
function planVisits(D: TreffpunktData, P: Plan, speed: number): Visit[] {
  const hold = Math.min(30, Math.max(4, speed * 2.5));
  const ramp = Math.min(8, Math.max(1.5, speed * 0.6));
  const idx = new Map(D.players.map((pl, i) => [pl.id, i]));
  const on = (p: number, t: number) => t >= 0 && t <= 1440 && P.vis[p * P.K + Math.min(P.K - 1, Math.round(t / P.dtm))] > 0.5;
  const last = new Map<number, Visit>();
  const out: Visit[] = [];
  for (const [t, from, to, text] of D.chat) {
    const p = idx.get(from);
    const q = idx.get(to);
    if (p === undefined || q === undefined || !on(p, t) || !on(q, t)) continue;
    const v = last.get(p);
    if (v && v.q === q && t - v.msgs.at(-1)!.t <= hold) {
      v.msgs.push({ t, e: 0, text });
      v.b = t + hold;
      continue;
    }
    // ein laufender Besuch bei jemand anderem endet früher, damit der Kopf rechtzeitig weiterkommt
    if (v) v.b = Math.max(v.msgs.at(-1)!.t + Math.min(hold, 2), Math.min(v.b, t - 2 * ramp));
    const a = Math.max(t - ramp, v ? v.b + v.ramp : -Infinity);
    if (a > t + hold / 2) continue;
    const nv: Visit = { p, q, a, b: t + hold, ramp, msgs: [{ t, e: 0, text }] };
    last.set(p, nv);
    out.push(nv);
  }
  for (const v of out) {
    // nur solange beide da sind
    const lt = v.msgs.at(-1)!.t;
    let e = v.b + v.ramp;
    while (e > lt && !(on(v.p, e) && on(v.q, e))) e -= 0.5;
    v.b = Math.max(lt, Math.min(v.b, e - v.ramp));
    v.msgs.forEach((m, i) => (m.e = Math.min(v.msgs[i + 1]?.t ?? v.b, v.b)));
  }
  return out;
}
/** Raid als Animation: Punkte (Zuschauer) fliegen vom Raidenden zum Ziel; ist der Raidende im Bild, läuft er mit */
/** seen = letzte Minute, in der der Raidende vor dem Raid noch voll im Kreis zu sehen war (vor dem Ausblenden) (höchstens RAID_SEEN davor), sonst null */
type RaidFx = { t: number; p: number; id: string | null; name: string; q: number; viewers: number; seen: number | null };
/** Wer so kurz vor seinem Raid den Server verlässt, bleibt von da an bis zum Ende des Raids stehen und blendet aus */
const RAID_SEEN = 15;
function lastSeen(P: Plan, p: number, t: number): number | null {
  if (p < 0) return null;
  const kt = Math.min(P.K - 1, Math.round(t / P.dtm));
  for (let k = kt; k >= Math.max(0, kt - Math.round(RAID_SEEN / P.dtm)); k--) if (P.vis[p * P.K + k] > 0.9) return k * P.dtm;
  return null;
}
/** Wie lange (Spielminuten) ein Raid bzw. eine Ingame-Nachricht zu sehen ist: etwa drei bzw. zwei Sekunden bei jedem Tempo */
const raidDur = (speed: number) => Math.min(60, Math.max(4, speed * 3));
const sayDur = (speed: number) => Math.min(40, Math.max(3, speed * 2));
const INGAME = "#2fa84f";
/** Zeichenfarben je Design (die Bühne hat keinen bunten Hintergrund, nur die Seitenfarbe) */
const LIGHT = { area: "rgba(43,22,64,.035)", rim: "rgba(43,22,64,.22)", halo: "43,22,64", path: "43,22,64", shadow: "rgba(43,22,64,.22)", ink: "#2b1640", inkFg: "#fff" };
const DARK = { area: "rgba(255,255,255,.04)", rim: "rgba(242,233,216,.3)", halo: "242,233,216", path: "242,233,216", shadow: "rgba(0,0,0,.5)", ink: "#f2e9d8", inkFg: "#1b1714" };

/** Marke auf der Zeitleiste */
type Mark = { m: number; icon: "users" | "raid" | "chats" | "login"; label: string };
/** Nur das Wichtigste des Tages: größte Runde, meiste online, Raids (die größten), längste Gespräche im Twitch-Chat */
function highlights(D: TreffpunktData, P: Plan): Mark[] {
  const out: Mark[] = [];
  const name = (id: string) => D.players.find((p) => p.id === id)?.name ?? id;
  let big = { k: -1, n: 0 };
  let top = { k: -1, n: 0 };
  const lastK = Math.min(P.K - 1, Math.floor(1440 / P.dtm));
  for (let k = 0; k <= lastK; k++) {
    if (P.online[k] > top.n) top = { k, n: P.online[k] };
    const size = new Map<number, number>();
    for (let p = 0; p < P.n; p++) {
      const g = P.grp[p * P.K + k];
      if (g >= 0) size.set(g, (size.get(g) ?? 0) + 1);
    }
    for (const n of size.values()) if (n > big.n) big = { k, n };
  }
  if (big.n >= 3) out.push({ m: big.k * P.dtm, icon: "users", label: `Größte Runde: ${big.n} Spieler zusammen im Voicechat` });
  if (top.n > 0) out.push({ m: top.k * P.dtm, icon: "login", label: `Meiste online: ${top.n} Spieler` });
  // Ein Raid auf mehrere Spieler (gemeinsamer Stream) ist eine Marke
  const raids = new Map<string, { m: number; from: string; to: string[]; v: number }>();
  for (const [m, , from, to, v] of D.raids) {
    const key = `${from}|${Math.round(m)}`;
    const r = raids.get(key);
    if (r) r.to.push(name(to));
    else raids.set(key, { m, from, to: [name(to)], v });
  }
  for (const r of [...raids.values()].sort((a, b) => b.v - a.v).slice(0, 5))
    out.push({ m: r.m, icon: "raid", label: `Raid: ${r.from} → ${r.to.join(" und ")}${r.v ? ` mit ${r.v.toLocaleString("de-DE")} Zuschauern` : ""}` });
  // Gespräche: Nachrichten zwischen demselben Paar (beide Richtungen) mit höchstens 10 Min Pause
  const talks: { a: string; b: string; m: number; e: number; n: number }[] = [];
  const open = new Map<string, (typeof talks)[number]>();
  for (const [m, from, to] of D.chat) {
    const key = [from, to].sort().join("|");
    const o = open.get(key);
    if (o && m - o.e <= 10) {
      o.e = m;
      o.n++;
    } else {
      const nt = { a: from, b: to, m, e: m, n: 1 };
      open.set(key, nt);
      talks.push(nt);
    }
  }
  for (const x of talks.filter((x) => x.n >= 3).sort((a, b) => b.n - a.n).slice(0, 2))
    out.push({ m: x.m, icon: "chats", label: `Gespräch im Twitch-Chat: ${name(x.a)} und ${name(x.b)} (${x.n} Nachrichten)` });
  return out.sort((a, b) => a.m - b.m);
}

/** „HH:MM“ (Berlin) in Minuten ab Mitternacht, sonst null */
function zeitToMinute(z: string | undefined): number | null {
  const m = z?.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return (Number(m[1]) * 60 + Number(m[2])) % 1440;
}

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/** Wie weit der Besucher bei seinem Ziel ist (0 = auf eigenem Weg, 1 = dort) */
const visitAt = (v: Visit, t: number) => (t < v.a + v.ramp ? smooth((t - v.a) / v.ramp) : t <= v.b ? 1 : smooth((v.b + v.ramp - t) / v.ramp));

/** Text in höchstens `max` Zeilen umbrechen, Rest mit … */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const w of text.split(" ")) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width <= width || !line) line = t;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length > max) {
    lines.length = max;
    lines[max - 1] += "…";
  }
  return lines.map((l) => {
    while (l.length > 2 && ctx.measureText(l).width > width) l = l.slice(0, -2) + "…";
    return l;
  });
}

/** Abschnitt der Tagesleiste des fokussierten Spielers (Anteile 0…1, Farbe der Blase, weiß = frei) */
type Strip = { l: number; w: number; col: string; label: string }[];

export function Treffpunkt({ data: fresh, endpoint, spieler, zeit }: { data: TreffpunktData; endpoint: string; spieler?: string; zeit?: string }) {
  const start = zeitToMinute(zeit) ?? 1080;
  // Die Seite holt jede Minute frische Serverdaten; für denselben Tag behalten wir die ersten, sonst finge die
  // Animation jedes Mal von vorn an
  const [data] = useState(fresh);
  // Der gerade gezeigte Tag (nach dem Übergang der nächste)
  const [day, setDay] = useState(fresh);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  // Mit ?zeit= erst pausiert, damit der geteilte Moment beim Öffnen auch zu sehen ist
  const [playing, setPlaying] = useState(zeitToMinute(zeit) === null);
  const [speed, setSpeed] = useState<Speed>("8");
  const [minute, setMinute] = useState(start);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [ready, setReady] = useState(false);
  const [stats, setStats] = useState({ online: 0, voice: 0, groups: 0, live: 0, away: 0 });
  const [hover, setHover] = useState<{ x: number; y: number; name: string; with: string[]; note: string } | null>(null);
  // Fokus auf einen Spieler: ?spieler=<id> wählt, ?spieler= (leer) heißt alle, ohne Angabe gilt der zuletzt gewählte
  const [focus, setFocus] = useState<string | null>(spieler || null);
  const [focusInfo, setFocusInfo] = useState("");
  const [strip, setStrip] = useState<Strip>([]);
  const curRef = useRef<Day | null>(null);
  // Kopf unter einem Klick (Spieler-ID oder null), von der Animationsschleife bereitgestellt
  const clickRef = useRef<(x: number, y: number) => string | null>(() => null);
  // Werte für die Animationsschleife, ohne sie bei jeder Änderung neu zu starten
  const live = useRef({ playing, speed: Number(speed), minute: start, scrub: false, focus: spieler || null });
  useEffect(() => {
    live.current.playing = playing;
    live.current.speed = Number(speed);
    live.current.focus = focus;
  }, [playing, speed, focus]);
  useEffect(() => {
    if (spieler !== undefined) return;
    const id = readSelectedPlayer();
    // gemerkten Spieler erst im Browser übernehmen (localStorage gibt es beim Server-Rendern nicht)
    if (id) setTimeout(() => setFocus(id), 0);
  }, [spieler]);
  const choose = (id: string | null) => {
    setFocus(id);
    writeSelectedPlayer(id);
    const url = new URL(window.location.href);
    url.searchParams.set("spieler", id ?? "");
    window.history.replaceState(null, "", url);
  };
  // Höhepunkte des gezeigten Tages
  useEffect(() => {
    const c = curRef.current;
    setTimeout(() => setMarks(c ? highlights(c.data, c.plan) : []), 0);
  }, [day, ready]);
  /** Zu einer Minute springen (etwas davor, damit man es kommen sieht) und abspielen */
  const jump = (m: number) => {
    const v = Math.max(0, Math.min(1439, m - live.current.speed * 1.5));
    live.current.minute = v;
    setMinute(Math.floor(v));
    setPlaying(true);
  };
  /** Link auf diesen Moment: Tag, Uhrzeit, Fokus */
  // Angehalten steht der Moment in der Adresszeile (Tag, Uhrzeit, Fokus), so lässt er sich einfach teilen
  useEffect(() => {
    if (playing) return;
    const url = new URL(window.location.href);
    url.searchParams.set("tag", day.day);
    url.searchParams.set("zeit", clock.format(day.start + minute * 60_000));
    if (focus) url.searchParams.set("spieler", focus);
    else url.searchParams.delete("spieler");
    window.history.replaceState(window.history.state, "", url);
  }, [playing, minute, focus, day]);
  // Tagesleiste des fokussierten Spielers aus dem Plan
  useEffect(() => {
    const c = curRef.current;
    const fp = focus && c ? c.data.players.findIndex((p) => p.id === focus) : -1;
    const out: Strip = [];
    if (c && fp >= 0) {
      const P = c.plan;
      let from = 0;
      let key = "";
      const close = (k: number) => {
        if (key && key !== "o") {
          const g = key === "f" ? -1 : Number(key);
          out.push({
            l: from / (P.K - 1),
            w: (k - from) / (P.K - 1),
            col: g < 0 ? "#fff" : PALETTE[(c.data.colors[g] ?? g) % PALETTE.length],
            label: g < 0 ? "online, in keiner Gruppe" : "in einer Voicechat-Gruppe",
          });
        }
      };
      for (let k = 0; k < P.K; k++) {
        const i = fp * P.K + k;
        const now = P.vis[i] <= 0 ? "o" : P.grp[i] >= 0 ? String(P.grp[i]) : "f";
        if (now !== key) {
          close(k);
          from = k;
          key = now;
        }
      }
      close(P.K - 1);
    }
    setTimeout(() => setStrip(out), 0);
  }, [focus, day, ready]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const heads = new Map<string, HTMLImageElement>();
    const head0 = (p: TreffpunktData["players"][number]) => {
      let im = heads.get(p.id);
      if (!im) {
        im = new Image();
        im.src = headUrl(p.uuid ?? undefined, 32, p.id);
        heads.set(p.id, im);
      }
      return im;
    };
    let lastHead = 10;
    clickRef.current = (x, y) => {
      const c = cur;
      if (!c) return null;
      let best = -1;
      let bd = lastHead * 0.9;
      c.shown.forEach((s, p) => {
        const d = Math.hypot(s.x - x, s.y - y);
        if (s.on && d < bd) {
          bd = d;
          best = p;
        }
      });
      return best >= 0 ? c.data.players[best].id : null;
    };
    const blank = (): Shown => ({ x: 0, y: 0, on: false, grp: -1, lastGrp: -1, hop: -9, ev: 0 });
    let cur: Day | null = null;
    // nächster Tag: undefined = wird noch geholt und geplant, null = keiner da
    let next: Day | null | undefined = undefined;
    let stopped = false;
    // Den Folgetag gleich im Voraus holen und ab dem Endzustand des aktuellen Tages planen
    const prepare = (from: Day) => {
      next = undefined;
      if (!from.data.next) {
        next = null;
        return;
      }
      postJson<{ data: TreffpunktData }>(endpoint, { day: from.data.next })
        .then(({ data: d }) => {
          if (stopped) return;
          setTimeout(() => {
            if (stopped) return;
            const plan = makePlan({ ids: d.players.map((p) => p.id), online: d.online, voice: d.voice, carry: from.plan.carry });
            next = { data: d, plan, imgs: d.players.map(head0), shown: d.players.map(blank) };
          }, 0);
        })
        .catch(() => {
          next = null;
        });
    };
    // Übergang: dieselben Köpfe behalten ihre angezeigte Position, nur die Gruppennummern beginnen neu
    const advance = (to: Day, from: Day) => {
      const old = new Map(from.data.players.map((p, i) => [p.id, from.shown[i]]));
      to.data.players.forEach((p, i) => {
        const o = old.get(p.id);
        if (o) to.shown[i] = { ...o, grp: -2, lastGrp: -2 };
      });
      cur = to;
      curRef.current = to;
      before = [...bubbles.values()];
      bubbles = new Map();
      // Tag und Uhrzeit zusammen setzen, sonst zeigt die Uhr kurz den neuen Tag mit der alten Zeit
      setMinute(Math.floor(live.current.minute));
      setDay(to.data);
      prepare(to);
    };
    let bubbles = new Map<number, Bubble>();
    // Blasen des Vortags: bleibt eine über Mitternacht stehen, übernimmt die neue Nummer sie ohne Neuerscheinen
    let before: Bubble[] = [];
    const sparks: Spark[] = [];
    // Raids, deren Funken schon gesprüht haben
    const raidFired = new Set<string>();
    // Start und Ziel laufender Raids: verschwindet ein Kopf, bleibt der Strahl dort, wo er zuletzt war
    const raidAt = new Map<string, { sx: number; sy: number; dx: number; dy: number }>();
    let W = 0;
    let Hh = 0;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = cv.clientWidth;
      Hh = cv.clientHeight;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(Hh * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    let last = performance.now();
    let statsAt = 0;
    let raf = 0;
    const burst = (x: number, y: number, color: string, k: number) => {
      if (reduce) return;
      for (let j = 0; j < k; j++) {
        const a = Math.random() * 2 * Math.PI;
        const v = 30 + Math.random() * 60;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, life: 1, color });
      }
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const L = live.current;
      const sec = now / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, Hh);
      // Platz für den äußeren Ring (live, aber nicht auf dem Server)
      const R = Math.min(W, Hh) / 2 / (1 + H * 3.4);
      const T = document.documentElement.dataset.theme === "dark" ? DARK : LIGHT;
      const head = R * H;
      lastHead = head;
      const cx = W / 2;
      const cy = Hh / 2;
      // Die Kreisfläche
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R * (1 + H * 0.7), 0, 2 * Math.PI);
      ctx.fillStyle = T.area;
      ctx.fill();
      ctx.setLineDash([2, 10]);
      ctx.lineCap = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = T.rim;
      ctx.stroke();
      ctx.restore();
      if (!cur) {
        raf = requestAnimationFrame(frame);
        return;
      }
      if (L.playing && !L.scrub) {
        L.minute += dt * L.speed;
        if (L.minute >= 1440) {
          if (next) {
            L.minute -= 1440;
            advance(next, cur);
          } else {
            // Folgetag noch nicht fertig: am Tagesende warten; gibt es keinen, anhalten
            L.minute = 1440 - 1e-3;
            if (next === null) setPlaying(false);
          }
        }
      }
      const { plan: P, data: D, imgs, shown } = cur;
      const n = D.players.length;
      const fp = L.focus ? D.players.findIndex((pl) => pl.id === L.focus) : -1;
      const t = L.minute;
      const kf = Math.min(P.K - 1, t / P.dtm);
      const k0 = Math.floor(kf);
      const k1 = Math.min(P.K - 1, k0 + 1);
      const f = kf - k0;
      const at = (arr: Float32Array, p: number) => arr[p * P.K + k0] * (1 - f) + arr[p * P.K + k1] * f;
      const fg = fp >= 0 ? P.grp[fp * P.K + k0] : -1;
      const X = (u: number) => cx + u * R;
      const Y = (v: number) => cy + v * R;

      // Laufende Raids. Wer zu Beginn des Raids im Bild war, bleibt bis zu dessen Ende sichtbar und blendet langsam aus
      // (statt zu verschwinden, während seine Zuschauer noch fliegen); hold = Sichtbarkeit je Kopf
      const idx = (cur.idx ??= new Map(D.players.map((pl, i) => [pl.id, i])));
      cur.raidFx ??= D.raids.flatMap(([m, from, name, to, viewers]) => {
        const q = idx.get(to);
        const p = from ? (idx.get(from) ?? -1) : -1;
        return q === undefined ? [] : [{ t: m, p, id: from, name, q, viewers, seen: lastSeen(P, p, m) }];
      });
      const rd = raidDur(L.speed);
      const raiding = cur.raidFx.filter((r) => t >= r.t - rd * 0.3 && t <= r.t + rd);
      // vom Verschwinden (bzw. Raid-Beginn) bis zum Ende des Raids gleichmäßig ausblenden
      const hold = new Map<number, number>();
      for (const r of cur.raidFx) {
        if (r.p < 0 || r.seen === null) continue;
        const a = Math.min(r.seen, r.t - rd * 0.3);
        const b = r.t + rd;
        if (t < a || t > b) continue;
        hold.set(r.p, Math.max(hold.get(r.p) ?? 0, 1 - (t - a) / (b - a)));
      }

      // Äußerer Ring: live, aber nicht auf dem Server. Jeder steht dort, wo er den Server verlassen hat (oder später
      // betritt); vor einem Raid wandert er auf dem Ring zu dem, den er raidet. Köpfe weichen einander aus.
      const ringR = R * (1 + H * 2.45);
      const ringPos = new Map<string, { x: number; y: number; a: number; size: number }>();
      let away = 0;
      let ringBest: { id: string; d: number; x: number; y: number; yt: boolean } | null = null;
      if (D.ring.length) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, 2 * Math.PI);
        ctx.setLineDash([1, 7]);
        ctx.lineCap = "round";
        ctx.lineWidth = 2;
        ctx.strokeStyle = "rgba(145,70,255,.35)";
        ctx.stroke();
        ctx.restore();
        const rimgs = (cur.ringImgs ??= D.ring.map(head0));
        const idx0 = (cur.idx ??= new Map(D.players.map((pl, i) => [pl.id, i])));
        const angAt = (p: number, k: number) => Math.atan2(P.y[p * P.K + k], P.x[p * P.K + k]);
        const RS = (cur.ring ??= {
          a: new Float64Array(D.ring.length),
          ang: new Float64Array(D.ring.length),
          // Heimat: letzter Ort im Kreis bis 30 Minuten vor dem Abschnitt, sonst erster danach
          home: D.ring.map((r) => {
            const p = idx0.get(r.id);
            return r.spans.map(([a, b]) => {
              if (p === undefined) return null;
              const span = Math.round(30 / P.dtm);
              const ka = Math.min(P.K - 1, Math.round(a / P.dtm));
              for (let k = ka; k >= Math.max(0, ka - span); k--) if (P.vis[p * P.K + k] > 0.2) return angAt(p, k);
              const kb = Math.min(P.K - 1, Math.round(b / P.dtm));
              for (let k = kb; k <= Math.min(P.K - 1, kb + span); k++) if (P.vis[p * P.K + k] > 0.2) return angAt(p, k);
              return null;
            });
          }),
          raids: D.ring.map((r) => D.raids.flatMap(([m, from, , to]) => (from === r.id && idx0.has(to) ? [{ t: m, q: idx0.get(to)! }] : []))),
          lastT: t,
        });
        const rs = head * 0.78;
        const N = Math.max(D.ring.length, 12);
        const rdr = raidDur(L.speed);
        // nach Sprung (Regler, Marke, Link) sofort am Ziel statt quer über den Ring zu laufen
        const snap = L.scrub || Math.abs(t - RS.lastT) > 5;
        RS.lastT = t;
        const act: number[] = [];
        const spOf: (TreffpunktData["ring"][number]["spans"][number] | undefined)[] = [];
        D.ring.forEach((r, i) => {
          const si = r.spans.findIndex(([a, b]) => a <= t && t < b);
          const sp = si >= 0 ? r.spans[si] : undefined;
          spOf[i] = sp;
          if (sp) away++;
          const was = RS.a[i];
          // eigener Raid läuft: sichtbar bleiben und mit dem Raid ausblenden; steht er dabei noch im Kreis, nur dort
          const pi = idx0.get(r.id);
          const inner = pi !== undefined && hold.has(pi) && shown[pi].on;
          let hA = 0;
          for (const x of RS.raids[i]) if (t >= x.t - rdr * 0.3 && t <= x.t + rdr) hA = Math.max(hA, t < x.t ? 1 : 1 - (t - x.t) / rdr);
          const goalA = inner ? 0 : sp ? 1 : hA > 0 && was > 0.05 ? Math.min(was, hA) : 0;
          RS.a[i] += (goalA - RS.a[i]) * Math.min(1, dt * (L.scrub ? 30 : 5));
          if (RS.a[i] < 0.02) return;
          // Ziel: wen er demnächst raidet (dessen Ort im Kreis), sonst seine Heimat, sonst ein fester Platz
          const raid = RS.raids[i].find((x) => x.t >= t - rdr && x.t <= t + RAID_LOOK);
          let goal = si >= 0 ? RS.home[i][si] : null;
          if (raid) {
            const kq = at(P.vis, raid.q) > 0.2 ? k0 : Math.min(P.K - 1, Math.round(raid.t / P.dtm));
            goal = angAt(raid.q, kq);
          }
          goal ??= -Math.PI / 2 + (2 * Math.PI * i) / N;
          if (snap || was < 0.02) RS.ang[i] = goal;
          else {
            const d = wrapAng(goal - RS.ang[i]);
            const step = RING_V * L.speed * dt * (L.playing ? 1 : 0);
            RS.ang[i] += Math.abs(d) <= step ? d : Math.sign(d) * step;
          }
          act.push(i);
        });
        // Ausweichen: Nachbarn auf dem Ring mindestens einen Kopf weit auseinander schieben
        const sep = ((rs + 8) / ringR) * Math.min(1, (2 * Math.PI) / Math.max(1, act.length) / ((rs + 8) / ringR));
        for (let it = 0; it < 4 && act.length > 1; it++) {
          act.sort((x, y) => wrapAng(RS.ang[x]) - wrapAng(RS.ang[y]));
          for (let j = 0; j < act.length; j++) {
            const u = act[j];
            const v = act[(j + 1) % act.length];
            const gap = wrapAng(RS.ang[v] - RS.ang[u]);
            if (gap >= 0 && gap < sep) {
              const push = (sep - gap) / 2;
              RS.ang[u] -= push;
              RS.ang[v] += push;
            }
          }
        }
        for (const i of act) {
          const r = D.ring[i];
          const sp = spOf[i];
          const x = cx + Math.cos(RS.ang[i]) * ringR;
          const y = cy + Math.sin(RS.ang[i]) * ringR;
          const size = rs * (0.6 + 0.4 * RS.a[i]);
          ringPos.set(r.id, { x, y, a: RS.a[i], size });
          const yt = sp?.[2] === 1;
          ctx.globalAlpha = RS.a[i] * (fp >= 0 && r.id !== L.focus ? 0.35 : 0.9);
          ctx.fillStyle = yt ? YOUTUBE : TWITCH;
          ctx.fillRect(x - size / 2 - 2.5, y - size / 2 - 2.5, size + 5, size + 5);
          const im = rimgs[i];
          if (im.complete && im.naturalWidth) ctx.drawImage(im, x - size / 2, y - size / 2, size, size);
          else {
            ctx.fillStyle = "#c3a6ff";
            ctx.fillRect(x - size / 2, y - size / 2, size, size);
          }
          ctx.globalAlpha = 1;
          const ptr = pointer.current;
          if (ptr && sp) {
            const d = Math.hypot(ptr.x - x, ptr.y - y);
            if (d < size * 0.8 && (!ringBest || d < ringBest.d)) ringBest = { id: r.id, d, x, y, yt };
          }
        }
      }

      // Blasen: Plan gibt Ort und Größe, Ein- und Ausblenden in Echtzeit
      const now0 = new Map(P.bub[k0].map((b) => [b.g, b]));
      const now1 = new Map(P.bub[k1].map((b) => [b.g, b]));
      for (const b of bubbles.values()) b.live = false;
      for (const [g, b0] of now0) {
        const b1 = now1.get(g) ?? b0;
        const x = X(b0.x * (1 - f) + b1.x * f);
        const y = Y(b0.y * (1 - f) + b1.y * f);
        const r = (b0.r * (1 - f) + b1.r * f) * R;
        const b = bubbles.get(g);
        const kept = b ? -1 : before.findIndex((o) => Math.hypot(o.x - x, o.y - y) < 3);
        if (kept >= 0) {
          bubbles.set(g, { ...before[kept], x, y, r, live: true });
          before.splice(kept, 1);
        } else if (!b) {
          // Farbe bleibt an der Blase, auch wenn sie über den Tageswechsel eine neue Nummer bekommt
          const col = PALETTE[(D.colors[g] ?? g) % PALETTE.length];
          bubbles.set(g, { x, y, r, s: 0, live: true, col });
          burst(x, y, col, 7);
        } else Object.assign(b, { x, y, r, live: true });
      }
      // nicht übernommene Blasen des Vortags blenden aus
      for (const [j, o] of [...before.entries()].reverse()) {
        o.s -= o.s * Math.min(1, dt * 3);
        if (o.s < 0.02) before.splice(j, 1);
      }
      for (const [g, b] of bubbles) {
        b.s += ((b.live ? 1 : 0) - b.s) * Math.min(1, dt * 3);
        if (!b.live && b.s < 0.02) bubbles.delete(g);
      }
      for (const [g, b] of [...before.map((o) => [-1, o] as const), ...bubbles]) {
        const r = b.r * (0.5 + 0.5 * b.s) + head * 0.1;
        // im Fokus treten fremde Blasen zurück
        ctx.globalAlpha = Math.min(1, b.s * 1.2) * (fp >= 0 && g !== fg ? 0.35 : 1);
        const col = b.col;
        ctx.beginPath();
        for (let k = 0; k <= 48; k++) {
          const a = (k / 48) * 2 * Math.PI;
          const rr = r * (1 + (reduce ? 0 : 0.05 * Math.sin(a * 3 + sec * 1.4 + g) + 0.035 * Math.sin(a * 5 - sec)));
          const x = b.x + Math.cos(a) * rr;
          const y = b.y + Math.sin(a) * rr;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = col + "99";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = col;
        ctx.stroke();
        if (!reduce) {
          const ph = (sec * 0.5 + g * 0.37) % 1;
          ctx.beginPath();
          ctx.arc(b.x, b.y, r + 4 + ph * head * 0.7, 0, 2 * Math.PI);
          ctx.strokeStyle = `rgba(${T.halo},${0.5 * (1 - ph)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Fokus: geplanter Weg der nächsten halben Stunde (gestrichelt) und der letzten Viertelstunde
      if (fp >= 0 && !reduce) {
        const line = (a: number, b: number, dash: number[], alpha: number) => {
          ctx.beginPath();
          let pen = false;
          for (let k = a; k <= b; k++) {
            const i = fp * P.K + k;
            if (P.vis[i] <= 0) {
              pen = false;
              continue;
            }
            const x = X(P.x[i]);
            const y = Y(P.y[i]);
            if (pen) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
            pen = true;
          }
          ctx.setLineDash(dash);
          ctx.lineWidth = 2.5;
          ctx.lineCap = "round";
          ctx.strokeStyle = `rgba(${T.path},${alpha})`;
          ctx.stroke();
        };
        const span = Math.round(1 / P.dtm);
        line(Math.max(0, k0 - 15 * span), k1, [], 0.18);
        line(k0, Math.min(P.K - 1, k0 + 30 * span), [3, 7], 0.55);
        ctx.setLineDash([]);
      }

      // Live: Rahmen in Twitch- bzw. YouTube-Farbe statt weiß; AFK: „z“ oben links
      const frameOf = (id: string) => {
        const l = liveAt(D, id, t);
        return l ? { col: l.youtube ? YOUTUBE : TWITCH, w: 3 } : { col: "#fff", w: 2 };
      };
      const badge = (sx: number, sy: number, size: number, id: string) => {
        if (afkAt(D, id, t)) {
          ctx.font = `700 ${Math.max(9, Math.round(size * 0.4))}px system-ui, sans-serif`;
          ctx.textBaseline = "bottom";
          ctx.fillStyle = T.ink;
          ctx.fillText("z", sx - 2, sy + 2);
        }
      };

      // Köpfe
      ctx.imageSmoothingEnabled = false;
      let focusAt: { x: number; y: number; size: number } | null = null;
      let best: { p: number; d: number } | null = null;
      const ptr = pointer.current;
      const glide = Math.min(1, dt * 8);
      if (cur.visits?.speed !== L.speed) cur.visits = { speed: L.speed, list: planVisits(D, P, L.speed) };
      const going = new Map<number, Visit>();
      for (const v of cur.visits.list) if (v.a <= t && t <= v.b + v.ramp) going.set(v.p, v);
      // Raids: wer im Bild ist, läuft mit seinen Zuschauern zum Ziel (ein Besuch ohne Worte)
      for (const r of raiding)
        if (r.p >= 0 && !going.has(r.p) && at(P.vis, r.p) > 0.3) going.set(r.p, { p: r.p, q: r.q, a: r.t - rd * 0.3, b: r.t + rd * 0.6, ramp: rd * 0.3, msgs: [] });
      for (let p = 0; p < n; p++) {
        const sh = shown[p];
        const pv = at(P.vis, p);
        const hv = hold.get(p);
        // beim Raid: nicht unter das fallen, was schon zu sehen war, aber mit dem Raid ausblenden
        const vis = hv !== undefined && sh.on ? Math.max(pv, Math.min(sh.ev, hv)) : pv;
        sh.ev = vis;
        if (vis <= 0.001) {
          sh.on = false;
          continue;
        }
        if (pv <= 0.001) {
          // schon ausgeloggt, Raid läuft noch: bleibt, wo er zuletzt stand, und wird blasser
          const size = head * (0.6 + 0.4 * vis);
          ctx.globalAlpha = Math.min(1, vis * 1.3) * (fp >= 0 && p !== fp ? 0.3 : 1);
          const fr = frameOf(D.players[p].id);
          ctx.fillStyle = fr.col;
          ctx.fillRect(sh.x - size / 2 - fr.w, sh.y - size / 2 - fr.w, size + 2 * fr.w, size + 2 * fr.w);
          const im = imgs[p];
          if (im.complete && im.naturalWidth) ctx.drawImage(im, sh.x - size / 2, sh.y - size / 2, size, size);
          ctx.globalAlpha = 1;
          continue;
        }
        let ux = at(P.x, p);
        let uy = at(P.y, p);
        const v = going.get(p);
        if (v) {
          // zum Empfänger hin, neben ihn auf die eigene Seite
          const qx = at(P.x, v.q);
          const qy = at(P.y, v.q);
          const d = Math.hypot(ux - qx, uy - qy) || 1;
          const w = visitAt(v, t) * Math.min(1, at(P.vis, v.q) * 2);
          ux += (qx + ((ux - qx) / d) * H * 1.3 - ux) * w;
          uy += (qy + ((uy - qy) / d) * H * 1.3 - uy) * w;
        }
        const x = X(ux);
        const y = Y(uy);
        const grp = P.grp[p * P.K + k0];
        if (!sh.on || Math.hypot(sh.x - x, sh.y - y) > R * 0.3) {
          // neu oder weit gesprungen (Regler): direkt hin, ohne Aufhebens
          sh.x = x;
          sh.y = y;
        } else {
          sh.x += (x - sh.x) * glide;
          sh.y += (y - sh.y) * glide;
        }
        // Hüpfer beim Ankommen in einer neuen Gruppe (nicht bei kurzem Flackern, nicht beim Tageswechsel)
        if (sh.lastGrp === -2) sh.lastGrp = grp;
        else if (grp >= 0 && grp !== sh.lastGrp) sh.hop = sec;
        if (grp >= 0) sh.lastGrp = grp;
        sh.grp = grp;
        sh.on = true;
        const size0 = at(P.size, p);
        const hopT = sec - sh.hop;
        const hop = !reduce && hopT < 0.7 ? Math.sin((hopT / 0.7) * Math.PI) * head * 0.3 : 0;
        // leichtes Wippen nur in der Blase; wer frei herumläuft, soll nicht auffallen
        const bob = reduce || grp < 0 ? 0 : Math.sin(sec * 2 + p) * 1.2;
        // sanft ein- und ausblenden
        const size = head * size0 * (0.6 + 0.4 * vis) * (p === fp ? 1.35 : 1);
        const sx = sh.x - size / 2;
        const sy = sh.y - size / 2 - hop + bob;
        if (p === fp) {
          // der fokussierte Kopf kommt zuletzt, obenauf
          focusAt = { x: sx, y: sy, size };
          if (ptr) {
            const d = Math.hypot(ptr.x - sh.x, ptr.y - sh.y);
            if (d < head * 0.8 && (!best || d < best.d)) best = { p, d };
          }
          continue;
        }
        // im Fokus treten alle zurück, die nicht in seiner Blase sitzen; wer AFK ist, wirkt blass
        const id = D.players[p].id;
        const away = afkAt(D, id, t) ? 0.5 : 1;
        ctx.globalAlpha = Math.min(1, vis * 1.3) * (fp >= 0 && !(fg >= 0 && grp === fg) ? 0.3 : 1) * away;
        ctx.fillStyle = T.shadow;
        ctx.fillRect(sx + 3, sy + 4, size, size);
        const fr = frameOf(id);
        ctx.fillStyle = fr.col;
        ctx.fillRect(sx - fr.w, sy - fr.w, size + 2 * fr.w, size + 2 * fr.w);
        const im = imgs[p];
        if (im.complete && im.naturalWidth) ctx.drawImage(im, sx, sy, size, size);
        else {
          ctx.fillStyle = PALETTE[p % PALETTE.length];
          ctx.fillRect(sx, sy, size, size);
        }
        badge(sx, sy, size, id);
        ctx.globalAlpha = 1;
        if (ptr) {
          const d = Math.hypot(ptr.x - sh.x, ptr.y - sh.y);
          if (d < head * 0.8 && (!best || d < best.d)) best = { p, d };
        }
      }

      if (focusAt && fp >= 0) {
        const { x: sx, y: sy, size } = focusAt;
        ctx.globalAlpha = Math.min(1, at(P.vis, fp) * 1.3);
        ctx.fillStyle = T.shadow;
        ctx.fillRect(sx + 4, sy + 5, size, size);
        const fr = frameOf(D.players[fp].id);
        ctx.fillStyle = fr.col;
        ctx.fillRect(sx - 3, sy - 3, size + 6, size + 6);
        ctx.lineWidth = 3;
        ctx.strokeStyle = T.ink;
        ctx.strokeRect(sx - 4.5, sy - 4.5, size + 9, size + 9);
        const im = imgs[fp];
        if (im.complete && im.naturalWidth) ctx.drawImage(im, sx, sy, size, size);
        badge(sx, sy, size, D.players[fp].id);
        // Name darunter
        const name = D.players[fp].name;
        ctx.font = "600 13px system-ui, sans-serif";
        const tw = ctx.measureText(name).width;
        const ty = sy + size + 10;
        ctx.fillStyle = T.ink;
        ctx.fillRect(sx + size / 2 - tw / 2 - 6, ty, tw + 12, 20);
        ctx.fillStyle = T.inkFg;
        ctx.textBaseline = "middle";
        ctx.fillText(name, sx + size / 2 - tw / 2, ty + 10.5);
        ctx.globalAlpha = 1;
      }

      // Raids: Zuschauer-Punkte fliegen zum Ziel, darüber ein Schild; beim Ankommen Funken
      // vorbei oder weggesprungen: gemerkte Orte vergessen
      for (const k of raidAt.keys()) if (!raiding.some((r) => `${r.t}|${r.q}` === k)) raidAt.delete(k);
      for (const r of raiding) {
        const key = `${r.t}|${r.q}`;
        const memo = raidAt.get(key);
        // Ziel im Kreis, sonst auf dem Außenring (streamt gerade, ist aber nicht auf dem Server), sonst wo es zuletzt war
        const dstNow = shown[r.q].on ? shown[r.q] : ringPos.get(D.players[r.q].id);
        const dst = dstNow ?? (memo ? { x: memo.dx, y: memo.dy } : null);
        if (!dst) continue;
        // vom Kopf im Kreis, sonst vom Platz auf dem Außenring, sonst wo er zuletzt stand, sonst von jenseits des Rings
        const rp = r.id ? ringPos.get(r.id) : undefined;
        const from = r.p >= 0 && shown[r.p].on ? shown[r.p] : (rp ?? null);
        let ang = 0;
        for (const ch of r.name) ang = (ang * 31 + ch.charCodeAt(0)) % 6283;
        const sx0 = from ? from.x : memo ? memo.sx : cx + Math.cos(ang / 1000) * R * (1 + H * 3.4);
        const sy0 = from ? from.y : memo ? memo.sy : cy + Math.sin(ang / 1000) * R * (1 + H * 3.4);
        raidAt.set(key, { sx: sx0, sy: sy0, dx: dst.x, dy: dst.y });
        const u0 = (t - r.t) / rd;
        const dx = dst.x - sx0;
        const dy = dst.y - sy0;
        const len = Math.hypot(dx, dy) || 1;
        // Punkte je Zuschauerzahl: 10 → 3, 100 → 7, 1.000 → 22, 10.000 → 70 (Wurzel, damit kleine Raids sichtbar bleiben)
        const N = Math.min(90, Math.max(3, Math.round(Math.sqrt(r.viewers) * 0.7)));
        const dim = fp >= 0 && fp !== r.p && fp !== r.q ? 0.3 : 1;
        ctx.fillStyle = TWITCH;
        if (!reduce)
          for (let j = 0; j < N; j++) {
            const u = (u0 - (j / N) * 0.45) / 0.5;
            if (u <= 0 || u >= 1) continue;
            const e = smooth(u);
            const wob = Math.sin(u * Math.PI) * R * 0.07 * (((j * 7) % 11) / 5 - 1);
            ctx.globalAlpha = dim * (u > 0.85 ? (1 - u) / 0.15 : 1);
            ctx.fillRect(sx0 + dx * e - (dy / len) * wob - 2.5, sy0 + dy * e + (dx / len) * wob - 2.5, 5, 5);
          }
        if (u0 >= 0.5 && u0 < 0.7 && !raidFired.has(key)) {
          raidFired.add(key);
          burst(dst.x, dst.y, TWITCH, 14);
        }
        if (u0 >= 0 && u0 <= 1) {
          const label = `Raid von ${r.name}${r.viewers ? ` · ${r.viewers.toLocaleString("de-DE")}` : ""}`;
          ctx.font = "700 11px system-ui, sans-serif";
          const lw = ctx.measureText(label).width + 14;
          const lx = Math.min(W - lw - 4, Math.max(4, dst.x - lw / 2));
          const ly = Math.min(Hh - 24, dst.y + head * 0.75 + 8);
          ctx.globalAlpha = dim * Math.min(1, u0 / 0.1, (1 - u0) / 0.1);
          ctx.fillStyle = TWITCH;
          ctx.fillRect(lx, ly, lw, 18);
          ctx.fillStyle = "#fff";
          ctx.textBaseline = "middle";
          ctx.fillText(label, lx + 7, ly + 9.5);
        }
        ctx.globalAlpha = 1;
      }

      /** Sprechblase über einem Kopf: Kopfzeile in Farbe `col`, Text in höchstens zwei Zeilen */
      const say = (sh: Shown, top: string, col: string, text: string, alpha: number) => {
        ctx.globalAlpha = alpha;
        ctx.font = "500 12px system-ui, sans-serif";
        ctx.textBaseline = "middle";
        const lines = wrap(ctx, text, Math.min(190, W * 0.42), 2);
        ctx.font = "600 10px system-ui, sans-serif";
        const toW = ctx.measureText(top).width;
        ctx.font = "500 12px system-ui, sans-serif";
        const bw = Math.max(toW, ...lines.map((l) => ctx.measureText(l).width)) + 16;
        const bh = 14 + lines.length * 15 + 6;
        const bx = Math.min(W - bw - 4, Math.max(4, sh.x - bw / 2));
        const by = Math.max(4, sh.y - head * 0.75 - 10 - bh);
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 8);
        ctx.moveTo(sh.x - 6, by + bh);
        ctx.lineTo(sh.x, by + bh + 8);
        ctx.lineTo(sh.x + 6, by + bh);
        ctx.fill();
        ctx.stroke();
        // Spitze ohne Strich an der Kante
        ctx.fillRect(sh.x - 5, by + bh - 2, 10, 3);
        ctx.font = "600 10px system-ui, sans-serif";
        ctx.fillStyle = col;
        ctx.fillText(top, bx + 8, by + 11);
        ctx.font = "500 12px system-ui, sans-serif";
        ctx.fillStyle = "#2b1640";
        lines.forEach((l, i) => ctx.fillText(l, bx + 8, by + 26 + i * 15));
        ctx.globalAlpha = 1;
      };

      // Ingame-Chat: grüne Blase über dem Kopf (nicht, während er gerade im Twitch-Chat etwas sagt); höchstens fünf zugleich
      const talking = new Set<number>();
      for (const v of going.values()) if (v.msgs.some((x) => x.t <= t && t < x.e)) talking.add(v.p);
      const sd = sayDur(L.speed);
      const says = new Map<number, [number, string]>();
      for (const [m, id, text] of D.ingame) {
        if (m > t) break;
        if (t >= m + sd) continue;
        const p = idx.get(id);
        if (p !== undefined && shown[p].on && !talking.has(p)) says.set(p, [m, text]);
      }
      for (const [p, [m, text]] of [...says].sort((a, b) => b[1][0] - a[1][0]).slice(0, 5)) {
        const fade = Math.min(1, (t - m) / (sd * 0.12), (m + sd - t) / (sd * 0.12));
        say(shown[p], "im Ingame-Chat", INGAME, text, Math.max(0, fade) * (fp >= 0 && fp !== p ? 0.3 : 1));
      }

      // Sprechblasen: was der Besucher gerade sagt, über seinem Kopf
      for (const v of going.values()) {
        const m = v.msgs.find((x) => x.t <= t && t < x.e);
        const sh = shown[v.p];
        if (!m || !sh.on) continue;
        const fade = Math.min(1, (t - m.t) / (v.ramp * 0.15), (m.e - t) / (v.ramp * 0.15));
        say(sh, `an ${D.players[v.q].name}`, TWITCH, m.text, Math.max(0, fade) * (fp >= 0 && fp !== v.p && fp !== v.q ? 0.3 : 1));
      }
      ctx.globalAlpha = 1;

      // Funken
      for (let k = sparks.length - 1; k >= 0; k--) {
        const s = sparks[k];
        s.life -= dt * 1.2;
        if (s.life <= 0) {
          sparks.splice(k, 1);
          continue;
        }
        s.vy += 80 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        ctx.globalAlpha = s.life;
        ctx.fillStyle = s.color;
        ctx.fillRect(s.x - 3, s.y - 1, 6, 2);
        ctx.fillRect(s.x - 1, s.y - 3, 2, 6);
      }
      ctx.globalAlpha = 1;

      if (now - statsAt > 250) {
        statsAt = now;
        let lv = 0;
        for (let q = 0; q < n; q++) if (P.vis[q * P.K + k0] > 0 && liveAt(D, D.players[q].id, t)) lv++;
        setStats({ online: P.online[k0], voice: P.inVoice[k0], groups: P.groups[k0], live: lv, away });
        if (!L.scrub) setMinute(Math.floor(t));
        setFocusInfo(fp < 0 ? (L.focus ? "ist an diesem Tag nicht dabei" : "") : describe(P, D, fp, k0));
        if (best) {
          const g = shown[best.p].grp;
          const mates = g >= 0 ? shown.flatMap((s, q) => (q !== best!.p && s.on && s.grp === g ? [D.players[q].name] : [])) : [];
          setHover({ x: shown[best.p].x, y: shown[best.p].y, name: D.players[best.p].name, with: mates, note: status(D, D.players[best.p].id, t).join(" · ") });
        } else if (ringBest) {
          const rb: { id: string; x: number; y: number; yt: boolean } = ringBest;
          const name = D.ring.find((r) => r.id === rb.id)?.name ?? rb.id;
          setHover({ x: rb.x, y: rb.y, name, with: [], note: `live auf ${rb.yt ? "YouTube" : "Twitch"}, nicht auf dem Server` });
        } else setHover(null);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    // Den ganzen Tag vorab planen; kurz warten, damit die Seite vorher gezeichnet wird
    const timer = setTimeout(() => {
      const plan = makePlan({ ids: data.players.map((p) => p.id), online: data.online, voice: data.voice });
      cur = { data, plan, imgs: data.players.map(head0), shown: data.players.map(blank) };
      curRef.current = cur;
      setReady(true);
      prepare(cur);
    }, 30);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      ro.disconnect();
    };
  }, [data, endpoint]);

  const at = day.start + minute * 60_000;

  return (
    <div className="wb">
      <div className="wb__bar">
        <Seg label="Tempo" items={SPEEDS} value={speed} onPick={setSpeed} />
        <div className="wb__focus">
          <PlayerSearch
            players={day.players.map((p) => ({ id: p.id, name: p.name, uuid: p.uuid ?? undefined }))}
            value={focus ?? ""}
            label="Fokus"
            placeholder="Spieler suchen …"
            empty={{ label: "Alle Spieler" }}
            onChange={(id) => choose(id || null)}
          />
        </div>
        {/* Zahlen als Chips mit Symbol, Erklärung beim Überfahren */}
        <ul className="wb__stats" aria-live="off" aria-label="Gerade">
          <li title="Auf dem Server online"><LogIn size={15} aria-hidden /> <b>{stats.online}</b> online</li>
          <li title="Live und auf dem Server"><Tv size={15} aria-hidden /> <b>{stats.live}</b> live</li>
          <li title="Live, aber nicht auf dem Server (äußerer Ring)"><Radio size={15} aria-hidden /> <b>{stats.away}</b> woanders</li>
          <li title="In einer Voicechat-Gruppe"><Mic size={15} aria-hidden /> <b>{stats.voice}</b> Voicechat</li>
          <li title="Voicechat-Gruppen (Blasen)"><Group size={15} aria-hidden /> <b>{stats.groups}</b> Grüppchen</li>
        </ul>
      </div>
      <div className="wb__stage">
        <canvas
          ref={canvas}
          className="wb__canvas"
          role="img"
          aria-label={`Spieler online und Voicechat-Gruppen um ${clock.format(at)} Uhr: ${stats.online} online, ${stats.groups} Gruppen`}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            pointer.current = { x: e.clientX - r.left, y: e.clientY - r.top };
          }}
          onPointerLeave={() => (pointer.current = null)}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const id = clickRef.current(e.clientX - r.left, e.clientY - r.top);
            if (id) choose(id === focus ? null : id);
          }}
        />
        {!ready && <p className="wb__wait">Der Tag wird geplant …</p>}
        {focus && focusInfo && (
          <p className="wb__info">
            <b>{day.players.find((p) => p.id === focus)?.name ?? focus}</b> {focusInfo}
          </p>
        )}
        {hover && (
          <div className="wb__tip" style={{ left: hover.x, top: hover.y }}>
            <b>{hover.name}</b>
            {hover.note && <span>{hover.note}</span>}
            {hover.with.length > 0 && <span>mit {hover.with.join(", ")}</span>}
          </div>
        )}
      </div>
      <div className="wb__time">
          <button type="button" className="wb__play" onClick={() => setPlaying(!playing)} aria-pressed={playing}>
            {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />} {playing ? "Pause" : "Abspielen"}
          </button>
        <span>
          {dateFmt.format(at)}, {clock.format(at)} Uhr
        </span>
        <input
          type="range"
          min={0}
          max={1439}
          value={minute}
          aria-label="Uhrzeit"
          onPointerDown={() => (live.current.scrub = true)}
          onPointerUp={() => (live.current.scrub = false)}
          onChange={(e) => {
            const v = Number(e.target.value);
            live.current.minute = v;
            setMinute(v);
          }}
        />
        {marks.length > 0 && (
          <span className="wb__marks">
            {marks.map((x, j) => {
              const I = Icon[x.icon];
              return (
                <button
                  key={j}
                  type="button"
                  className="wb__mark"
                  data-kind={x.icon}
                  style={{ left: `clamp(11px, ${(x.m / 1440) * 100}%, calc(100% - 11px))` }} /* Marken am Tagesrand ragen sonst aus dem Bild */
                  title={`${clock.format(day.start + x.m * 60_000)} Uhr · ${x.label}`}
                  aria-label={`${clock.format(day.start + x.m * 60_000)} Uhr: ${x.label}`}
                  onClick={() => jump(x.m)}
                >
                  <I width={13} height={13} aria-hidden="true" />
                </button>
              );
            })}
          </span>
        )}
        {strip.length > 0 && (
          <span className="wb__strip" aria-hidden="true">
            {strip.map((x, j) => (
              <i key={j} title={x.label} style={{ left: `${x.l * 100}%`, width: `${x.w * 100}%`, background: x.col }} />
            ))}
            {focus &&
              (day.afk[focus] ?? []).map(([a, b, kind], j) => (
                <i key={`a${j}`} className="wb__afk" data-kind={kind ?? undefined} title={kind ? AFK_LABEL[kind] : "AFK"} style={{ left: `${(a / 1440) * 100}%`, width: `${((b - a) / 1440) * 100}%` }} />
              ))}
          </span>
        )}
        {focus && (day.live[focus]?.length ?? 0) > 0 && (
          // Live-Abschnitte wie im Zeitstrahl: Klick öffnet die Aufzeichnung an dieser Stelle
          <span className="wb__vods">
            {day.live[focus]!.map((x, j) => {
              const mid = ((x.a + x.b) / 2 / 1440) * 100;
              const name = day.players.find((p) => p.id === focus)?.name ?? focus;
              return (
                <GanttLiveSegment
                  key={j}
                  className={`wb__vod${x.youtube ? " wb__vod--youtube" : ""}`}
                  vod={x.vod ? { kind: x.vod.kind, id: x.vod.id } : null}
                  player={focus}
                  startOffset={x.vod ? x.vod.offset : null}
                  start={day.start + x.a * 60_000}
                  end={day.start + x.b * 60_000}
                  style={{ left: `${(x.a / 1440) * 100}%`, width: `${Math.max(0.3, ((x.b - x.a) / 1440) * 100)}%` }}
                  edge={mid > 72 ? "right" : mid < 18 ? "left" : undefined}
                  tip={`${name} · live ${x.youtube ? "auf YouTube " : ""}${clock.format(day.start + x.a * 60_000)}–${clock.format(day.start + x.b * 60_000)}`}
                />
              );
            })}
          </span>
        )}
        <span className="wb__ends">
          <small>0 Uhr</small>
          <small>24 Uhr</small>
        </span>
        {focus && strip.length > 0 && (
          <small className="wb__legend">
            Oben Gruppe · unten live{" "}
            <Explain label="Legende">
              Obere Leiste: Farbe = Gruppe, weiß = ohne Gruppe, schraffiert = AFK. Untere: live (lila Twitch, rot nur YouTube), Klick öffnet die
              Aufzeichnung an dieser Stelle. Im Bild: lila Rahmen = live, äußerer Ring = live, aber nicht auf dem Server, lila Sprechblase = Nachricht im
              Twitch-Chat eines anderen Spielers, grüne = Ingame-Chat, lila Punkte = Raid.
            </Explain>
          </small>
        )}
      </div>
    </div>
  );
}
