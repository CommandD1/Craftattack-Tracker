/**
 * Treffpunkt: der ganze Spieltag wird vorab in kleinen Schritten durchgerechnet. Jeder Kopf kennt dabei die Zukunft:
 * wann er online kommt (er erscheint am Rand), wann er in welche Gruppe wechselt (er geht rechtzeitig los) und wann
 * er offline geht (er läuft vorher nach außen). Gruppen entstehen am Durchschnittsort ihrer Teilnehmer, folgen ihnen
 * langsam und überlappen sich nie. Die Anzeige spielt den Plan nur noch ab.
 *
 * Koordinaten in Einheiten des Kreises: Mitte 0/0, Rand 1.
 */

export type PlanInput = {
  ids: string[];
  online: Record<string, [number, number][]>;
  voice: Record<string, [number, number, number][]>;
  /** Endzustand des Vortags: der Plan beginnt dort, wo der alte aufgehört hat */
  carry?: Carry;
};

/** Zustand am Tagesende je Spieler-ID (Gruppe = deren Blase, damit sie über Mitternacht hinweg stehen bleibt) */
export type Carry = Record<
  string,
  { x: number; y: number; vis: number; size: number; buddy: string | null; grp: { id: number; x: number; y: number; r: number; shown: boolean } | null }
>;

export interface Plan {
  /** Schritte und Spielminuten je Schritt */
  K: number;
  dtm: number;
  n: number;
  /** je Spieler und Schritt (Index p * K + k) */
  x: Float32Array;
  y: Float32Array;
  /** Sichtbarkeit 0…1 (Auftauchen, Verblassen) */
  vis: Float32Array;
  /** Größenfaktor: wer spielt, ist etwas kleiner */
  size: Float32Array;
  /** Spielpartner oder −1 */
  buddy: Int16Array;
  /** sichtbare Gruppe, in der der Kopf sitzt, oder −1 */
  grp: Int16Array;
  /** sichtbare Blasen je Schritt */
  bub: { g: number; x: number; y: number; r: number }[][];
  online: Int16Array;
  inVoice: Int16Array;
  groups: Int16Array;
  /** Endzustand für den nächsten Tag */
  carry: Carry;
}

/** Kopfgröße relativ zum Kreis */
export const H = 0.068;
const DT = 0.5;
/** Gehtempo in Kreisradien je Spielminute */
const V = 0.05;
/** Gruppen folgen ihren Teilnehmern langsamer */
const VG = 0.015;
/** so weit voraus werden kommende Gruppen schon angelegt */
const LEAD = 40;
/** Gruppen bleiben innen, außen ist der Spielring */
const RIN = 1 - 2.6 * H;
const RPLAY = 1 - 0.9 * H;

export const slotR = (k: number) => H * 0.72 * Math.sqrt(k + 0.5);
export const bubbleR = (c: number) => slotR(Math.max(0, c - 1)) + H * 0.8;
const slotPos = (k: number, g: number) => {
  const a = k * 2.399 + g * 1.7;
  return [Math.cos(a) * slotR(k), Math.sin(a) * slotR(k)] as const;
};

/**
 * Man sieht einen Spieler nur, wenn ein Streamer gerade die Voicechat-Anzeige zeigt: Lücken bis 20 Minuten in
 * derselben Gruppe gelten als drin geblieben. Danach bilden kurze Abstecher (unter 8 Minuten) keine Gruppe.
 */
export function cleanVoice(list: [number, number, number][]) {
  const out: [number, number, number][] = [];
  for (const [a, b, g] of [...list].sort((x, y) => x[0] - y[0])) {
    const back = out.findLast((x) => x[2] === g);
    if (back && a - back[1] <= 20 && out.every((x) => x === back || x[1] <= back[1] || x[1] - x[0] < 8)) back[1] = Math.max(back[1], b);
    else out.push([a, b, g]);
  }
  return out.filter(([a, b]) => b - a >= 8);
}

type Group = { x: number; y: number; r: number; shown: boolean; slots: Map<number, number>; vx: number; vy: number };
type Goal = "off" | "member" | "go" | "exit" | "play";

