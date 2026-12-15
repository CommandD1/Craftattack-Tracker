import type { QuizCat, QuizQ } from "./quiz";

/** Ziehen einer Quizrunde (Browser und Server: freies Spiel und Tagesquiz) */
export const ROUND = 12;
export const PER_LEVEL: Record<1 | 2 | 3, number> = { 1: 4, 2: 4, 3: 4 };

export const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/** Runde ziehen: je Stufe einige Fragen, keine Fragenart doppelt, Bereiche möglichst verschieden */
export function pickRound(pool: QuizQ[]): QuizQ[] {
  const kinds = new Set<string>();
  const cats = new Map<QuizCat, number>();
  const kindBase = (k: string) => k.replace(/-.*$/, "");
  // Familien, von denen eine Runde möglichst nur eine Frage hat (Duell, Wert auswählen, Zuordnen, Sortieren, Wer nicht)
  const FAMILY = new Set(["duell", "match", "sort", "nicht"]);
  // Zahl-Fragen: mehrere je Runde, aber nicht zu viele
  const ZAHL_MAX = 4;
  const zahl = () => picked.filter((x) => kindBase(x.kind) === "zahl").length;
  const picked: QuizQ[] = [];
  const take = (q: QuizQ) => {
    picked.push(q);
    kinds.add(q.kind);
    kinds.add(FAMILY.has(kindBase(q.kind)) ? kindBase(q.kind) : q.kind);
    cats.set(q.cat, (cats.get(q.cat) ?? 0) + 1);
  };
  // jede Runde: eine Zuordnen-/Sortier-Frage, zwei Zahl-Fragen, eine „Wer nicht“-Frage
  const count = new Map<number, number>();
  for (const fam of [["match", "sort"], ["zahl"], ["zahl"], ["nicht"]]) {
    const [q] = shuffle(pool.filter((x) => fam.includes(kindBase(x.kind)) && !picked.includes(x) && !kinds.has(x.kind)));
    if (q) {
      take(q);
      count.set(q.level, (count.get(q.level) ?? 0) + 1);
    }
  }
  for (const lv of [1, 2, 3] as const) {
    const cand = shuffle(pool.filter((q) => q.level === lv));
    let n = count.get(lv) ?? 0;
    // erst neue Bereiche, dann den Rest
    for (const pass of [0, 1, 2])
      for (const q of cand) {
        if (n >= PER_LEVEL[lv]) break;
        if (picked.includes(q) || kinds.has(q.kind) || (FAMILY.has(kindBase(q.kind)) && kinds.has(kindBase(q.kind)) && pass < 2)) continue;
        if (kindBase(q.kind) === "zahl" && zahl() >= ZAHL_MAX) continue;
        if (pass === 0 && (cats.get(q.cat) ?? 0) > 0) continue;
        if (pass === 1 && (cats.get(q.cat) ?? 0) > 2) continue;
        take(q);
        n++;
      }
  }
  // zu wenig Fragen einer Stufe: auffüllen
  for (const q of shuffle(pool)) {
    if (picked.length >= ROUND) break;
    if (!picked.includes(q) && !kinds.has(q.kind)) take(q);
  }
  picked.sort((a, b) => a.level - b.level);
  return picked.slice(0, ROUND);
}
