/**
 * Prognose der Ranglisten (reine Rechnung ohne Datenbank, damit sie sich auch außerhalb von Next.js testen lässt;
 * Daten und Ablage in lib/stats/forecast.ts).
 *
 * Idee: Wie viel jemand in Zukunft spielt und was er dabei schafft, ähnelt am ehesten seinen letzten Tagen. Das Modell
 * spielt die Zukunft deshalb viele Male durch (Monte-Carlo): Für jeden künftigen Tag und jeden Spieler wird einer seiner
 * vergangenen Tage gezogen – neuere häufiger (Halbwertszeit), derselbe Wochentag bevorzugt – und dessen Zuwächse
 * (Spielzeit, Diamanten, Tode, …) werden zusammen übernommen. So bleiben Pausen, Spieltage und der Zusammenhang
 * „viel gespielt = viel abgebaut“ erhalten, und alle Spieler werden gleichzeitig fortgeschrieben (wer überholt wen).
 * Dazu kommt ein gemeinsamer Trend: Spielen alle zuletzt weniger als die Woche davor, wird das eine Woche lang
 * fortgesetzt, danach bleibt das Niveau.
 * Welche Halbwertszeit, wie stark der Wochentag und ob der Trend zählt, wählt ein Rückblick-Test (`tune`): das Modell
 * sagt aus früheren Ständen die jeweils nächsten 7 Tage voraus und wird an dem gemessen, was wirklich geschah.
 */

/** Die neun Ranglisten der API (Profil, Einstellungs-Test) */
export const FORECAST_MAIN = ["playtimeSeconds", "diamonds", "deaths", "blocksBroken", "mobsKilled", "distance", "damageDealt", "totemsUsed", "foodEaten"] as const;
/** Zusatzwerte aus /api/player (gleiche Namen wie EXTRA_STATS in lib/players/playerStats.ts, ohne AFK); Verlauf erst seit 21.10. */
export const FORECAST_EXTRA = [
  "blocksPlaced", "damageTaken", "raidsWon", "jumps", "distanceFallen", "sneakSeconds", "itemsCrafted", "itemsPickedUp", "itemsDropped",
  "itemsEnchanted", "chestsOpened", "tradedWithVillagers", "animalsKilled", "animalsBred", "fishCaught", "bellsRung",
] as const;
export const FORECAST_KEYS = [...FORECAST_MAIN, ...FORECAST_EXTRA] as const;
export type ForecastKey = (typeof FORECAST_KEYS)[number];
/** Anzahl der Werte steht in den Daten selbst (Spielzeit immer an Stelle 0); so rechnet dasselbe Modell auch einzelne Listen */
/** Index der Spielzeit (Sekunden) in FORECAST_KEYS */
const PT = 0;

export interface Params {
  /** Halbwertszeit der Tagesgewichte in Tagen */
  half: number;
  /** Gewicht für Tage mit demselben Wochentag (1 = egal) */
  weekday: number;
  /** 0 = kein Trend, 1 = Wochentrend voll fortsetzen (gedämpft über die Zeit) */
  trend: number;
}

export const DEFAULT_PARAMS: Params = { half: 7, weekday: 2, trend: 0.5 };
/** So viele vergangene Tage höchstens als Vorlage */
const WINDOW = 42;

/** Bekannte Tageswerte je Spieler: values[k][day] = Stand am Ende des Tages oder null */
export interface PlayerDays {
  id: string;
  values: (number | null)[][];
}

/** Aufbereitet: Zuwachs je Tag und Wert, NaN = unbekannt; first = erster Tag mit Daten */
export interface Prepared {
  id: string;
  gains: Float64Array[];
  /** Stand am Ende jedes Tages (fortgeschrieben), NaN vor dem ersten bekannten Wert */
  level: Float64Array[];
  first: number;
  /** Die bekannten Tageswerte selbst (für den Rückblick-Test) */
  values: (number | null)[][];
}