export function makePlan({ ids, online, voice: raw, carry }: PlanInput): Plan {
  const n = ids.length;
  // K Schritte werden geplant; die Daten reichen eine Stunde weiter (KH), damit Abgänge nach Mitternacht vorbereitet sind
  const K = Math.round(1440 / DT) + 1;
  const KH = Math.round(1500 / DT) + 1;
  const idx = (p: number, k: number) => p * KH + k;
  const kOf = (m: number) => Math.max(0, Math.min(KH, Math.ceil(m / DT)));

  // Wer ist wann online, in welcher Gruppe
  const on = new Uint8Array(n * KH);
  const vg = new Int16Array(n * KH).fill(-1);
  let G = 0;
  ids.forEach((id, p) => {
    for (const [a, b] of [...(online[id] ?? []), ...(raw[id] ?? [])]) for (let k = kOf(a); k < kOf(b); k++) on[idx(p, k)] = 1;
    for (const [a, b, g] of cleanVoice(raw[id] ?? [])) {
      G = Math.max(G, g + 1);
      for (let k = kOf(a); k < kOf(b); k++) {
        vg[idx(p, k)] = g;
        on[idx(p, k)] = 1;
      }
    }
  });
  // kurze Offline-Lücken (bis 10 Minuten) füllen: sonst ginge jemand nach außen und käme gleich wieder
  for (let p = 0; p < n; p++) {
    let last = -1;
    for (let k = 0; k < KH; k++)
      if (on[idx(p, k)]) {
        if (last >= 0 && k - last > 1 && (k - last) * DT <= 10) for (let j = last + 1; j < k; j++) on[idx(p, j)] = 1;
        last = k;
      }
  }
  const count = () => {
    const c = new Uint8Array(G * KH);
    for (let p = 0; p < n; p++) for (let k = 0; k < KH; k++) if (vg[idx(p, k)] >= 0) c[vg[idx(p, k)] * KH + k]++;
    return c;
  };
  let cnt = count();

  // Die Texterkennung vergibt eine neue Gruppennummer, sobald jemand dazukommt oder geht. Beginnt eine Gruppe, kurz
  // nachdem eine andere mit größtenteils denselben Leuten endete, ist es für uns dieselbe Blase (gleicher Ort, gleiche Farbe).
  const life = Array.from({ length: G }, () => ({ a: -1, b: -1, who: new Set<number>() }));
  for (let g = 0; g < G; g++)
    for (let k = 0; k < KH; k++)
      if (cnt[g * KH + k] >= 2) {
        if (life[g].a < 0) life[g].a = k;
        life[g].b = k;
      }
  for (let p = 0; p < n; p++)
    for (let k = 0; k < KH; k++) {
      const g = vg[idx(p, k)];
      if (g >= 0 && cnt[g * KH + k] >= 2) life[g].who.add(p);
    }
  const alias = Array.from({ length: G }, (_, g) => g);
  const taken = new Set<number>();
  const order = life.map((l, g) => g).filter((g) => life[g].a >= 0).sort((x, y) => life[x].a - life[y].a);
  for (const g of order) {
    let best = -1;
    let most = 0;
    for (const h of order) {
      if (h === g || taken.has(h) || life[h].a >= life[g].a) continue;
      // h endet höchstens 30 Minuten vor dem Beginn von g und läuft höchstens 2 Minuten parallel
      if (life[h].b < life[g].a - 30 / DT || life[h].b > life[g].a + 2 / DT) continue;
      const both = [...life[g].who].filter((p) => life[h].who.has(p)).length;
      if (both >= 2 && both >= 0.5 * Math.min(life[g].who.size, life[h].who.size) && both > most) {
        most = both;
        best = h;
      }
    }
    if (best >= 0) {
      taken.add(best);
      alias[g] = alias[best];
    }
  }
  for (let i = 0; i < n * KH; i++) if (vg[i] >= 0) vg[i] = alias[vg[i]];
  // Lücken bis 20 Minuten ohne Gruppe zwischen zwei Abschnitten derselben Blase überbrücken
  for (let p = 0; p < n; p++) {
    let last = -1;
    for (let k = 0; k < KH; k++) {
      const g = vg[idx(p, k)];
      if (g < 0) continue;
      if (last >= 0 && k - last > 1 && (k - last) * DT <= 20 && vg[idx(p, last)] === g && on[idx(p, Math.floor((last + k) / 2))])
        for (let j = last + 1; j < k; j++) vg[idx(p, j)] = g;
      last = k;
    }
  }
  cnt = count();
  // Blase gilt als aktiv ab zwei Köpfen; kurze Pausen (bis 30 Minuten) derselben Blase zählen mit, damit sie stehen bleibt
  const act = new Uint8Array(G * KH);
  for (let g = 0; g < G; g++) {
    let last = -1;
    for (let k = 0; k < KH; k++)
      if (cnt[g * KH + k] >= 2) {
        if (last >= 0 && k - last > 1 && (k - last) * DT <= 30) for (let j = last + 1; j < k; j++) act[g * KH + j] = 1;
        act[g * KH + k] = 1;
        last = k;
      }
  }
  // Mitglied einer aktiven Blase
  const mem = new Int16Array(n * KH).fill(-1);
  for (let i = 0; i < n * KH; i++) if (vg[i] >= 0 && act[vg[i] * KH + (i % KH)]) mem[i] = vg[i];

  // Vorausschau, rückwärts berechnet: nächster Gruppenbeginn (Schritt und Gruppe), nächstes Offline
  const nextK = new Int32Array(n * KH).fill(-1);
  const nextG = new Int16Array(n * KH).fill(-1);
  const offK = new Int32Array(n * KH);
  for (let p = 0; p < n; p++) {
    let nk = -1;
    let ng = -1;
    let off = KH;
    for (let k = KH - 1; k >= 0; k--) {
      const i = idx(p, k);
      if (!on[i]) off = k;
      offK[i] = off;
      nextK[i] = nk;
      nextG[i] = ng;
      if (mem[i] >= 0 && (k === 0 || mem[i - 1] !== mem[i])) {
        nk = k;
        ng = mem[i];
      }
    }
  }

  const plan: Plan = {
    K,
    dtm: DT,
    n,
    x: new Float32Array(n * K),
    y: new Float32Array(n * K),
    vis: new Float32Array(n * K),
    size: new Float32Array(n * K),
    buddy: new Int16Array(n * K).fill(-1),
    grp: new Int16Array(n * K).fill(-1),
    bub: [],
    online: new Int16Array(K),
    inVoice: new Int16Array(K),
    groups: new Int16Array(K),
    carry: {},
  };

  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const vis = new Float64Array(n);
  const buddy = new Int16Array(n).fill(-1);
  const goal: Goal[] = Array(n).fill("off");
  const target = new Int16Array(n).fill(-1);
  const wentTo = new Int16Array(n).fill(-1);
  // Tempo je Kopf (Kreisradien je Schritt) für die Trägheit
  const hvx = new Float64Array(n);
  const hvy = new Float64Array(n);
  const groups = new Map<number, Group>();
  const phase = (p: number) => (p * 2.399) % (2 * Math.PI);
  // Größe gleitet (spielen = klein), damit niemand pulsiert
  const size = new Float64Array(n).fill(1);

  // Übergabe vom Vortag: Köpfe stehen, wo sie waren; Blasen, deren Leute über Mitternacht zusammenbleiben, bleiben stehen
  if (carry) {
    const pos = new Map(ids.map((id, p) => [id, p]));
    const taken = new Set<number>();
    ids.forEach((id, p) => {
      const c = carry[id];
      if (!c || !on[idx(p, 0)]) return;
      px[p] = c.x;
      py[p] = c.y;
      vis[p] = c.vis;
      size[p] = c.size;
      const b = c.buddy ? pos.get(c.buddy) : undefined;
      if (b !== undefined && carry[ids[b]]?.buddy === id) buddy[p] = b;
      const g = mem[idx(p, 0)];
      if (c.grp && g >= 0 && !groups.has(g) && !taken.has(c.grp.id)) {
        taken.add(c.grp.id);
        groups.set(g, { x: c.grp.x, y: c.grp.y, r: c.grp.r, shown: c.grp.shown, slots: new Map(), vx: 0, vy: 0 });
      }
    });
  }

  // Neue Gruppe am Durchschnittsort ihrer Teilnehmer (schon sichtbare zählen, sonst ihr Einstiegspunkt am Rand)
  const spawnGroup = (g: number, k: number) => {
    let sx = 0;
    let sy = 0;
    let c = 0;
    for (let p = 0; p < n; p++) {
      const i = idx(p, k);
      const joins = mem[i] === g || (nextG[i] === g && (nextK[i] - k) * DT <= LEAD);
      if (!joins || !on[i]) continue;
      if (vis[p] > 0) {
        sx += px[p];
        sy += py[p];
      } else {
        sx += Math.cos(phase(p)) * RIN;
        sy += Math.sin(phase(p)) * RIN;
      }
      c++;
    }
    const gr: Group = { x: c ? sx / c : 0, y: c ? sy / c : 0, r: bubbleR(2), shown: false, slots: new Map(), vx: 0, vy: 0 };
    groups.set(g, gr);
    return gr;
  };

  for (let k = 0; k < K; k++) {
    // 1. Ziele
    for (let p = 0; p < n; p++) {
      const i = idx(p, k);
      target[p] = -1;
      if (!on[i]) {
        goal[p] = "off";
        continue;
      }
      const d0 = Math.hypot(px[p], py[p]);
      const offIn = offK[i] < KH ? (offK[i] - k) * DT : Infinity;
      if (vis[p] > 0 && offIn <= (1 - d0) / V + 1.5) {
        goal[p] = "exit";
        continue;
      }
      let go = false;
      const gj = nextG[i];
      if (gj >= 0 && gj !== mem[i] && (nextK[i] - k) * DT <= LEAD) {
        const gr = groups.get(gj) ?? spawnGroup(gj, k);
        const d = vis[p] > 0 ? Math.hypot(gr.x - px[p], gr.y - py[p]) : 1;
        // einmal losgegangen, bleibt es dabei (sonst kippt der Kopf zwischen Gehen und Spielen hin und her)
        go = wentTo[p] === gj || (nextK[i] - k) * DT <= (d / V) * 1.3 + 1.5;
        if (go) target[p] = gj;
      }
      wentTo[p] = go ? gj : -1;
      if (go) goal[p] = "go";
      else if (mem[i] >= 0) {
        goal[p] = "member";
        target[p] = mem[i];
      } else goal[p] = "play";
    }

    // 2. Gruppen: anlegen, Plätze vergeben, zum Durchschnitt der Teilnehmer ziehen
    const gStart = new Map([...groups].map(([g, gr]) => [g, [gr.x, gr.y] as const]));
    for (let p = 0; p < n; p++) if (goal[p] === "member" && !groups.has(target[p])) spawnGroup(target[p], k);
    for (const [g, gr] of groups) {
      const active = act[g * KH + k] === 1;
      let sx = 0;
      let sy = 0;
      let c = 0;
      let members = 0;
      for (let p = 0; p < n; p++) {
        if (target[p] !== g || vis[p] <= 0) continue;
        sx += px[p];
        sy += py[p];
        c++;
        if (goal[p] === "member") members++;
      }
      for (const q of gr.slots.keys()) if (!(target[q] === g && goal[q] === "member")) gr.slots.delete(q);
      for (let p = 0; p < n; p++)
        if (target[p] === g && goal[p] === "member" && !gr.slots.has(p)) {
          const used = new Set(gr.slots.values());
          let s = 0;
          while (used.has(s)) s++;
          gr.slots.set(p, s);
        }
      if (!active && c === 0) {
        groups.delete(g);
        continue;
      }
      // Wer schon in der Blase sitzt, zieht kaum: Ziel ist der Schnitt aller, die herein wollen, plus die Blase selbst
      if (c > members) {
        const tx = (sx + gr.x * members * 2) / (c + members * 2);
        const ty = (sy + gr.y * members * 2) / (c + members * 2);
        const d = Math.hypot(tx - gr.x, ty - gr.y);
        const step = Math.min(d, VG * DT);
        if (d > 1e-6) {
          gr.x += ((tx - gr.x) / d) * step;
          gr.y += ((ty - gr.y) / d) * step;
        }
      }
      const want = bubbleR(Math.max(2, gr.slots.size ? Math.max(...gr.slots.values()) + 1 : 2));
      // Wachsen und Schrumpfen langsam, damit Nachbarn sanft Platz machen
      gr.r += Math.max(-0.004, Math.min(0.004, want - gr.r));
      if (!active) gr.shown = false;
    }
    // nie überlappen: früh und sanft Abstand halten (Wunschabstand mit großem Polster, langsam), hart geschoben wird
    // nur, wenn sich zwei Blasen sonst wirklich berühren würden; sichtbare Blasen weichen weniger als geplante
    const list = [...groups.values()];
    for (let it = 0; it < 6; it++) {
      for (let a = 0; a < list.length; a++)
        for (let b = a + 1; b < list.length; b++) {
          const A = list[a];
          const B = list[b];
          const dx = B.x - A.x;
          const dy = B.y - A.y;
          const d = Math.hypot(dx, dy) || 1e-6;
          const hard = A.r + B.r + H * 0.2;
          const soft = A.r + B.r + H * 1.2;
          if (d >= soft) continue;
          const wa = A.shown && !B.shown ? 0.2 : !A.shown && B.shown ? 0.8 : 0.5;
          const o = Math.max(hard - d, it === 0 ? Math.min(soft - d, VG * DT * 1.5) : 0);
          if (o <= 0) continue;
          A.x -= (dx / d) * o * wa;
          A.y -= (dy / d) * o * wa;
          B.x += (dx / d) * o * (1 - wa);
          B.y += (dy / d) * o * (1 - wa);
        }
      for (const A of list) {
        const d = Math.hypot(A.x, A.y);
        const max = Math.max(0, RIN - A.r);
        if (d > max) {
          A.x *= max / d;
          A.y *= max / d;
        }
      }
    }

    // Trägheit: Blasen ändern ihr Tempo nur allmählich; danach nur noch harte Berührungen auflösen
    for (const [g, gr] of groups) {
      const st = gStart.get(g);
      if (!st) continue;
      const A = VG * DT * 0.25;
      const ax = gr.x - st[0] - gr.vx;
      const ay = gr.y - st[1] - gr.vy;
      const a = Math.hypot(ax, ay);
      const f = a > A ? A / a : 1;
      gr.vx += ax * f;
      gr.vy += ay * f;
      gr.x = st[0] + gr.vx;
      gr.y = st[1] + gr.vy;
    }
    for (let it = 0; it < 4; it++)
      for (let a = 0; a < list.length; a++)
        for (let b = a + 1; b < list.length; b++) {
          const A = list[a];
          const B = list[b];
          const dx = B.x - A.x;
          const dy = B.y - A.y;
          const d = Math.hypot(dx, dy) || 1e-6;
          const o = A.r + B.r + H * 0.2 - d;
          if (o <= 0) continue;
          const wa = A.shown && !B.shown ? 0.2 : !A.shown && B.shown ? 0.8 : 0.5;
          A.x -= (dx / d) * o * wa;
          A.y -= (dy / d) * o * wa;
          B.x += (dx / d) * o * (1 - wa);
          B.y += (dy / d) * o * (1 - wa);
        }

    // 3. Köpfe bewegen
    const ox = Float64Array.from(px);
    const oy = Float64Array.from(py);
    for (let p = 0; p < n; p++) {
      const gl = goal[p];
      if (gl === "off") {
        if (vis[p] > 0) {
          // weg: weiter nach außen und verblassen
          const d = Math.hypot(px[p], py[p]) || 1;
          px[p] += (px[p] / d) * V * DT;
          py[p] += (py[p] / d) * V * DT;
          vis[p] = Math.max(0, vis[p] - DT / 2.5);
        }
        buddy[p] = -1;
        continue;
      }
      if (vis[p] <= 0) {
        // Auftauchen am Rand: in Richtung der eigenen Gruppe, sonst dort, wo auf dem Ring Platz ist
        const gr = target[p] >= 0 ? groups.get(target[p]) : undefined;
        let a = phase(p);
        if (gr && Math.hypot(gr.x, gr.y) > 0.05) a = Math.atan2(gr.y, gr.x);
        else {
          let best = -1;
          for (let j = 0; j < 36; j++) {
            const aa = phase(p) + (j * Math.PI) / 18;
            let m = Infinity;
            for (let q = 0; q < n; q++) if (q !== p && vis[q] > 0) m = Math.min(m, Math.hypot(px[q] - Math.cos(aa), py[q] - Math.sin(aa)));
            if (m > best + 0.02) {
              best = m;
              a = aa;
            }
          }
        }
        px[p] = Math.cos(a);
        py[p] = Math.sin(a);
        vis[p] = 0.001;
      }
      vis[p] = Math.min(1, vis[p] + DT / 1.5);
      let tx = px[p];
      let ty = py[p];
      let v = V;
      const gr = target[p] >= 0 ? groups.get(target[p]) : undefined;
      if (gl === "member" && gr) {
        const s = gr.slots.get(p) ?? 0;
        const [ox, oy] = slotPos(s, target[p]);
        tx = gr.x + ox;
        ty = gr.y + oy;
        v = V * 1.2;
      } else if (gl === "go" && gr) {
        tx = gr.x;
        ty = gr.y;
      } else if (gl === "exit") {
        const d = Math.hypot(px[p], py[p]) || 1;
        tx = (px[p] / d) * 1.1;
        ty = (py[p] / d) * 1.1;
        // so schnell, dass der Rand vor dem Offline-Gehen erreicht ist (höchstens doppeltes Gehtempo)
        const left = (offK[idx(p, k)] - k) * DT;
        v = Math.min(V * 2, Math.max(V, (1.05 - d) / Math.max(0.5, left - 1)));
      } else {
        // frei: gemächlich auf dem äußeren Ring umherschlendern, mal hin, mal zurück, mal etwas weiter innen;
        // Spielpartner teilen sich die Laune und laufen nebeneinander
        const seed = buddy[p] >= 0 ? Math.min(p, buddy[p]) : p;
        const t = k * DT;
        const w = Math.sin(t * 0.05 + seed * 1.3) + 0.6 * Math.sin(t * 0.023 + seed * 2.1);
        const a = Math.atan2(py[p], px[p]) + 0.03 * w;
        const rr = RPLAY - H * 0.8 * (0.5 + 0.5 * Math.sin(t * 0.04 + seed * 0.7));
        tx = Math.cos(a) * rr;
        ty = Math.sin(a) * rr;
        v = V * 0.3 * Math.min(1, Math.abs(w) * 1.5 + 0.3);
      }
      let dx = tx - px[p];
      let dy = ty - py[p];
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        // auf längeren Wegen ein leichter Bogen
        if (gl === "go") {
          const bend = Math.sin(phase(p) * 3) * 0.5 * Math.min(1, d / 0.4);
          const c = Math.cos(bend);
          const s = Math.sin(bend);
          [dx, dy] = [dx * c - dy * s, dx * s + dy * c];
        }
        const step = Math.min(d * 0.6, v * DT);
        px[p] += (dx / d) * step;
        py[p] += (dy / d) * step;
      }
      if (gl !== "member") {
        // um fremde Blasen herum
        for (const [g, o] of groups) {
          if (g === target[p] || g === mem[idx(p, k)] || !(o.shown || act[g * KH + k])) continue;
          const ex = px[p] - o.x;
          const ey = py[p] - o.y;
          const e = Math.hypot(ex, ey) || 1e-6;
          // sanft hinausschieben, nur wer schon im Rand steckt, wird direkt herausgesetzt
          const min = o.r + H * 0.7;
          const hard = o.r + H * 0.15;
          if (e < min) {
            const to = Math.max(hard, Math.min(min, e + V * DT * 0.8));
            px[p] = o.x + (ex / e) * to;
            py[p] = o.y + (ey / e) * to;
          }
        }
        if (gl !== "exit") {
          const r = Math.hypot(px[p], py[p]);
          if (r > 1) {
            px[p] /= r;
            py[p] /= r;
          }
        }
      }
    }
    // Abstand zwischen allen, die nicht in einer Blase sitzen
    for (let it = 0; it < 2; it++)
      for (let a = 0; a < n; a++) {
        if (goal[a] === "off" || goal[a] === "member") continue;
        for (let b = a + 1; b < n; b++) {
          if (goal[b] === "off" || goal[b] === "member") continue;
          const dx = px[b] - px[a];
          const dy = py[b] - py[a];
          const d = Math.hypot(dx, dy) || 1e-6;
          const min = H * 1.2;
          if (d >= min) continue;
          // nur ein Teil je Schritt: Köpfe weichen einander langsam aus
          const o = Math.min((min - d) / 2, V * DT * 0.3);
          px[a] -= (dx / d) * o;
          py[a] -= (dy / d) * o;
          px[b] += (dx / d) * o;
          py[b] += (dy / d) * o;
        }
      }
    // Trägheit: niemand springt oder ruckt; das Tempo ändert sich nur allmählich, höchstens doppeltes Gehtempo
    for (let p = 0; p < n; p++) {
      if (goal[p] === "off" || vis[p] <= DT / 1.5 + 0.002) {
        hvx[p] = 0;
        hvy[p] = 0;
        continue;
      }
      const A = V * DT * 0.3;
      let ax = px[p] - ox[p] - hvx[p];
      let ay = py[p] - oy[p] - hvy[p];
      const a = Math.hypot(ax, ay);
      if (a > A) {
        ax *= A / a;
        ay *= A / a;
      }
      hvx[p] += ax;
      hvy[p] += ay;
      const d = Math.hypot(hvx[p], hvy[p]);
      const max = V * 2 * DT;
      if (d > max) {
        hvx[p] *= max / d;
        hvy[p] *= max / d;
      }
      px[p] = ox[p] + hvx[p];
      py[p] = oy[p] + hvy[p];
    }
    // Spielpartner auf dem Ring
    for (let p = 0; p < n; p++) {
      const b = buddy[p];
      if (b >= 0 && (goal[p] !== "play" || goal[b] !== "play" || Math.hypot(px[b] - px[p], py[b] - py[p]) > H * 5)) {
        if (buddy[b] === p) buddy[b] = -1;
        buddy[p] = -1;
      }
    }
    for (let p = 0; p < n; p++) {
      if (goal[p] !== "play" || buddy[p] >= 0 || Math.hypot(px[p], py[p]) < RIN) continue;
      let best = -1;
      let bd = H * 3;
      for (let q = 0; q < n; q++)
        if (q !== p && goal[q] === "play" && buddy[q] < 0) {
          const d = Math.hypot(px[q] - px[p], py[q] - py[p]);
          if (d < bd) {
            bd = d;
            best = q;
          }
        }
      if (best >= 0) {
        buddy[p] = best;
        buddy[best] = p;
      }
    }
    // Blase erscheint, wenn zwei Mitglieder angekommen sind
    for (const [g, gr] of groups) {
      if (gr.shown || !act[g * KH + k]) continue;
      let here = 0;
      for (const p of gr.slots.keys()) if (Math.hypot(px[p] - gr.x, py[p] - gr.y) < gr.r + H * 0.3) here++;
      if (here >= 2) gr.shown = true;
    }

    // 4. festhalten
    let onl = 0;
    let inV = 0;
    for (let p = 0; p < n; p++) {
      const i = p * K + k;
      // klein nur, wer länger spielt; wer gleich wieder in eine Gruppe geht oder hinausläuft, behält seine Größe
      const soon = nextK[idx(p, k)] >= 0 && (nextK[idx(p, k)] - k) * DT <= 10;
      const want = goal[p] === "exit" ? size[p] : goal[p] === "play" && !soon ? 0.8 : 1;
      size[p] += Math.max(-DT / 2, Math.min(DT / 2, want - size[p]));
      plan.x[i] = px[p];
      plan.y[i] = py[p];
      plan.vis[i] = vis[p];
      plan.size[i] = size[p];
      plan.buddy[i] = buddy[p];
      const gr = goal[p] === "member" ? groups.get(target[p]) : undefined;
      plan.grp[i] = gr?.shown ? target[p] : -1;
      if (on[idx(p, k)]) onl++;
      if (mem[idx(p, k)] >= 0) inV++;
    }
    const bub: Plan["bub"][number] = [];
    let active = 0;
    for (const [g, gr] of groups) {
      if (act[g * KH + k]) active++;
      if (gr.shown) bub.push({ g, x: gr.x, y: gr.y, r: gr.r });
    }
    plan.bub.push(bub);
    plan.online[k] = onl;
    plan.inVoice[k] = inV;
    plan.groups[k] = active;
  }
  ids.forEach((id, p) => {
    if (vis[p] <= 0) return;
    const g = goal[p] === "member" ? target[p] : -1;
    const gr = g >= 0 ? groups.get(g) : undefined;
    plan.carry[id] = {
      x: px[p],
      y: py[p],
      vis: vis[p],
      size: size[p],
      buddy: buddy[p] >= 0 ? ids[buddy[p]] : null,
      grp: gr ? { id: g, x: gr.x, y: gr.y, r: gr.r, shown: gr.shown } : null,
    };
  });
  return plan;
}
