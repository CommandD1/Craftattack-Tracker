"use client";

import { useEffect, useRef, useState } from "react";
import { Seg } from "@/components/Seg";
import { PlayerSearch } from "@/components/PlayerSearch";
import { GanttLiveSegment } from "@/components/GanttLiveSegment";
import { readSelectedPlayer, writeSelectedPlayer } from "@/lib/ui/selectedPlayer";
import { postJson } from "@/lib/ui/postJson";
import { headUrl } from "@/lib/ui/format";
import { H, makePlan, type Plan } from "./plan";

export interface WabernData {
  day: string;
  /** folgender Tag mit Daten (für den nahtlosen Übergang) oder null */
  next: string | null;
  /** Beginn des Spieltags (06:00 Berlin) in ms */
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
}

/** Tempo: Spielminuten je Sekunde */
const SPEEDS = [
  { key: "3", label: "Gemütlich" },
  { key: "8", label: "Normal" },
  { key: "20", label: "Turbo" },
] as const;
type Speed = (typeof SPEEDS)[number]["key"];

/** Fröhliche Blasenfarben (Farbnummer der Gruppe → Farbe) */
const PALETTE = ["#ff8fab", "#7bdff2", "#b2f7a5", "#ffd166", "#c3a6ff", "#ff9f6e", "#6ee7c8", "#f7a8ff", "#a0c4ff", "#fdffb6"];

/** Sternchen, wenn eine Blase entsteht */
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: string };
/** Was auf dem Bildschirm steht (gleitet weich zum Plan) */
type Shown = { x: number; y: number; on: boolean; grp: number; lastGrp: number; hop: number };
/** ein geplanter Tag mit dem, was davon gerade zu sehen ist */
type Bubble = { x: number; y: number; r: number; s: number; live: boolean; col: string };
type Day = { data: WabernData; plan: Plan; imgs: HTMLImageElement[]; shown: Shown[] };

const clock = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dateFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: "Europe/Berlin" });

const TWITCH = "#9146ff";
const YOUTUBE = "#ff0033";
/** Live-Abschnitt (mit Plattform) bzw. AFK-Art zur Minute t, sonst null */
const liveAt = (D: WabernData, id: string, t: number) => D.live[id]?.find((x) => x.a <= t && t < x.b) ?? null;
const afkAt = (D: WabernData, id: string, t: number) => D.afk[id]?.find(([a, b]) => a <= t && t < b) ?? null;
const AFK_LABEL: Record<string, string> = { mobs: "AFK, farmt Mobs", blocks: "AFK, baut Blöcke ab" };
/** Zusatz „live“/„AFK“ für Sätze und Tooltips */
function status(D: WabernData, id: string, t: number) {
  const l = liveAt(D, id, t);
  const a = afkAt(D, id, t);
  return [l ? (l.youtube ? "live auf YouTube" : "live") : "", a ? (a[2] ? AFK_LABEL[a[2]] : "AFK") : ""].filter(Boolean);
}

/** Was der fokussierte Spieler gerade tut, in einem Satz */
function describe(P: Plan, D: WabernData, fp: number, k: number): string {
  const extra = status(D, D.players[fp].id, k * P.dtm);
  return [doing(P, D, fp, k), ...extra].join(" · ");
}

