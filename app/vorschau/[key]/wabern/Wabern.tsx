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
  { key: "5", label: "Gemütlich" },
  { key: "20", label: "Normal" },
  { key: "60", label: "Turbo" },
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
  /** Größe 0…1 (Auftauchen/Verschwinden) */
  s: number;
  on: boolean;
  g: number | null;
  phase: number;
  /** Zeitpunkt (s) des letzten Gruppenwechsels: kleiner Hüpfer */
  hop: number;
};
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: string; star: boolean };

const clock = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayFmt = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" });

const inside = (list: [number, number, ...number[]][] | undefined, t: number) => list?.find(([a, b]) => t >= a && t < b);

export function Wabern({ data }: { data: WabernData }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>("20");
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
    const n = data.players.length;
    const imgs = data.players.map((p) => {
      const im = new Image();
      im.src = headUrl(p.uuid ?? undefined, 32, p.id);
      return im;
    });
    const nodes: Node[] = data.players.map((_, i) => ({ i, x: 0, y: 0, vx: 0, vy: 0, s: 0, on: false, g: null, phase: (i * 2.399) % (2 * Math.PI), hop: -9 }));
    const sparks: Spark[] = [];
    const bubbles = new Map<number, { x: number; y: number; r: number; s: number }>();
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

    const css = getComputedStyle(document.body);
    const fontDisplay = css.getPropertyValue("--font-display").trim() || "monospace";
    const fontBody = css.getPropertyValue("--font-body").trim() || "sans-serif";
    let last = performance.now();
    let statsAt = 0;
    let raf = 0;
    const burst = (x: number, y: number, color: string, k: number, star: boolean) => {
      if (reduce) return;
      for (let j = 0; j < k; j++) {
        const a = Math.random() * 2 * Math.PI;
        const v = 40 + Math.random() * 90;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 1, color, star });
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
      const head = Math.max(22, Math.min(34, Math.min(W, H) / 22));
      const cx = W / 2;
      const cy = H / 2;
      const R = Math.min(W, H) / 2 - head * 1.3;

      // Wer ist online, wer in welcher Gruppe
      for (const nd of nodes) {
        const id = data.players[nd.i].id;
        const v = inside(data.voice[id], t);
        const on = !!v || !!inside(data.online[id], t);
        const g = v ? v[2] : null;
        if (on && !nd.on && nd.s < 0.05) {
          nd.s = 0;
          nd.hop = sec;
        }
        if (g !== nd.g && on) nd.hop = sec;
        nd.on = on;
        nd.g = on ? g : null;
      }
      // Gruppen mit mindestens zwei Anwesenden; Einzelne in einer „Gruppe“ bleiben auf dem Kreis
      const groups = new Map<number, Node[]>();
      for (const nd of nodes) if (nd.on && nd.g !== null) (groups.get(nd.g) ?? groups.set(nd.g, []).get(nd.g)!).push(nd);
      for (const [g, m] of groups) if (m.length < 2) groups.delete(g);
      // Plätze auf dem Kreis: jede Gruppe bekommt einen zusammenhängenden Bogen (so groß wie ihre Blase), Einzelne je
      // einen Platz; Reihenfolge fest nach dem ersten Mitglied, damit nichts wild umspringt
      const grouped = new Set<Node>();
      for (const m of groups.values()) for (const nd of m) grouped.add(nd);
      type Item = { first: number; len: number; g: number | null; nd?: Node; r: number };
      const items: Item[] = [];
      for (const [g, m] of groups) {
        const r = head * (0.55 + 0.42 * Math.sqrt(m.length));
        items.push({ first: Math.min(...m.map((x) => x.i)), len: 2 * r + head * 0.9, g, r });
      }
      for (const nd of nodes) if (nd.on && !grouped.has(nd)) items.push({ first: nd.i, len: head * 1.3, g: null, nd, r: 0 });
      items.sort((a, b) => a.first - b.first);
      const total = items.reduce((x, it) => x + it.len, 0);
      const scale = (2 * Math.PI) / Math.max(1, total);
      const angle = new Map<Node, number>();
      const centers = new Map<number, { x: number; y: number; r: number }>();
      let acc = -Math.PI / 2;
      for (const it of items) {
        const mid = acc + (it.len * scale) / 2;
        acc += it.len * scale;
        if (it.nd) angle.set(it.nd, mid);
        else {
          const depth = Math.max(R * 0.5, R - it.r * 0.85);
          centers.set(it.g!, { x: cx + Math.cos(mid) * depth + Math.sin(sec * 0.4 + it.g!) * 5, y: cy + Math.sin(mid) * depth + Math.cos(sec * 0.33 + it.g!) * 5, r: it.r });
          for (const nd of groups.get(it.g!)!) angle.set(nd, mid);
        }
      }
      // Blasen gleiten weich zu ihrem Platz und wachsen beim Entstehen
      for (const [g, c] of centers) {
        const b = bubbles.get(g);
        if (!b) bubbles.set(g, { x: c.x, y: c.y, r: c.r, s: 0 });
        else {
          b.x += (c.x - b.x) * Math.min(1, dt * 3);
          b.y += (c.y - b.y) * Math.min(1, dt * 3);
          b.r += (c.r - b.r) * Math.min(1, dt * 3);
        }
      }
      for (const [g, b] of bubbles) {
        b.s += ((centers.has(g) ? 1 : 0) - b.s) * Math.min(1, dt * 4);
        if (!centers.has(g) && b.s < 0.02) bubbles.delete(g);
      }

      // Bewegung: Feder zum Ziel, Dämpfung, Wabern, Abstand halten
      for (const nd of nodes) {
        const a = angle.get(nd);
        let tx: number;
        let ty: number;
        const c = nd.g !== null && centers.has(nd.g) ? bubbles.get(nd.g) : undefined;
        if (c) {
          const m = groups.get(nd.g!)!;
          const k = m.indexOf(nd);
          const ga = k * 2.399 + sec * 0.25;
          const rr = m.length === 1 ? 0 : head * 0.62 * Math.sqrt(k + 0.6);
          tx = c.x + Math.cos(ga) * rr;
          ty = c.y + Math.sin(ga) * rr;
        } else if (a !== undefined) {
          const wob = reduce ? 0 : Math.sin(sec * 1.1 + nd.phase) * head * 0.18;
          tx = cx + Math.cos(a) * (R + wob);
          ty = cy + Math.sin(a) * (R + wob);
        } else {
          // Weg: nach außen treiben
          const d = Math.hypot(nd.x - cx, nd.y - cy) || 1;
          tx = nd.x + ((nd.x - cx) / d) * 40;
          ty = nd.y + ((nd.y - cy) / d) * 40;
        }
        if (nd.on && nd.s === 0 && a !== undefined) {
          // Auftauchen direkt auf dem eigenen Platz, mit Konfetti
          nd.x = tx;
          nd.y = ty;
          nd.vx = nd.vy = 0;
          burst(tx, ty, PALETTE[nd.i % PALETTE.length], 10, false);
        }
        const k = c ? 18 : 10;
        nd.vx += ((tx - nd.x) * k - nd.vx * 5.5) * dt;
        nd.vy += ((ty - nd.y) * k - nd.vy * 5.5) * dt;
        if (!reduce) {
          nd.vx += Math.sin(sec * 0.9 + nd.phase * 3) * 8 * dt;
          nd.vy += Math.cos(sec * 0.8 + nd.phase * 2) * 8 * dt;
        }
        // Auftauchen mit Überschwingen, Verschwinden schrumpfend
        const goal = nd.on ? 1 : 0;
        nd.s += (goal - nd.s) * Math.min(1, dt * (nd.on ? 7 : 4));
        if (!nd.on && nd.s < 0.02) nd.s = 0;
      }
      for (let a = 0; a < n; a++) {
        const A = nodes[a];
        if (A.s < 0.1) continue;
        for (let b = a + 1; b < n; b++) {
          const B = nodes[b];
          if (B.s < 0.1) continue;
          const dx = B.x - A.x;
          const dy = B.y - A.y;
          const d = Math.hypot(dx, dy) || 0.01;
          const min = head * 0.98;
          if (d < min) {
            const f = ((min - d) / d) * 14;
            A.vx -= dx * f * dt;
            A.vy -= dy * f * dt;
            B.vx += dx * f * dt;
            B.vy += dy * f * dt;
          }
        }
      }
      for (const nd of nodes) {
        nd.x += nd.vx * dt;
        nd.y += nd.vy * dt;
      }
      // Neue Gruppe gebildet: Sternchen
      for (const [g, m] of groups) {
        const fresh = m.filter((nd) => sec - nd.hop < 0.02);
        const c = centers.get(g)!;
        if (fresh.length) burst(c.x, c.y, PALETTE[(data.colors[g] ?? g) % PALETTE.length], 6, true);
      }

      // Zeichnen
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      // Kreis, auf dem die Köpfe sitzen
      ctx.save();
      ctx.setLineDash([2, 10]);
      ctx.lineCap = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(255,255,255,.55)";
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.restore();
      // Uhr in der Mitte
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(43,22,64,.85)";
      ctx.font = `${Math.round(Math.min(W, H) / 9)}px ${fontDisplay}`;
      const at = data.start + t * 60_000;
      ctx.fillText(clock.format(at), cx, cy + Math.min(W, H) / 30);
      ctx.font = `${Math.round(Math.max(12, Math.min(W, H) / 40))}px ${fontBody}`;
      ctx.fillStyle = "rgba(43,22,64,.6)";
      ctx.fillText(dayFmt.format(at), cx, cy + Math.min(W, H) / 30 + Math.max(18, Math.min(W, H) / 22));

      // Blasen der Gruppen (wabernder Rand)
      for (const [g, bb] of bubbles) {
        const mx = bb.x;
        const my = bb.y;
        const r = (bb.r + head * 0.45) * (0.3 + 0.7 * bb.s);
        ctx.globalAlpha = Math.min(1, bb.s * 1.2);
        const col = PALETTE[(data.colors[g] ?? g) % PALETTE.length];
        ctx.beginPath();
        for (let k = 0; k <= 48; k++) {
          const a = (k / 48) * 2 * Math.PI;
          const rr = r * (1 + (reduce ? 0 : 0.06 * Math.sin(a * 3 + sec * 2 + g) + 0.04 * Math.sin(a * 5 - sec * 1.3)));
          const x = mx + Math.cos(a) * rr;
          const y = my + Math.sin(a) * rr;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = col + "99";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = col;
        ctx.stroke();
        // kleine Schallwellen über der Blase
        if (!reduce) {
          const ph = (sec * 0.8 + g * 0.37) % 1;
          ctx.beginPath();
          ctx.arc(mx, my, r + 4 + ph * head * 0.8, 0, 2 * Math.PI);
          ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - ph)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Köpfe
      ctx.imageSmoothingEnabled = false;
      let best: { nd: Node; d: number } | null = null;
      const ptr = pointer.current;
      for (const nd of nodes) {
        if (nd.s <= 0) continue;
        const hopT = sec - nd.hop;
        const hop = !reduce && hopT < 0.6 ? Math.sin((hopT / 0.6) * Math.PI) * head * 0.35 : 0;
        const bob = reduce ? 0 : Math.sin(sec * 2.2 + nd.phase) * 1.5;
        // Überschwingen beim Auftauchen
        const s = nd.on ? nd.s * (1 + 0.25 * Math.sin(Math.min(1, nd.s) * Math.PI)) : nd.s;
        const size = head * s;
        const x = nd.x - size / 2;
        const y = nd.y - size / 2 - hop + bob;
        ctx.globalAlpha = Math.min(1, nd.s * 1.4);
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
        if (ptr) {
          const d = Math.hypot(ptr.x - nd.x, ptr.y - nd.y);
          if (d < head * 0.8 && (!best || d < best.d)) best = { nd, d };
        }
      }

      // Funken
      for (let k = sparks.length - 1; k >= 0; k--) {
        const p = sparks[k];
        p.life -= dt * 1.4;
        if (p.life <= 0) {
          sparks.splice(k, 1);
          continue;
        }
        p.vy += 120 * dt;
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
