/**
 * Anordnung des Raid-Netzes: jeder Stream (Knoten eines Streamers, die zum selben Stream gehören) ist ein Stück auf
 * einer Zeile. Stücke auf derselben Zeile überschneiden sich zeitlich nie; ein Streamer kann über die Staffel auf
 * verschiedenen Zeilen liegen. Kein Raid soll durch ein anderes Stück gehen: zwischen Raider und Geraidetem darf zur
 * Raid-Zeit kein Stream liegen. Dafür werden die Stücke der Startzeit nach gesetzt; jedes kommt auf eine freie Zeile
 * oder eine neue Zeile zwischen zwei bestehenden, je nachdem, wo es keine Kreuzung erzeugt und seinen Raid-Partnern
 * am nächsten ist.
 */

export type Piece = { a: number; b: number };
/** Raid zwischen zwei Stücken: [Stück, Stück, Gewicht, Zeit] */
export type PieceLink = [number, number, number, number];

/** Freiraum zwischen zwei Stücken auf derselben Zeile */
const PAD = 20 * 60_000;
/** Strafe für eine neue Zeile, damit bestehende Zeilen bevorzugt werden */
const NEW_ROW = 8;

export function layoutPieces(pieces: Piece[], links: PieceLink[]): { row: number[]; rows: number; crossings: number } {
  const near: [number, number, number][][] = pieces.map(() => []);
  for (const [x, y, w, t] of links) {
    if (x === y) continue;
    near[x].push([y, w, t]);
    near[y].push([x, w, t]);
  }
  const order = pieces.map((_, i) => i).sort((x, y) => pieces[x].a - pieces[y].a || pieces[y].b - pieces[x].b);
  const key: number[] = pieces.map(() => NaN);
  /** Zeilenschlüssel → Ende des letzten Stücks darauf (Stücke kommen nach Startzeit) */
  const rowEnd = new Map<number, number>();
  const placed: number[] = [];
  /** gesetzte Raids (beide Enden gesetzt): Zeit, untere und obere Zeile */
  const done: { t: number; lo: number; hi: number }[] = [];
  let crossings = 0;

  for (const i of order) {
    const { a, b } = pieces[i];
    const keys = [...rowEnd.keys()].sort((x, y) => x - y);
    const rankOf = new Map(keys.map((k, n) => [k, n]));
    // Kandidaten: freie bestehende Zeilen und neue Zeilen in jeder Lücke (Rang mit ,5)
    const cands: { k: number; rank: number; fresh: boolean }[] = [];
    if (!keys.length) cands.push({ k: 0, rank: 0, fresh: true });
    else cands.push({ k: keys[0] - 1, rank: -0.5, fresh: true });
    keys.forEach((k, n) => {
      if (rowEnd.get(k)! + PAD <= a) cands.push({ k, rank: n, fresh: false });
      cands.push({ k: n + 1 < keys.length ? (k + keys[n + 1]) / 2 : k + 1, rank: n + 0.5, fresh: true });
    });
    // was zur Zeit dieses Stücks schon liegt bzw. schon geraidet wird
    const live = placed.filter((m) => pieces[m].b >= a && pieces[m].a <= b);
    const raidsHere = done.filter((r) => r.t >= a && r.t <= b);
    const partners = near[i].filter(([j]) => !Number.isNaN(key[j]));

    let best = cands[0];
    let bestHard = Infinity;
    let bestCost = Infinity;
    for (const c of cands) {
      let hard = 0;
      // eigene Raids zu schon gesetzten Partnern: kein gesetztes Stück dazwischen
      for (const [j, , t] of partners) {
        const lo = Math.min(c.k, key[j]);
        const hi = Math.max(c.k, key[j]);
        for (const m of live) if (m !== j && key[m] > lo && key[m] < hi && pieces[m].a <= t && pieces[m].b >= t) hard++;
      }
      // gesetzte Raids anderer: dieses Stück nicht dazwischen
      for (const r of raidsHere) if (c.k > r.lo && c.k < r.hi) hard++;
      let cost = c.fresh ? NEW_ROW : 0;
      for (const [j, w] of partners) cost += w * Math.abs(c.rank - rankOf.get(key[j])!);
      if (hard < bestHard || (hard === bestHard && cost < bestCost)) [best, bestHard, bestCost] = [c, hard, cost];
    }
    crossings += bestHard;
    key[i] = best.k;
    rowEnd.set(best.k, Math.max(rowEnd.get(best.k) ?? -Infinity, b));
    placed.push(i);
    for (const [j, , t] of partners) done.push({ t, lo: Math.min(best.k, key[j]), hi: Math.max(best.k, key[j]) });
  }
  // Verdichten: die Schlüssel brauchen viele Zeilen, weil jede Lücke eine neue Zeile ist. Festhalten muss man aber nur
  // die Reihenfolge, die für Raids zählt: Raider gegen Geraideten und beide gegen jedes Stück, das zur Raid-Zeit läuft.
  // Alles andere darf jede Zeile nehmen, die zu der Zeit frei ist. Kreuzungen bleiben so, wie sie sind.
  const below: number[][] = pieces.map(() => []);
  const order2 = (x: number, y: number) => (key[x] < key[y] ? below[y].push(x) : below[x].push(y));
  for (const [x, y, , t] of links) {
    if (x === y) continue;
    order2(x, y);
    for (const m of placed) {
      if (m === x || m === y || pieces[m].a > t || pieces[m].b < t) continue;
      order2(m, x);
      order2(m, y);
    }
  }
  const byKey = pieces.map((_, i) => i).sort((x, y) => key[x] - key[y]);
  const row: number[] = pieces.map(() => -1);
  const taken: [number, number][][] = [];
  for (const i of byKey) {
    let r = 0;
    for (const j of below[i]) r = Math.max(r, row[j] + 1);
    const { a, b } = pieces[i];
    while ((taken[r] ?? []).some(([x, y]) => x < b + PAD && a < y + PAD)) r++;
    (taken[r] ??= []).push([a, b]);
    row[i] = r;
  }
  return { row, rows: taken.length, crossings };
}
