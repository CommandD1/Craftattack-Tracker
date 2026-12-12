"use client";

import { useEffect, useRef, useState } from "react";
import { Seg } from "@/components/Seg";
import { headUrl } from "@/lib/ui/format";

export interface WabernData {
  day: string;
  /** Beginn des Spieltags (06:00 Berlin) in ms */
  start: number;
  players: { id: string; name: string; uuid: string | null }[];
  /** je Spieler [von, bis) in Minuten ab `start` */
  online: Record<string, [number, number][]>;
  /** je Spieler [von, bis, Gruppe) in Minuten ab `start` */
  voice: Record<string, [number, number, number][]>;
  /** Farbnummer je Gruppe */
  colors: number[];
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

type Node = {
  i: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Größe 0…1 (Auftauchen) */
  s: number;
  /** Deckkraft beim Weggehen */
  fade: number;
  on: boolean;
  /** Gruppe, in deren Blase der Kopf gerade sitzt */
  g: number | null;
  phase: number;
  /** Zeitpunkt (s) des letzten Gruppenwechsels: kleiner Hüpfer */
  hop: number;
  /** Größenfaktor (wer spielt, wird etwas kleiner) */
  k: number;
  /** Spielpartner auf dem Ring */
  buddy?: number;
  /** Ziel (nur für die Debug-Ansicht) */
  aim?: [number, number, string];
};
/** Fester Platz einer Gruppe, in Einheiten des Kreises (Mitte 0/0, Rand 1); `c` = reservierte Größe */
type Spot = { u: number; v: number; c: number; until: number; at: number };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: string; star: boolean };

const clock = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

const inside = (list: [number, number, ...number[]][] | undefined, t: number) => list?.find(([a, b]) => t >= a && t < b);

/** Abstand eines Platzes in der Blase von ihrer Mitte (Sonnenblumen-Anordnung) */
const slotR = (k: number, head: number) => head * 0.72 * Math.sqrt(k + 0.5);
/** Radius einer Blase für c Köpfe */
const bubbleR = (c: number, head: number) => slotR(Math.max(0, c - 1), head) + head * 0.8;

/** Kandidaten für neue Gruppenplätze: gleichmäßig über die Kreisfläche */
const CANDIDATES = Array.from({ length: 500 }, (_, j) => {
  const r = Math.sqrt((j + 0.5) / 500);
  return [Math.cos(j * 2.39996) * r, Math.sin(j * 2.39996) * r] as const;
});

