import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";

/**
 * Zuschauer-Gezeiten (/vorschau/<key>/gezeiten): Zuschauer aller CraftAttack-Streams über die Staffel. Gezählt wird nur,
 * wer auf dem Server UND live war (player_history: online, viewers); erst je 5 Minuten gemittelt (der Tracker misst
 * jeden Spieler etwa alle 5 Minuten). Einzelne fehlende 5-Minuten-Werte (Messung knapp daneben) werden aus den Nachbarn
 * ergänzt, sonst zeigte jede Schicht Zacken bis auf null.
 *
 * Jede Stream-Sitzung ist eine eigene Schicht (5-Minuten-Werte mit Zuschauern, Lücken bis GAP Werte gehören dazu; nach
 * einem ausgehenden Raid beginnt eine neue). Damit ein Raid als Übergang von Schicht zu Schicht gezeichnet werden kann,
 * müssen Raider und Ziel in dem Moment aneinandergrenzen – dazwischen darf nur liegen, was gerade nicht live ist.
 * Anordnung als Wald: jede Sitzung hängt an der Sitzung, die sie geraidet hat; die Raider eines Ziels liegen der Zeit
 * nach von innen nach außen, auf der Seite, auf der dazwischen gerade niemand live ist (beide Seiten frei: die mit
 * weniger Gewicht). Unmöglich ist das nur bei mehr als zwei Raids in derselben Stunde ins selbe Ziel (`blocked`).
 */
/** Abtastung: 5 Minuten */
export const SLOT_MS = 5 * 60_000;
/** Lücke bis 30 Minuten: dieselbe Sitzung */
const GAP = 6;
/** Raid-Zeit und Sitzungsende/-anfang dürfen so viele Werte auseinanderliegen */
const SLACK = 3;

export interface TidePiece {
  /** Spieler-ID */
  p: string;
  /** erster 5-Minuten-Wert (Index ab `start`) */
  a: number;
  /** Zuschauer je 5 Minuten ab `a` */
  v: number[];
}
export interface Tides {
  /** Beginn des ersten 5-Minuten-Werts (ms) */
  start: number;
  /** Länge eines Werts (ms) und Anzahl Werte */
  slot: number;
  slots: number;
  /** Sitzungen in Zeichenreihenfolge (unten → oben) */
  pieces: TidePiece[];
  /** Zuschauerstunden je Spieler */
  totals: Record<string, number>;
  /** [Zeit ms, Sitzung Raider, Sitzung Ziel, Zuschauer]; nur Raids, bei denen beide auf dem Server live waren */
  raids: [number, number, number, number][];
  /** Raids, die sich nicht anliegend legen ließen */
  blocked: number;
  /** Raids zwischen Spielern insgesamt (auch außerhalb des Servers) */
  allRaids: number;
}

const swr = createSwrCache("preview/viewerTides", { maxEntries: 1, idleMs: 2 * 3600_000 });