function doing(P: Plan, D: WabernData, fp: number, k: number): string {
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

/** Abschnitt der Tagesleiste des fokussierten Spielers (Anteile 0…1, Farbe der Blase, weiß = frei) */
type Strip = { l: number; w: number; col: string; label: string }[];

export function Wabern({ data: fresh, endpoint, spieler }: { data: WabernData; endpoint: string; spieler?: string }) {
  // Die Seite holt jede Minute frische Serverdaten; für denselben Tag behalten wir die ersten, sonst finge die
  // Animation jedes Mal von vorn an
  const [data] = useState(fresh);
  // Der gerade gezeigte Tag (nach dem Übergang der nächste)
  const [day, setDay] = useState(fresh);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>("8");
  const [minute, setMinute] = useState(720);
  const [ready, setReady] = useState(false);
  const [stats, setStats] = useState({ online: 0, voice: 0, groups: 0, live: 0 });
  const [hover, setHover] = useState<{ x: number; y: number; name: string; with: string[]; note: string } | null>(null);
  // Fokus auf einen Spieler: ?spieler=<id> wählt, ?spieler= (leer) heißt alle, ohne Angabe gilt der zuletzt gewählte
  const [focus, setFocus] = useState<string | null>(spieler || null);
  const [focusInfo, setFocusInfo] = useState("");
  const [strip, setStrip] = useState<Strip>([]);
  const curRef = useRef<Day | null>(null);
  // Kopf unter einem Klick (Spieler-ID oder null), von der Animationsschleife bereitgestellt
  const clickRef = useRef<(x: number, y: number) => string | null>(() => null);
  // Werte für die Animationsschleife, ohne sie bei jeder Änderung neu zu starten
  const live = useRef({ playing, speed: Number(speed), minute: 720, scrub: false, focus: spieler || null });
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
    const head0 = (p: WabernData["players"][number]) => {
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
    const blank = (): Shown => ({ x: 0, y: 0, on: false, grp: -1, lastGrp: -1, hop: -9 });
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
      postJson<{ data: WabernData }>(endpoint, { day: from.data.next })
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
    // Blasen des Vortags: bleibt eine über 6 Uhr stehen, übernimmt die neue Nummer sie ohne Neuerscheinen
    let before: Bubble[] = [];
    const sparks: Spark[] = [];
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
      const R = Math.min(W, Hh) / 2 / (1 + H * 1.6);
      const head = R * H;
      lastHead = head;
      const cx = W / 2;
      const cy = Hh / 2;
      // Die Kreisfläche
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R * (1 + H * 0.7), 0, 2 * Math.PI);
      ctx.fillStyle = "rgba(255,255,255,.18)";
      ctx.fill();
      ctx.setLineDash([2, 10]);
      ctx.lineCap = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(255,255,255,.6)";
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
          ctx.strokeStyle = `rgba(255,255,255,${0.5 * (1 - ph)})`;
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
          ctx.strokeStyle = `rgba(43,22,64,${alpha})`;
          ctx.stroke();
        };
        const span = Math.round(1 / P.dtm);
        line(Math.max(0, k0 - 15 * span), k1, [], 0.18);
        line(k0, Math.min(P.K - 1, k0 + 30 * span), [3, 7], 0.55);
        ctx.setLineDash([]);
      }

      // Live: kleiner Punkt in Twitch- bzw. YouTube-Farbe oben rechts; AFK: „z“ oben links
      const badge = (sx: number, sy: number, size: number, id: string) => {
        const l = liveAt(D, id, t);
        if (l) {
          const r = Math.max(3, size * 0.17);
          ctx.beginPath();
          ctx.arc(sx + size, sy, r, 0, 2 * Math.PI);
          ctx.fillStyle = l.youtube ? YOUTUBE : TWITCH;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#fff";
          ctx.stroke();
        }
        if (afkAt(D, id, t)) {
          ctx.font = `700 ${Math.max(9, Math.round(size * 0.4))}px system-ui, sans-serif`;
          ctx.textBaseline = "bottom";
          ctx.fillStyle = "#2b1640";
          ctx.fillText("z", sx - 2, sy + 2);
        }
      };

      // Köpfe
      ctx.imageSmoothingEnabled = false;
      let focusAt: { x: number; y: number; size: number } | null = null;
      let best: { p: number; d: number } | null = null;
      const ptr = pointer.current;
      const glide = Math.min(1, dt * 8);
      for (let p = 0; p < n; p++) {
        const sh = shown[p];
        const vis = at(P.vis, p);
        if (vis <= 0.001) {
          sh.on = false;
          continue;
        }
        const x = X(at(P.x, p));
        const y = Y(at(P.y, p));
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
        ctx.fillStyle = "rgba(43,22,64,.25)";
        ctx.fillRect(sx + 3, sy + 4, size, size);
        ctx.fillStyle = "#fff";
        ctx.fillRect(sx - 2, sy - 2, size + 4, size + 4);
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
        ctx.fillStyle = "rgba(43,22,64,.3)";
        ctx.fillRect(sx + 4, sy + 5, size, size);
        ctx.fillStyle = "#fff";
        ctx.fillRect(sx - 3, sy - 3, size + 6, size + 6);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#2b1640";
        ctx.strokeRect(sx - 4.5, sy - 4.5, size + 9, size + 9);
        const im = imgs[fp];
        if (im.complete && im.naturalWidth) ctx.drawImage(im, sx, sy, size, size);
        badge(sx, sy, size, D.players[fp].id);
        // Name darunter
        const name = D.players[fp].name;
        ctx.font = "600 13px system-ui, sans-serif";
        const tw = ctx.measureText(name).width;
        const ty = sy + size + 10;
        ctx.fillStyle = "#2b1640";
        ctx.fillRect(sx + size / 2 - tw / 2 - 6, ty, tw + 12, 20);
        ctx.fillStyle = "#fff";
        ctx.textBaseline = "middle";
        ctx.fillText(name, sx + size / 2 - tw / 2, ty + 10.5);
        ctx.globalAlpha = 1;
      }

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
        setStats({ online: P.online[k0], voice: P.inVoice[k0], groups: P.groups[k0], live: lv });
        if (!L.scrub) setMinute(Math.floor(t));
        setFocusInfo(fp < 0 ? (L.focus ? "ist an diesem Tag nicht dabei" : "") : describe(P, D, fp, k0));
        if (best) {
          const g = shown[best.p].grp;
          const mates = g >= 0 ? shown.flatMap((s, q) => (q !== best!.p && s.on && s.grp === g ? [D.players[q].name] : [])) : [];
          setHover({ x: shown[best.p].x, y: shown[best.p].y, name: D.players[best.p].name, with: mates, note: status(D, D.players[best.p].id, t).join(" · ") });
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
        <button type="button" className="wb__play" onClick={() => setPlaying(!playing)} aria-pressed={playing}>
          {playing ? "❚❚ Pause" : "▶ Abspielen"}
        </button>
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
        <p className="wb__stats" aria-live="off">
          <b>{stats.online}</b> online · <b>{stats.live}</b> live · <b>{stats.voice}</b> im Voicechat · <b>{stats.groups}</b> Grüppchen
        </p>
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
      <label className="wb__time">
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
                  startOffset={x.vod ? x.vod.offset : null}
                  start={day.start + x.a * 60_000}
                  end={day.start + x.b * 60_000}
                  style={{ left: `${(x.a / 1440) * 100}%`, width: `${Math.max(0.3, ((x.b - x.a) / 1440) * 100)}%` }}
                  edge={mid > 72 ? "right" : mid < 18 ? "left" : undefined}
                  tip={`${name} · live ${x.youtube ? "auf YouTube " : ""}${clock.format(day.start + x.a * 60_000)}–${clock.format(day.start + x.b * 60_000)}${x.vod ? "" : " · keine Aufzeichnung"}`}
                />
              );
            })}
          </span>
        )}
        <span className="wb__ends">
          <small>6 Uhr</small>
          <small>6 Uhr</small>
        </span>
        {focus && strip.length > 0 && (
          <small className="wb__legend">
            Obere Leiste: Farbe = Gruppe, weiß = ohne Gruppe, schraffiert = AFK. Untere: live (lila Twitch, rot nur YouTube), Klick öffnet die
            Aufzeichnung an dieser Stelle.
          </small>
        )}
      </label>
    </div>
  );
}