/** Lücken füllen: Zuwachs zwischen zwei bekannten Ständen nach Spielzeit der Tage dazwischen verteilen (sonst gleichmäßig) */
export function prepare(p: PlayerDays, days: number): Prepared {
  const K = p.values.length;
  const gains = Array.from({ length: K }, () => new Float64Array(days).fill(NaN));
  const level = Array.from({ length: K }, () => new Float64Array(days).fill(NaN));
  let first = days;
  const fill = (k: number, weights: Float64Array | null) => {
    const v = p.values[k];
    let last = -1;
    for (let d = 0; d < days; d++) {
      const x = v[d];
      if (x === null || x === undefined || !Number.isFinite(x)) continue;
      if (last < 0) {
        level[k][d] = x;
        if (k === PT || first === days) first = Math.min(first, d);
      } else {
        const total = Math.max(0, x - (v[last] as number));
        let wsum = 0;
        if (weights) for (let e = last + 1; e <= d; e++) wsum += Number.isFinite(weights[e]) ? weights[e] : 0;
        let acc = v[last] as number;
        for (let e = last + 1; e <= d; e++) {
          const share = weights && wsum > 0 ? (Number.isFinite(weights[e]) ? weights[e] : 0) / wsum : 1 / (d - last);
          gains[k][e] = total * share;
          acc += total * share;
          level[k][e] = acc;
        }
      }
      last = d;
    }
    // nach dem letzten bekannten Stand: Stand bleibt, Zuwachs unbekannt
    if (last >= 0) for (let e = last + 1; e < days; e++) level[k][e] = level[k][last];
  };
  fill(PT, null);
  for (let k = 1; k < K; k++) fill(k, gains[PT]);
  return { id: p.id, gains, level, first, values: p.values };
}

/** Zufallszahlen mit festem Startwert (wiederholbare Ergebnisse) */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

interface Sampler {
  /** je Wochentag (0–6) kumulierte Gewichte und Tagesindizes */
  cum: Float64Array[];
  idx: Int32Array;
  /** Zuwachs je Spielstunde (gewichtet) je Wert, für Tage mit unbekanntem Zuwachs */
  perHour: Float64Array;
}

const weekdayOf = (day: number, day0Weekday: number) => (day0Weekday + day) % 7;

function sampler(p: Prepared, end: number, par: Params, day0Weekday: number): Sampler | null {
  const from = Math.max(p.first + 1, end - WINDOW);
  const idx: number[] = [];
  for (let d = from; d < end; d++) if (Number.isFinite(p.gains[PT][d])) idx.push(d);
  if (!idx.length) return null;
  const base = idx.map((d) => Math.pow(0.5, (end - 1 - d) / par.half));
  const cum = Array.from({ length: 7 }, (_, wd) => {
    const c = new Float64Array(idx.length);
    let s = 0;
    idx.forEach((d, i) => {
      s += base[i] * (weekdayOf(d, day0Weekday) === wd ? par.weekday : 1);
      c[i] = s;
    });
    return c;
  });
  const K = p.gains.length;
  const perHour = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    let g = 0, h = 0;
    idx.forEach((d, i) => {
      const x = p.gains[k][d], hrs = p.gains[PT][d] / 3600;
      if (Number.isFinite(x) && hrs > 0) {
        g += x * base[i];
        h += hrs * base[i];
      }
    });
    perHour[k] = h > 0 ? g / h : 0;
  }
  return { cum, idx: Int32Array.from(idx), perHour };
}

function pick(s: Sampler, wd: number, r: number): number {
  const c = s.cum[wd];
  const x = r * c[c.length - 1];
  let lo = 0, hi = c.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (c[m] < x) lo = m + 1;
    else hi = m;
  }
  return s.idx[lo];
}

/** Wochentrend aller Spieler: Spielzeit der letzten 7 Tage / der 7 davor, begrenzt */
function weeklyTrend(ps: Prepared[], end: number): number {
  let a = 0, b = 0;
  for (const p of ps)
    for (let d = Math.max(0, end - 14); d < end; d++) {
      const g = p.gains[PT][d];
      if (!Number.isFinite(g)) continue;
      if (d >= end - 7) a += g;
      else b += g;
    }
  return b > 0 ? Math.min(1.25, Math.max(0.6, a / b)) : 1;
}

export interface SimInput {
  players: Prepared[];
  /** Startstände je Spieler und Wert (NaN = nicht in der Liste) */
  start: Float64Array[];
  /** Trainingsdaten bis ausschließlich Tag `end` */
  end: number;
  /** Wochentag (0 = Montag) von Tag 0 */
  day0Weekday: number;
  /** Anteil des ersten simulierten Tags, der noch fehlt (Rest von heute), 1 = ganzer Tag */
  firstShare: number;
  horizon: number;
  runs: number;
  par: Params;
  seed?: number;
}

export interface Quant {
  /** Wahrscheinlichkeit, dass es im Zeitraum passiert */
  p: number;
  /** Tag (ab Start, 0 = Rest von heute) im Median, 10 % und 90 % – nur über die Läufe, in denen es passiert */
  mid: number;
  lo: number;
  hi: number;
}