export function Wabern({ data: fresh }: { data: WabernData }) {
  // Die Seite holt jede Minute frische Serverdaten; für denselben Tag behalten wir die ersten, sonst finge die
  // Animation jedes Mal von vorn an
  const [data] = useState(fresh);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>("8");
  const [minute, setMinute] = useState(() => firstMinute(data));
  const [stats, setStats] = useState({ online: 0, voice: 0, groups: 0 });
  const [hover, setHover] = useState<{ x: number; y: number; name: string; with: string[] } | null>(null);
  // Werte für die Animationsschleife, ohne sie bei jeder Änderung neu zu starten
  const live = useRef({ playing, speed: Number(speed), minute, scrub: false });
  useEffect(() => {
    live.current.playing = playing;
    live.current.speed = Number(speed);
  }, [playing, speed]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const debug = new URLSearchParams(window.location.search).has("debug");
    const n = data.players.length;
    const imgs = data.players.map((p) => {
      const im = new Image();
      im.src = headUrl(p.uuid ?? undefined, 32, p.id);
      return im;
    });
    // Man sieht einen Spieler nur, wenn ein Streamer gerade die Voicechat-Anzeige zeigt: Lücken bis 20 Minuten in
    // derselben Gruppe gelten als drin geblieben. Danach bilden kurze Abstecher (unter 8 Minuten) keine Blase, sonst
    // rennt jemand nur für einen Moment quer über die Fläche.
    const voice = Object.fromEntries(
      Object.entries(data.voice).map(([id, l]) => {
        const out: [number, number, number][] = [];
        for (const [a, b, g] of [...l].sort((x, y) => x[0] - y[0])) {
          const back = out.findLast((x) => x[2] === g);
          if (back && a - back[1] <= 20 && out.every((x) => x === back || x[1] <= back[1] || x[1] - x[0] < 8)) back[1] = Math.max(back[1], b);
          else out.push([a, b, g]);
        }
        return [id, out.filter(([a, b]) => b - a >= 8)];
      }),
    );
    // Köpfe je Gruppe und Minute: damit lässt sich in die Zukunft schauen
    const G = Math.max(0, ...Object.values(voice).flatMap((l) => l.map((x) => x[2]))) + 1;
    const cnt = Array.from({ length: G }, () => new Uint8Array(1441));
    for (const list of Object.values(voice))
      for (const [a, b, g] of list) for (let m = Math.max(0, Math.floor(a)); m < Math.min(1441, Math.ceil(b)); m++) cnt[g][m]++;
    const countAt = (g: number, m: number) => cnt[g]?.[Math.max(0, Math.min(1440, Math.floor(m)))] ?? 0;

    const nodes: Node[] = data.players.map((_, i) => ({ i, x: 0, y: 0, vx: 0, vy: 0, s: 0, fade: 0, on: false, g: null, phase: (i * 2.399) % (2 * Math.PI), hop: -9, k: 1 }));
    const sparks: Spark[] = [];
    const spots = new Map<number, Spot>();
    const slots = new Map<number, Map<number, number>>();
    const bubbles = new Map<number, { r: number; s: number }>();
    let W = 0;
    let H = 0;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = cv.clientWidth;
      H = cv.clientHeight;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);

    let last = performance.now();
    let statsAt = 0;
    let raf = 0;
    let lastR = 0;
    const burst = (x: number, y: number, color: string, k: number, star: boolean) => {
      if (reduce) return;
      for (let j = 0; j < k; j++) {
        const a = Math.random() * 2 * Math.PI;
        const v = 30 + Math.random() * 60;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, life: 1, color, star });
      }
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const L = live.current;
      if (L.playing && !L.scrub) {
        L.minute += dt * L.speed;
        if (L.minute >= 1440) L.minute = 0;
      }
      const t = L.minute;
      const sec = now / 1000;
      const head = Math.max(16, Math.min(28, Math.min(W, H) / 30));
      const cx = W / 2;
      const cy = H / 2;
      const R = Math.min(W, H) / 2 - head * 0.9;
      // Größe geändert: alles mitskalieren
      if (lastR && R !== lastR) {
        const f = R / lastR;
        for (const nd of nodes) {
          nd.x = cx + (nd.x - cx) * f;
          nd.y = cy + (nd.y - cy) * f;
        }
      }
      lastR = R;
      const px = (s: Spot) => ({ x: cx + s.u * R, y: cy + s.v * R, r: bubbleR(s.c, head) });

      // Wer ist online, wer in welcher Gruppe (Blase erst ab zwei Köpfen)
      const want = new Map<Node, number | null>();
      const groups = new Map<number, Node[]>();
      for (const nd of nodes) {
        const id = data.players[nd.i].id;
        const v = inside(voice[id], t);
        const on = !!v || !!inside(data.voice[id], t) || !!inside(data.online[id], t);
        if (on && !nd.on && nd.fade <= 0.02) nd.s = 0;
        nd.on = on;
        const g = on && v ? v[2] : null;
        want.set(nd, g);
        if (g !== null) (groups.get(g) ?? groups.set(g, []).get(g)!).push(nd);
      }
      for (const [g, m] of groups) if (m.length < 2) groups.delete(g);

      // Innen die Gruppen, außen ein Ring, auf dem alle spielen, die gerade nichts vorhaben
      const Rin = R - head * 2.3;
      const Rplay = (Rin + R) / 2 + head * 0.2;

      // Platz für eine Gruppe suchen: frei und möglichst nah an den Köpfen, die hinein wollen
      const place = (g: number, from: number) => {
        // alle, die in der nächsten Viertelstunde in die Gruppe kommen und schon auf der Fläche stehen
        const near = nodes.filter(
          (nd) => nd.on && nd.s > 0 && voice[data.players[nd.i].id]?.some(([a, b, x]) => x === g && a < from + 15 && b > from),
        );
        let until = from;
        let c = 2;
        for (let m = Math.floor(from), miss = 0; m <= 1440 && m < from + 60; m++) {
          const k = countAt(g, m);
          if (k >= 2) {
            until = m + 1;
            c = Math.max(c, k);
            miss = 0;
          } else if (++miss > 5) break;
        }
        c = Math.min(c, 14);
        const r = bubbleR(c, head);
        const others = [...spots].filter(([x]) => x !== g).map(([, o]) => px(o));
        let mx = 0;
        let my = 0;
        for (const nd of near) {
          mx += nd.x;
          my += nd.y;
        }
        if (near.length) {
          mx /= near.length;
          my /= near.length;
        }
        let best = { x: cx, y: cy, val: -Infinity };
        const span = Math.max(0, Rin - r);
        for (const [a, b] of CANDIDATES) {
          const x = cx + a * span;
          const y = cy + b * span;
          let free = Rin - Math.hypot(x - cx, y - cy) - r + head;
          for (const o of others) free = Math.min(free, Math.hypot(x - o.x, y - o.y) - r - o.r - head * 0.8);
          const pull = near.length ? Math.hypot(x - mx, y - my) : Math.hypot(x - cx, y - cy) * 0.5;
          const val = free < 0 ? free * 5 - 1e5 : Math.min(free, head) - pull;
          if (val > best.val) best = { x, y, val };
        }
        const s: Spot = { u: (best.x - cx) / R, v: (best.y - cy) / R, c, until, at: sec };
        spots.set(g, s);
        return s;
      };
      for (const g of groups.keys()) if (!spots.has(g)) place(g, t);

      // Plätze in der Blase: wer neu dazukommt, nimmt den kleinsten freien; die anderen bleiben, wo sie sind
      for (const [g, m] of groups) {
        const sl = slots.get(g) ?? slots.set(g, new Map()).get(g)!;
        for (const k of sl.keys()) if (!m.some((nd) => nd.i === k)) sl.delete(k);
        for (const nd of m)
          if (!sl.has(nd.i)) {
            const used = new Set(sl.values());
            let k = 0;
            while (used.has(k)) k++;
            sl.set(nd.i, k);
          }
      }
      for (const g of slots.keys()) if (!groups.has(g)) slots.delete(g);
      for (const nd of nodes) {
        const g = want.get(nd)!;
        const inG = g !== null && groups.has(g) ? g : null;
        if (inG !== nd.g && nd.on) nd.hop = sec;
        nd.g = inG;
      }

      // Plan: Jeder kennt seinen nächsten Wechsel und geht so los, dass er vorher ankommt
      const horizon = Math.max(30, Math.min(400, L.speed * 40));
      const vGo = head * 2.4;
      const vMax = head * 4;
      const seek = new Map<Node, { g: number; when: number; w: number }>();
      for (const nd of nodes) {
        if (!nd.on) continue;
        const list = voice[data.players[nd.i].id];
        if (!list) continue;
        for (const [a, b, g] of list) {
          if (b <= t || a >= t + horizon || g === nd.g) continue;
          let when = -1;
          for (let m = Math.max(a, t); m < Math.min(b, t + horizon); m += 1)
            if (countAt(g, m) >= 2) {
              when = m;
              break;
            }
          if (when < 0) continue;
          // Noch unsichtbare Gruppen suchen sich laufend den Platz, der für ihre künftigen Mitglieder am nächsten liegt
          let sp = spots.get(g);
          if (!sp || (!groups.has(g) && !bubbles.has(g) && sec - sp.at > 0.8)) sp = place(g, when);
          const d = Math.hypot(cx + sp.u * R - nd.x, cy + sp.v * R - nd.y);
          const left = (when - t) / Math.max(1, L.speed);
          // Dringlichkeit: 1 heißt „jetzt los, sonst kommt man zu spät“
          const urgency = (d / vGo + 1) / Math.max(0.05, left);
          const w = Math.min(1, Math.max(0, (urgency - 0.4) / 0.6));
          // aus der alten Gruppe geht man erst, wenn es wirklich Zeit wird
          if (nd.g === null || urgency >= 1) seek.set(nd, { g, when, w });
          break;
        }
      }
      // Plätze aufräumen, die niemand mehr braucht
      const sought = new Set([...seek.values()].map((x) => x.g));
      for (const g of spots.keys()) {
        const b = bubbles.get(g);
        if (!groups.has(g) && !sought.has(g) && (!b || b.s < 0.02)) spots.delete(g);
      }

      // Gruppen, zwischen denen bald gewechselt wird, rücken langsam zusammen; dazu ein leichter Zug zur Mitte
      const links = new Map<string, number>();
      for (const list of Object.values(voice))
        for (let k = 1; k < list.length; k++) {
          const [a0, , g0] = list[k - 1];
          const [a1, , g1] = list[k];
          if (g0 === g1 || a1 < t - 10 || a1 > t + 90 || a0 > t + 60 || !spots.has(g0) || !spots.has(g1)) continue;
          const key = g0 < g1 ? `${g0},${g1}` : `${g1},${g0}`;
          links.set(key, (links.get(key) ?? 0) + 1);
        }
      const rOf = (g: number) => Math.max(bubbles.get(g)?.r ?? 0, px(spots.get(g)!).r);
      for (const [key, k] of links) {
        const [ga, gb] = key.split(",").map(Number);
        const A = spots.get(ga)!;
        const B = spots.get(gb)!;
        const dx = (B.u - A.u) * R;
        const dy = (B.v - A.v) * R;
        const d = Math.hypot(dx, dy) || 1;
        const gap = d - rOf(ga) - rOf(gb) - head * 0.9;
        if (gap <= 0) continue;
        const step = Math.min(gap / 2, head * 0.5 * Math.min(1, k / 2) * dt) / R;
        A.u += (dx / d) * step;
        A.v += (dy / d) * step;
        B.u -= (dx / d) * step;
        B.v -= (dy / d) * step;
      }
      const all = [...spots].map(([g, s]) => ({ g, s, r: rOf(g) }));
      for (const a of all) {
        const d = Math.hypot(a.s.u, a.s.v);
        if (d * R > head) {
          const step = Math.min(d * R - head, head * 0.08 * dt) / R;
          a.s.u -= (a.s.u / d) * step;
          a.s.v -= (a.s.v / d) * step;
        }
      }
      // berühren sich zwei Blasen, rücken sie auseinander
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) {
          const A = all[i];
          const B = all[j];
          const dx = (B.s.u - A.s.u) * R;
          const dy = (B.s.v - A.s.v) * R;
          const d = Math.hypot(dx, dy) || 1;
          const over = A.r + B.r + head * 0.6 - d;
          if (over <= 0) continue;
          const step = Math.min(over / 2, head * 0.8 * dt) / R;
          A.s.u -= (dx / d) * step;
          A.s.v -= (dy / d) * step;
          B.s.u += (dx / d) * step;
          B.s.v += (dy / d) * step;
        }
      for (const a of all) {
        const d = Math.hypot(a.s.u, a.s.v);
        const max = Math.max(0, (Rin - a.r + head) / R);
        if (d > max) {
          a.s.u *= max / d;
          a.s.v *= max / d;
        }
      }

      // Blase erst, wenn zwei Mitglieder angekommen sind; danach wächst und schrumpft sie an Ort und Stelle
      for (const [g, m] of groups) {
        const sl = slots.get(g)!;
        const target = bubbleR(Math.max(...sl.values()) + 1, head);
        const b = bubbles.get(g);
        if (!b) {
          const p = px(spots.get(g)!);
          const here = m.filter((nd) => nd.s > 0.5 && Math.hypot(nd.x - p.x, nd.y - p.y) < target + head * 0.4).length;
          if (here < 2) continue;
          bubbles.set(g, { r: target, s: 0 });
          burst(p.x, p.y, PALETTE[(data.colors[g] ?? g) % PALETTE.length], 7, true);
        } else b.r += (target - b.r) * Math.min(1, dt * 1.5);
      }
      for (const [g, b] of bubbles) {
        b.s += ((groups.has(g) ? 1 : 0) - b.s) * Math.min(1, dt * 1.6);
        if (!groups.has(g) && b.s < 0.02) bubbles.delete(g);
      }

      // Wer nichts vorhat, spielt außen auf dem Ring: zu zweit umeinander kreisen, alle ziehen langsam im Kreis
      const idle = (nd: Node) => nd.on && nd.g === null && (seek.get(nd)?.w ?? 0) < 0.02;
      for (const nd of nodes) {
        if (!idle(nd)) {
          if (nd.buddy !== undefined) {
            const o = nodes[nd.buddy];
            if (o.buddy === nd.i) o.buddy = undefined;
            nd.buddy = undefined;
          }
          continue;
        }
        const o = nd.buddy !== undefined ? nodes[nd.buddy] : undefined;
        if (o && (!idle(o) || Math.hypot(o.x - nd.x, o.y - nd.y) > head * 6)) {
          if (o.buddy === nd.i) o.buddy = undefined;
          nd.buddy = undefined;
        }
        if (nd.buddy === undefined && Math.hypot(nd.x - cx, nd.y - cy) > Rin) {
          let best: Node | undefined;
          let bd = head * 4;
          for (const x of nodes)
            if (x !== nd && x.buddy === undefined && idle(x)) {
              const d = Math.hypot(x.x - nd.x, x.y - nd.y);
              if (d < bd) {
                bd = d;
                best = x;
              }
            }
          if (best) {
            nd.buddy = best.i;
            best.buddy = nd.i;
          }
        }
      }

      // Bewegung: jeder hat eine Wunschgeschwindigkeit, die Geschwindigkeit folgt ihr weich und ist begrenzt
      for (const nd of nodes) {
        if (!nd.on) {
          // Weg: nach außen und dabei verblassen
          if (nd.fade <= 0) continue;
          const d = Math.hypot(nd.x - cx, nd.y - cy) || 1;
          const dx = ((nd.x - cx) / d) * head * 2;
          const dy = ((nd.y - cy) / d) * head * 2;
          nd.vx += (dx - nd.vx) * Math.min(1, dt * 2);
          nd.vy += (dy - nd.vy) * Math.min(1, dt * 2);
          nd.fade = Math.max(0, nd.fade - dt * 0.45);
          continue;
        }
        const go = seek.get(nd);
        if (nd.s === 0 && nd.fade <= 0.02) {
          // Auftauchen: wer gleich in eine Gruppe gehört, direkt dort; sonst auf dem Spielring
          const goal = nd.g !== null ? nd.g : go && go.w > 0 ? go.g : null;
          const gp = goal !== null && spots.has(goal) ? px(spots.get(goal)!) : null;
          let best = { x: cx, y: cy, v: -Infinity };
          for (let k = 0; k < CANDIDATES.length; k += 2) {
            const x = cx + CANDIDATES[k][0] * R;
            const y = cy + CANDIDATES[k][1] * R;
            let d = Infinity;
            for (const o of nodes) if (o !== nd && o.on && o.s > 0) d = Math.min(d, Math.hypot(o.x - x, o.y - y) - head * 1.2);
            for (const [g, s] of spots) {
              if (g === goal) continue;
              const p = px(s);
              d = Math.min(d, Math.hypot(p.x - x, p.y - y) - p.r - head);
            }
            const v = gp
              ? (d > 0 ? 0 : d * 3) - Math.hypot(gp.x - x, gp.y - y)
              : Math.min(d, head * 2) - Math.abs(Math.hypot(x - cx, y - cy) - Rplay) * 2;
            if (v > best.v) best = { x, y, v };
          }
          nd.x = best.x;
          nd.y = best.y;
          nd.vx = nd.vy = 0;
          nd.hop = sec;
          burst(nd.x, nd.y, PALETTE[nd.i % PALETTE.length], 10, false);
        }
        nd.fade = 1;
        nd.s += (1 - nd.s) * Math.min(1, dt * 5);
        if (nd.s > 0.995) nd.s = 1;
        const playing = idle(nd);
        nd.k += ((playing ? 0.78 : 1) - nd.k) * Math.min(1, dt * 2);

        let wx = 0;
        let wy = 0;
        let cap = vGo;
        const leaving = nd.g !== null && !!go;
        if (nd.g !== null && !leaving) {
          // In der Blase: zum eigenen Platz, dort nur leicht wippen
          const sp = spots.get(nd.g)!;
          const p = px(sp);
          const k = slots.get(nd.g)!.get(nd.i)!;
          const a = k * 2.399 + nd.g * 1.7 + (reduce ? 0 : Math.sin(sec * 0.15 + nd.g) * 0.12);
          const rr = slotR(k, head);
          const tx = p.x + Math.cos(a) * rr + (reduce ? 0 : Math.sin(sec * 0.7 + nd.phase) * head * 0.06);
          const ty = p.y + Math.sin(a) * rr + (reduce ? 0 : Math.cos(sec * 0.6 + nd.phase) * head * 0.06);
          wx = (tx - nd.x) * 2;
          wy = (ty - nd.y) * 2;
          nd.aim = [tx, ty, "#e00"];
          cap = vMax;
        } else if (go && go.w > 0) {
          // Unterwegs zur nächsten Gruppe: erst ein Bogen, je knapper die Zeit, desto gerader und schneller
          const p = px(spots.get(go.g)!);
          const dx = p.x - nd.x;
          const dy = p.y - nd.y;
          const d = Math.hypot(dx, dy) || 1;
          const left = Math.max(0.3, (go.when - t) / Math.max(1, L.speed) - 0.4);
          const w = go.w * go.w * (3 - 2 * go.w);
          const need = Math.min(vMax, Math.max(vGo * 0.6, (d - p.r * 0.4) / left));
          const bend = Math.sin(nd.phase * 3) * 0.7 * (1 - w);
          const ux = (dx / d) * Math.cos(bend) - (dy / d) * Math.sin(bend);
          const uy = (dx / d) * Math.sin(bend) + (dy / d) * Math.cos(bend);
          const slow = Math.min(1, d / (head * 1.5));
          wx = ux * need * (0.4 + 0.6 * w) * slow;
          wy = uy * need * (0.4 + 0.6 * w) * slow;
          cap = Math.max(vGo, need);
          nd.aim = [p.x, p.y, "#06c"];
        } else {
          // Spielen: auf dem Ring, zu zweit umeinander kreisen, langsam mit allen im Uhrzeigersinn
          nd.aim = undefined;
          const o = nd.buddy !== undefined ? nodes[nd.buddy] : undefined;
          const mx = o ? (nd.x + o.x) / 2 : nd.x;
          const my = o ? (nd.y + o.y) / 2 : nd.y;
          const ang = Math.atan2(my - cy, mx - cx) + 0.25;
          const rad = Rplay + (reduce ? 0 : Math.sin(sec * 0.5 + nd.phase) * head * 0.3);
          let tx = cx + Math.cos(ang) * rad;
          let ty = cy + Math.sin(ang) * rad;
          if (o && !reduce) {
            const spin = sec * 1.3 + (nd.i < o.i ? 0 : Math.PI);
            tx += Math.cos(spin) * head * 0.8;
            ty += Math.sin(spin) * head * 0.8;
          }
          wx = (tx - nd.x) * 1.5;
          wy = (ty - nd.y) * 1.5;
          // Einzelne hüpfen ab und zu
          if (!o && !reduce && sec - nd.hop > 2.5 + (nd.phase % 2)) nd.hop = sec;
          // Abstand zu den anderen auf dem Ring
          for (const x of nodes) {
            if (x === nd || x === o || !idle(x)) continue;
            const dx = nd.x - x.x;
            const dy = nd.y - x.y;
            const d = Math.hypot(dx, dy) || 1;
            const min = head * 1.5;
            if (d < min) {
              const f = ((min - d) / min) * vGo;
              wx += (dx / d) * f;
              wy += (dy / d) * f;
            }
          }
        }
        if (nd.g === null || leaving) {
          // Abstand zu Blasen, in die man nicht gehört; wer drinsteht, wird sanft hinausgeschoben
          for (const [g, s] of spots) {
            if (go?.g === g || (!groups.has(g) && !bubbles.has(g))) continue;
            const p = px(s);
            const r = Math.max(bubbles.get(g)?.r ?? 0, p.r) + head * 0.9;
            const dx = nd.x - p.x;
            const dy = nd.y - p.y;
            const d = Math.hypot(dx, dy) || 1;
            if (d < r + head) {
              const f = ((r + head - d) / head) * vGo;
              wx += (dx / d) * f;
              wy += (dy / d) * f;
            }
            if (!leaving && d < r) {
              const push = Math.min(r - d, head * 1.5 * dt);
              nd.x += (dx / d) * push;
              nd.y += (dy / d) * push;
            }
          }
          // im Kreis bleiben
          const dc = Math.hypot(nd.x - cx, nd.y - cy) || 1;
          const edge = R - head * 0.4;
          if (dc > edge) {
            wx -= ((nd.x - cx) / dc) * (dc - edge) * 4;
            wy -= ((nd.y - cy) / dc) * (dc - edge) * 4;
          }
        }
        const wl = Math.hypot(wx, wy);
        if (wl > cap) {
          wx = (wx / wl) * cap;
          wy = (wy / wl) * cap;
        }
        nd.vx += (wx - nd.vx) * Math.min(1, dt * 3);
        nd.vy += (wy - nd.vy) * Math.min(1, dt * 3);
      }

      // Niemand überlappt: sanft auseinanderschieben
      for (let a = 0; a < n; a++) {
        const A = nodes[a];
        if (!A.on || A.s < 0.3) continue;
        for (let b = a + 1; b < n; b++) {
          const B = nodes[b];
          // wer zu einer anderen Gruppe gehört, läuft einfach drüber
          if (!B.on || B.s < 0.3 || A.g !== B.g) continue;
          const dx = B.x - A.x;
          const dy = B.y - A.y;
          const d = Math.hypot(dx, dy) || 0.01;
          const min = head * 1.08;
          if (d < min) {
            const push = Math.min((min - d) * 0.5, head * 1.5 * dt);
            A.x -= (dx / d) * push;
            A.y -= (dy / d) * push;
            B.x += (dx / d) * push;
            B.y += (dy / d) * push;
          }
        }
      }
      for (const nd of nodes) {
        nd.x += nd.vx * dt;
        nd.y += nd.vy * dt;
      }

      // Zeichnen
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      // Die Kreisfläche, auf der alles passiert
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R + head * 0.6, 0, 2 * Math.PI);
      ctx.fillStyle = "rgba(255,255,255,.18)";
      ctx.fill();
      ctx.setLineDash([2, 10]);
      ctx.lineCap = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(255,255,255,.6)";
      ctx.stroke();
      ctx.restore();

      // Blasen der Gruppen (wabernder Rand)
      for (const [g, bb] of bubbles) {
        const s = spots.get(g);
        if (!s) continue;
        const p = px(s);
        const r = (bb.r + head * 0.1) * (0.4 + 0.6 * bb.s);
        ctx.globalAlpha = Math.min(1, bb.s * 1.2);
        const col = PALETTE[(data.colors[g] ?? g) % PALETTE.length];
        ctx.beginPath();
        for (let k = 0; k <= 48; k++) {
          const a = (k / 48) * 2 * Math.PI;
          const rr = r * (1 + (reduce ? 0 : 0.05 * Math.sin(a * 3 + sec * 1.4 + g) + 0.035 * Math.sin(a * 5 - sec)));
          const x = p.x + Math.cos(a) * rr;
          const y = p.y + Math.sin(a) * rr;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = col + "99";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = col;
        ctx.stroke();
        // kleine Schallwellen um die Blase
        if (!reduce) {
          const ph = (sec * 0.5 + g * 0.37) % 1;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 4 + ph * head * 0.7, 0, 2 * Math.PI);
          ctx.strokeStyle = `rgba(255,255,255,${0.5 * (1 - ph)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      if (debug) {
        ctx.lineWidth = 1;
        for (const nd of nodes)
          if (nd.on && nd.aim) {
            ctx.strokeStyle = nd.aim[2];
            ctx.beginPath();
            ctx.moveTo(nd.x, nd.y);
            ctx.lineTo(nd.aim[0], nd.aim[1]);
            ctx.stroke();
          }
        (window as unknown as Record<string, unknown>).__wb = {
          t,
          head,
          R,
          nodes: nodes.filter((nd) => nd.on).map((nd) => ({ i: nd.i, x: nd.x, y: nd.y, g: nd.g, v: Math.hypot(nd.vx, nd.vy), aim: nd.aim })),
          spots: [...spots].map(([g, sp]) => ({ g, x: cx + sp.u * R, y: cy + sp.v * R, c: sp.c, n: groups.get(g)?.length ?? 0 })),
        };
      }

      // Köpfe
      ctx.imageSmoothingEnabled = false;
      let best: { nd: Node; d: number } | null = null;
      const ptr = pointer.current;
      for (const nd of nodes) {
        const alpha = nd.on ? Math.min(1, nd.s * 1.4) : nd.fade;
        if (alpha <= 0.01) continue;
        const hopT = sec - nd.hop;
        const hop = !reduce && hopT < 0.7 ? Math.sin((hopT / 0.7) * Math.PI) * head * 0.3 : 0;
        const bob = reduce ? 0 : Math.sin(sec * 2 + nd.phase) * 1.2;
        // Überschwingen beim Auftauchen, beim Gehen etwas kleiner werden
        const s = nd.on ? nd.s * (1 + 0.25 * Math.sin(Math.min(1, nd.s) * Math.PI)) : 0.6 + 0.4 * nd.fade;
        const size = head * s * nd.k;
        const x = nd.x - size / 2;
        const y = nd.y - size / 2 - hop + bob;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = "rgba(43,22,64,.25)";
        ctx.fillRect(x + 3, y + 4, size, size);
        ctx.fillStyle = "#fff";
        ctx.fillRect(x - 2, y - 2, size + 4, size + 4);
        const im = imgs[nd.i];
        if (im.complete && im.naturalWidth) ctx.drawImage(im, x, y, size, size);
        else {
          ctx.fillStyle = PALETTE[nd.i % PALETTE.length];
          ctx.fillRect(x, y, size, size);
        }
        ctx.globalAlpha = 1;
        if (ptr && nd.on) {
          const d = Math.hypot(ptr.x - nd.x, ptr.y - nd.y);
          if (d < head * 0.8 && (!best || d < best.d)) best = { nd, d };
        }
      }

      // Funken
      for (let k = sparks.length - 1; k >= 0; k--) {
        const p = sparks[k];
        p.life -= dt * 1.2;
        if (p.life <= 0) {
          sparks.splice(k, 1);
          continue;
        }
        p.vy += 80 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        const z = p.star ? 6 : 4;
        if (p.star) {
          ctx.fillRect(p.x - z / 2, p.y - 1, z, 2);
          ctx.fillRect(p.x - 1, p.y - z / 2, 2, z);
        } else ctx.fillRect(p.x - z / 2, p.y - z / 2, z, z);
      }
      ctx.globalAlpha = 1;

      if (now - statsAt > 250) {
        statsAt = now;
        const on = nodes.filter((nd) => nd.on).length;
        let inV = 0;
        for (const m of groups.values()) inV += m.length;
        setStats({ online: on, voice: inV, groups: groups.size });
        if (!L.scrub) setMinute(Math.floor(t));
        if (best) {
          const mates = best.nd.g !== null ? (groups.get(best.nd.g) ?? []).filter((x) => x !== best!.nd).map((x) => data.players[x.i].name) : [];
          setHover({ x: best.nd.x, y: best.nd.y, name: data.players[best.nd.i].name, with: mates });
        } else setHover(null);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [data]);

  const at = data.start + minute * 60_000;

  return (
    <div className="wb">
      <div className="wb__bar">
        <button type="button" className="wb__play" onClick={() => setPlaying(!playing)} aria-pressed={playing}>
          {playing ? "❚❚ Pause" : "▶ Abspielen"}
        </button>
        <Seg label="Tempo" items={SPEEDS} value={speed} onPick={setSpeed} />
        <p className="wb__stats" aria-live="off">
          <b>{stats.online}</b> online · <b>{stats.voice}</b> im Voicechat · <b>{stats.groups}</b> Grüppchen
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
        />
        {hover && (
          <div className="wb__tip" style={{ left: hover.x, top: hover.y }}>
            <b>{hover.name}</b>
            {hover.with.length > 0 && <span>mit {hover.with.join(", ")}</span>}
          </div>
        )}
      </div>
      <label className="wb__time">
        <span>{clock.format(at)} Uhr</span>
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
        <span className="wb__ends">
          <small>6 Uhr</small>
          <small>6 Uhr</small>
        </span>
      </label>
    </div>
  );
}

/** Start um 18 Uhr (Minute 720 ab 6 Uhr): abends ist am meisten los */
function firstMinute(d: WabernData) {
  void d;
  return 720;
}
