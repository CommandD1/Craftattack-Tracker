/**
 * Eine Matrix-Zelle als ein Zeichen, damit auch über 100 Spieler klein bleiben: Stärke-Stufe (log₂ der Stärke in halben
 * Schritten, −8 … 8, also ×1/16 … ×16) und Deutlichkeit (0 … 3). Leerzeichen = Diagonale.
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~!*()+";

export interface AttrPair {
  a: number;
  b: number;
  l: number;
  o: number;
  e: number;
  s: number;
}

export function encodeCell(o: number, e: number): string {
  const lvl = Math.max(-8, Math.min(8, Math.round(Math.log2((o + 1) / (e + 1)) * 2)));
  const sl = Math.min(3, Math.floor(Math.abs(o - e) / Math.sqrt(e + 1)));
  return ALPHABET[(lvl + 8) * 4 + sl];
}

/** [Stufe −8 … 8, Deutlichkeit 0 … 3] oder null */
export function decodeCell(c: string): [number, number] | null {
  const i = ALPHABET.indexOf(c);
  return i < 0 ? null : [Math.floor(i / 4) - 8, i % 4];
}