export interface PlayerForecast {
  rank: number;
  /** Spieler direkt davor / dahinter (jetzt) */
  above: string | null;
  below: string | null;
  /** Wann er einen Platz aufsteigt und wen er dabei meist überholt */
  up: Quant | null;
  upWho: string | null;
  /** Wann er einen Platz verliert und wer ihn dabei meist überholt */
  down: Quant | null;
  downWho: string | null;
  /** Erster Platz (nur wenn nicht schon Erster) */
  top: Quant | null;
  /** Platz nach 7 und 30 Tagen: 10 %, Median, 90 % */
  rank7: [number, number, number];
  rank30: [number, number, number];
  /** Stand nach 7 und 30 Tagen: 10 %, Median, 90 % */
  value7: [number, number, number];
  value30: [number, number, number];
}

const q = (sorted: number[], f: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))] : NaN);
const quant = (days: Int16Array | number[], runs: number): Quant | null => {
  const hit = Array.from(days).filter((d) => d >= 0).sort((a, b) => a - b);
  if (!hit.length) return { p: 0, mid: -1, lo: -1, hi: -1 };
  return { p: hit.length / runs, mid: q(hit, 0.5), lo: q(hit, 0.1), hi: q(hit, 0.9) };
};

/**
 * Simulation. Ergebnis je Wert und Spieler (nur Spieler mit Startstand). Rechnet in Blöcken und gibt dazwischen ab
 * (`yieldEvery`), damit der Tracker weiter abfragen kann.
 */
