/**
 * Anordnung des Raid-Netzes: jeder Stream (Knoten eines Streamers, die zum selben Stream gehören) ist ein Stück auf
 * einer Zeile. Stücke auf derselben Zeile überschneiden sich zeitlich nie; ein Streamer kann über die Staffel auf
 * verschiedenen Zeilen liegen. Wer sich raidet, kommt auf nahe Zeilen, damit die Raid-Kanten kurz bleiben.
 */

export type Piece = { a: number; b: number };
/** Raid zwischen zwei Stücken, Gewicht nach Zuschauern */
export type PieceLink = [number, number, number];

/** Freiraum zwischen zwei Stücken auf derselben Zeile */
const PAD = 45 * 60_000;
const PASSES = 6;

export function layoutPieces(pieces: Piece[], links: PieceLink[]): { row: number[]; rows: number } {
  const near: [number, number][][] = pieces.map(() => []);
  for (const [x, y, w] of links) {
    if (x === y) continue;
    near[x].push([y, w]);
    near[y].push([x, w]);
  }
  const order = pieces.map((_, i) => i).sort((x, y) => pieces[x].a - pieces[y].a || pieces[y].b - pieces[x].b);
  let row: number[] = pieces.map(() => -1);

  for (let pass = 0; pass < PASSES; pass++) {
    const prev = row;
    row = pieces.map(() => -1);
    /** je Zeile das Ende des letzten Stücks (Stücke kommen nach Startzeit, also reicht das Ende) */
    const end: number[] = [];
    for (const i of order) {
      const { a, b } = pieces[i];
      // Wunschzeile: Schwerpunkt der Raid-Partner (schon gesetzt aus diesem Durchgang, sonst aus dem vorigen)
      let s = 0;
      let w = 0;
      for (const [j, wj] of near[i]) {
        const r = row[j] >= 0 ? row[j] : prev[j];
        if (r < 0) continue;
        s += r * wj;
        w += wj;
      }
      const free = (r: number) => r >= 0 && (r >= end.length || end[r] + PAD <= a);
      let pick = -1;
      if (w > 0) {
        const want = s / w;
        for (let d = 0; d <= end.length + 1 && pick < 0; d++) {
          for (const r of [Math.floor(want) - d, Math.ceil(want) + d]) if (pick < 0 && free(r)) pick = r;
        }
      } else {
        // ohne Partner: unterste freie Zeile, damit es kompakt bleibt
        pick = end.findIndex((e) => e + PAD <= a);
        if (pick < 0) pick = end.length;
      }
      while (end.length <= pick) end.push(-Infinity);
      end[pick] = Math.max(end[pick], b);
      row[i] = pick;
    }
  }
  // leere Zeilen streichen
  const used = [...new Set(row)].sort((x, y) => x - y);
  const map = new Map(used.map((r, k) => [r, k]));
  return { row: row.map((r) => map.get(r)!), rows: used.length };
}