export function getViewerTides(): Promise<Tides | null> {
  return swr("tides5", 30 * 60_000, async () => {
    const db = await getDb();
    const [rows, raidRows] = await Promise.all([
      db.query<{ player: string; h: number; v: number }>(
        `SELECT player, floor(extract(epoch FROM at) / 300)::int AS h, avg(viewers) AS v FROM player_history
          WHERE online AND viewers IS NOT NULL GROUP BY 1, 2`,
      ),
      db.query<{ at: Date; player: string; value: number | null; target: string }>(
        `SELECT at, player, value, meta->>'raidTargetPlayerId' AS target FROM events
          WHERE type = 'raid' AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL AND meta->>'raidTargetPlayerId' <> player ORDER BY at`,
      ),
    ]);
    if (!rows.rows.length) return null;
    // ohne Spread: über 100.000 Zeilen sprengen den Aufrufstapel
    let h0 = Infinity, h1 = -Infinity;
    for (const r of rows.rows) [h0, h1] = [Math.min(h0, r.h), Math.max(h1, r.h)];
    const slots = h1 - h0 + 1;
    const start = h0 * SLOT_MS;
    const per = new Map<string, Map<number, number>>();
    for (const r of rows.rows) {
      const v = Math.round(Number(r.v));
      if (v > 0) (per.get(r.player) ?? per.set(r.player, new Map()).get(r.player)!).set(r.h - h0, v);
    }
    // einzelne Lücken (ein oder zwei Werte) aus den Nachbarn füllen
    for (const m of per.values()) {
      const add: [number, number][] = [];
      for (const [h, v] of m) {
        if (m.has(h + 1)) continue;
        for (const d of [2, 3]) {
          const w = m.get(h + d);
          if (w === undefined) continue;
          for (let k = 1; k < d; k++) add.push([h + k, Math.round(v + ((w - v) * k) / d)]);
          break;
        }
      }
      for (const [h, v] of add) m.set(h, v);
    }
    const raids = raidRows.rows.map((r) => ({ h: Math.floor((r.at.getTime() - start) / SLOT_MS), t: r.at.getTime(), from: r.player, to: r.target, v: r.value ?? 0 }));
    const raidOut = new Map<string, Set<number>>();
    for (const r of raids) (raidOut.get(r.from) ?? raidOut.set(r.from, new Set()).get(r.from)!).add(r.h);

    // Sitzungen: zusammenhängende Stunden, nach einem ausgehenden Raid neu
    type Piece = { p: string; a: number; b: number };
    const pieces: Piece[] = [];
    const totals: Record<string, number> = {};
    for (const [p, m] of per) {
      const hs = [...m.keys()].sort((x, y) => x - y);
      totals[p] = Math.round([...m.values()].reduce((x, y) => x + y, 0) / 12);
      const out = raidOut.get(p) ?? new Set<number>();
      let a = hs[0], b = hs[0];
      for (const h of hs.slice(1)) {
        if (h - b <= GAP && ![...out].some((r) => r >= b && r < h)) b = h;
        else {
          pieces.push({ p, a, b });
          a = b = h;
        }
      }
      pieces.push({ p, a, b });
    }
    const of = new Map<string, number[]>();
    pieces.forEach((x, i) => (of.get(x.p) ?? of.set(x.p, []).get(x.p)!).push(i));
    const val = (i: number, h: number) => (h >= pieces[i].a && h <= pieces[i].b ? (per.get(pieces[i].p)!.get(h) ?? 0) : 0);

    // Raids den Sitzungen zuordnen (Raider: endet gerade oder kurz davor; Ziel: läuft oder beginnt gleich)
    const mapped: { h: number; t: number; a: number; b: number; v: number }[] = [];
    for (const r of raids) {
      const a = (of.get(r.from) ?? []).find((i) => pieces[i].a <= r.h && r.h <= pieces[i].b + SLACK);
      const b = (of.get(r.to) ?? []).find((i) => pieces[i].a - SLACK <= r.h && r.h <= pieces[i].b);
      if (a !== undefined && b !== undefined && a !== b) mapped.push({ h: r.h, t: r.t, a, b, v: r.v });
    }
    // Wald: je Sitzung der erste ausgehende Raid (ohne Kreis)
    const parent = new Map<number, number>();
    const inc = new Map<number, { h: number; a: number }[]>();
    for (const r of [...mapped].sort((x, y) => x.h - y.h)) {
      if (parent.has(r.a)) continue;
      let x: number | undefined = r.b, cyc = false;
      while (x !== undefined) {
        if (x === r.a) {
          cyc = true;
          break;
        }
        x = parent.get(x);
      }
      if (cyc) continue;
      parent.set(r.a, r.b);
      (inc.get(r.b) ?? inc.set(r.b, []).get(r.b)!).push({ h: r.h, a: r.a });
    }
    const weight = (list: number[]) => list.reduce((s, i) => s + (pieces[i].b - pieces[i].a + 1), 0);
    const live = (list: number[], h: number) => list.reduce((n, i) => n + (val(i, h) > 0 ? 1 : 0), 0);
    // Block einer Sitzung: [links außen … links innen, Sitzung, rechts innen … rechts außen]
    const block = (b: number): number[] => {
      const left: number[] = [], right: number[] = []; // jeweils von innen nach außen
      for (const { h, a } of (inc.get(b) ?? []).sort((x, y) => x.h - y.h)) {
        const sub = block(a);
        let best: { cost: number; side: number[]; part: number[] } | null = null;
        for (const side of [left, right])
          for (const o of [sub, [...sub].reverse()]) {
            const between = [...side, ...o.slice(0, o.indexOf(a))];
            const cost = live(between, h) * 1e9 + weight(side);
            if (!best || cost < best.cost) best = { cost, side, part: o };
          }
        for (const i of best!.part) best!.side.push(i);
      }
      return [...left.reverse(), b, ...right];
    };
    // Wurzeln von innen nach außen: nach Beginn, jeweils auf die leichtere Seite
    const roots = pieces.map((_, i) => i).filter((i) => !parent.has(i)).sort((x, y) => pieces[x].a - pieces[y].a);
    const up: number[][] = [], down: number[][] = [];
    let su = 0, sd = 0;
    for (const r of roots) {
      const bl = block(r), w = bl.reduce((s, i) => s + [...Array(pieces[i].b - pieces[i].a + 1)].reduce((t, _, k) => t + val(i, pieces[i].a + k), 0), 0);
      if (su <= sd) {
        up.push(bl);
        su += w;
      } else {
        down.push(bl);
        sd += w;
      }
    }
    const order = [...down.reverse(), ...up].flat();
    const pos = new Map(order.map((i, k) => [i, k]));
    let blocked = 0;
    for (const r of mapped) {
      const [lo, hi] = [Math.min(pos.get(r.a)!, pos.get(r.b)!), Math.max(pos.get(r.a)!, pos.get(r.b)!)];
      for (let k = lo + 1; k < hi; k++)
        if (val(order[k], r.h) > 0) {
          blocked++;
          break;
        }
    }
    return {
      start,
      slot: SLOT_MS,
      slots,
      pieces: order.map((i) => ({ p: pieces[i].p, a: pieces[i].a, v: Array.from({ length: pieces[i].b - pieces[i].a + 1 }, (_, k) => val(i, pieces[i].a + k)) })),
      totals,
      raids: mapped.map((r) => [r.t, pos.get(r.a)!, pos.get(r.b)!, r.v] as [number, number, number, number]),
      blocked,
      allRaids: raids.length,
    };
  });
}