export async function simulate(inp: SimInput, yieldFn?: () => Promise<void>): Promise<{ results: (PlayerForecast | null)[][]; trend: number }> {
  const { players, start, end, horizon, runs, par } = inp;
  const P = players.length;
  const K = start[0]?.length ?? 0;
  const rand = rng(inp.seed ?? 12345);
  const samplers = players.map((p) => sampler(p, end, par, inp.day0Weekday));
  const trend = par.trend > 0 ? Math.pow(weeklyTrend(players, end), par.trend) : 1;
  // Trend nur über die erste Woche fortsetzen, danach bleibt das Niveau: aufgezinst über Wochen würde ein kurzer
  // Ausschlag (neue Spieler, ein Event) die ferne Zukunft vervielfachen
  const factor = Array.from({ length: horizon }, (_, d) => Math.pow(trend, Math.min(d + 0.5, 7) / 7) * (d === 0 ? inp.firstShare : 1));
  // Ausgangslage je Wert: Reihenfolge und Nachbarn
  const ranked = Array.from({ length: K }, (_, k) =>
    Array.from({ length: P }, (_, i) => i)
      .filter((i) => Number.isFinite(start[i][k]))
      .sort((a, b) => start[b][k] - start[a][k]),
  );
  const rank0 = Array.from({ length: K }, (_, k) => {
    const r = new Int16Array(P).fill(-1);
    ranked[k].forEach((i, pos) => {
      // Gleichstand: gleicher Platz
      r[i] = pos > 0 && start[ranked[k][pos - 1]][k] === start[i][k] ? r[ranked[k][pos - 1]] : pos + 1;
    });
    return r;
  });
  const upWho = Array.from({ length: K }, () => Array.from({ length: P }, () => new Int16Array(runs).fill(-1)));
  const downWho = Array.from({ length: K }, () => Array.from({ length: P }, () => new Int16Array(runs).fill(-1)));
  const upDay = Array.from({ length: K }, () => Array.from({ length: P }, () => new Int16Array(runs).fill(-1)));
  const downDay = Array.from({ length: K }, () => Array.from({ length: P }, () => new Int16Array(runs).fill(-1)));
  const topDay = Array.from({ length: K }, () => Array.from({ length: P }, () => new Int16Array(runs).fill(-1)));
  const r7 = Array.from({ length: K }, () => Array.from({ length: P }, () => new Int16Array(runs)));
  const r30 = Array.from({ length: K }, () => Array.from({ length: P }, () => new Int16Array(runs)));
  const v7 = Array.from({ length: K }, () => Array.from({ length: P }, () => new Float64Array(runs)));
  const v30 = Array.from({ length: K }, () => Array.from({ length: P }, () => new Float64Array(runs)));
  const cur = Array.from({ length: K }, () => new Float64Array(P));
  const order = Array.from({ length: K }, (_, k) => Int32Array.from(ranked[k]));

  for (let run = 0; run < runs; run++) {
    for (let k = 0; k < K; k++) for (let i = 0; i < P; i++) cur[k][i] = start[i][k];
    for (let d = 0; d < horizon; d++) {
      const wd = weekdayOf(end + d, inp.day0Weekday);
      for (let i = 0; i < P; i++) {
        const s = samplers[i];
        if (!s) continue;
        const day = pick(s, wd, rand());
        const pl = players[i];
        const hrs = pl.gains[PT][day] / 3600;
        for (let k = 0; k < K; k++) {
          if (!Number.isFinite(cur[k][i])) continue;
          let g = pl.gains[k][day];
          if (!Number.isFinite(g)) g = hrs * s.perHour[k];
          cur[k][i] += Math.max(0, g) * factor[d];
        }
      }
      for (let k = 0; k < K; k++) {
        const o = order[k];
        const v = cur[k];
        // Fast sortiert: Einfügesortierung ist hier am schnellsten
        for (let a = 1; a < o.length; a++) {
          const x = o[a], vx = v[x];
          let b = a - 1;
          while (b >= 0 && v[o[b]] < vx) {
            o[b + 1] = o[b];
            b--;
          }
          o[b + 1] = x;
        }
        let shared = 1;
        for (let pos = 0; pos < o.length; pos++) {
          const i = o[pos];
          if (pos > 0 && v[o[pos - 1]] !== v[i]) shared = pos + 1;
          const r = shared, r0 = rank0[k][i];
          if (r < r0 && upDay[k][i][run] < 0) {
            upDay[k][i][run] = d;
            if (pos + 1 < o.length) upWho[k][i][run] = o[pos + 1];
          }
          if (r > r0 && downDay[k][i][run] < 0) {
            downDay[k][i][run] = d;
            if (pos > 0) downWho[k][i][run] = o[pos - 1];
          }
          if (r === 1 && r0 > 1 && topDay[k][i][run] < 0) topDay[k][i][run] = d;
          if (d === 6) {
            r7[k][i][run] = r;
            v7[k][i][run] = v[i];
          }
          if (d === Math.min(29, horizon - 1)) {
            r30[k][i][run] = r;
            v30[k][i][run] = v[i];
          }
        }
      }
    }
    // Reihenfolge für den nächsten Lauf zurücksetzen
    for (let k = 0; k < K; k++) order[k] = Int32Array.from(ranked[k]);
    if (yieldFn && run % 5 === 4) await yieldFn();
  }

  const tri = (a: ArrayLike<number>): [number, number, number] => {
    const s = Array.from(a).sort((x, y) => x - y);
    return [q(s, 0.1), q(s, 0.5), q(s, 0.9)];
  };
  /** Häufigster Spieler in den Läufen, in denen es passiert */
  const mode = (who: Int16Array): string | null => {
    const c = new Map<number, number>();
    for (const w of who) if (w >= 0) c.set(w, (c.get(w) ?? 0) + 1);
    let best = -1, n = 0;
    for (const [w, m] of c) if (m > n) [best, n] = [w, m];
    return best >= 0 ? players[best].id : null;
  };
  const results = Array.from({ length: K }, (_, k) =>
    Array.from({ length: P }, (_, i): PlayerForecast | null => {
      const r = rank0[k][i];
      if (r < 0) return null;
      const pos = ranked[k].indexOf(i);
      let ab = pos - 1;
      while (ab >= 0 && start[ranked[k][ab]][k] === start[i][k]) ab--;
      let be = pos + 1;
      while (be < ranked[k].length && start[ranked[k][be]][k] === start[i][k]) be++;
      return {
        rank: r,
        above: ab >= 0 ? players[ranked[k][ab]].id : null,
        below: be < ranked[k].length ? players[ranked[k][be]].id : null,
        up: ab >= 0 ? quant(upDay[k][i], runs) : null,
        upWho: ab >= 0 ? mode(upWho[k][i]) : null,
        down: be < ranked[k].length ? quant(downDay[k][i], runs) : null,
        downWho: be < ranked[k].length ? mode(downWho[k][i]) : null,
        top: r > 1 ? quant(topDay[k][i], runs) : null,
        rank7: tri(r7[k][i]),
        rank30: tri(r30[k][i]),
        value7: tri(v7[k][i]),
        value30: tri(v30[k][i]),
      };
    }),
  );
  return { results, trend };
}

export interface Accuracy {
  /** Je Wert: mittlerer Fehler des Medians nach 7 Tagen im Verhältnis zur einfachen Fortschreibung (< 1 = besser) */
  vsNaive: Record<string, number>;
  /** Anteil der echten Stände nach 7 Tagen innerhalb des 10–90-%-Bereichs (Ziel: 80 %) */
  coverage: number;
  /** Treffsicherheit „überholt den Vordermann in 7 Tagen“: Brier-Wert Modell und einfache Grundrate (kleiner = besser) */
  brier: number;
  brierBase: number;
  /** Getestete Stichtage und Vorhersagen */
  cuts: number;
  cases: number;
}

/** Rückblick-Test: von früheren Stichtagen aus 7 Tage vorhersagen und mit dem echten Verlauf vergleichen */
export async function backtest(players: Prepared[], days: number, day0Weekday: number, par: Params, cutsBack: number[], runs: number, yieldFn?: () => Promise<void>): Promise<Accuracy> {
  const H = 7;
  const K = players[0]?.gains.length ?? 0;
  const err = new Float64Array(K), errNaive = new Float64Array(K);
  let inside = 0, total = 0, brier = 0, brierBase = 0, events = 0, ups = 0;
  const pending: [number, number][] = [];
  for (const back of cutsBack) {
    const end = days - back;
    if (end - H < 14) continue;
    const start = players.map((p) => Float64Array.from({ length: K }, (_, k) => p.level[k][end - 1]));
    const { results } = await simulate({ players, start, end, day0Weekday, firstShare: 1, horizon: H, runs, par, seed: 99 + back }, yieldFn);
    for (let k = 0; k < K; k++)
      for (let i = 0; i < players.length; i++) {
        const f = results[k][i];
        const p = players[i];
        const actual = p.values[k][end - 1 + H];
        if (!f || actual === null || !Number.isFinite(actual)) continue;
        const s0 = start[i][k];
        // Einfach: Zuwachs der letzten 7 Tage noch einmal
        const before = p.level[k][end - 1 - 7];
        const naive = Number.isFinite(before) ? s0 + (s0 - before) : s0;
        err[k] += Math.abs(f.value7[1] - actual);
        errNaive[k] += Math.abs(naive - actual);
        total++;
        if (actual >= f.value7[0] && actual <= f.value7[2]) inside++;
        // Überholt er den Vordermann innerhalb von 7 Tagen?
        if (f.above && f.up) {
          const ai = players.findIndex((x) => x.id === f.above);
          const aActual = players[ai].values[k][end - 1 + H];
          if (aActual === null || !Number.isFinite(aActual)) continue;
          const happened = actual > aActual ? 1 : 0;
          pending.push([f.up.p, happened]);
        }
      }
  }
  for (const [pp, h] of pending) {
    events++;
    ups += h;
    brier += (pp - h) ** 2;
  }
  const base = events ? ups / events : 0;
  for (const [, h] of pending) brierBase += (base - h) ** 2;
  const vsNaive: Record<string, number> = {};
  FORECAST_KEYS.forEach((key, k) => (vsNaive[key] = errNaive[k] > 0 ? err[k] / errNaive[k] : 1));
  return { vsNaive, coverage: total ? inside / total : 0, brier: events ? brier / events : 0, brierBase: events ? brierBase / events : 0, cuts: cutsBack.length, cases: total };
}

/** Kandidaten für die Einstellungen; gewählt wird der kleinste mittlere Fehler gegenüber der einfachen Fortschreibung */
export const PARAM_GRID: Params[] = [3, 7, 14, 28].flatMap((half) => [1, 3].flatMap((weekday) => [0, 1].map((trend) => ({ half, weekday, trend }))));

export const score = (a: Accuracy) => {
  // nur die neun Ranglisten: die Zusatzwerte sollen die Einstellungen nicht verschieben
  const v = FORECAST_MAIN.map((k) => a.vsNaive[k] ?? 1);
  return v.reduce((s, x) => s + x, 0) / v.length + Math.abs(a.coverage - 0.8) + (a.brierBase > 0 ? a.brier / a.brierBase : 1) * 0.5;
};

/** Namen der Werte auf den Seiten */
export const FORECAST_LABEL: Record<ForecastKey, string> = {
  playtimeSeconds: "Spielzeit",
  diamonds: "Diamanten",
  deaths: "Tode",
  blocksBroken: "Blöcke abgebaut",
  mobsKilled: "Mobs getötet",
  distance: "Strecke",
  damageDealt: "Schaden",
  totemsUsed: "Totems",
  foodEaten: "Essen",
  blocksPlaced: "Blöcke platziert",
  damageTaken: "Schaden erlitten",
  raidsWon: "Überfälle gewonnen",
  jumps: "Sprünge",
  distanceFallen: "Gefallen",
  sneakSeconds: "Geschlichen",
  itemsCrafted: "Items hergestellt",
  itemsPickedUp: "Items aufgehoben",
  itemsDropped: "Items fallen gelassen",
  itemsEnchanted: "Items verzaubert",
  chestsOpened: "Truhen geöffnet",
  tradedWithVillagers: "Handel",
  animalsKilled: "Tiere getötet",
  animalsBred: "Tiere gezüchtet",
  fishCaught: "Fische gefangen",
  bellsRung: "Glocken geläutet",
};
