import type { QuizCat, QuizQ } from "./quiz";

/** Ziehen einer Quizrunde (Browser und Server: freies Spiel und Tagesquiz) */
export const ROUND = 12;
export const PER_LEVEL: Record<1 | 2 | 3, number> = { 1: 4, 2: 4, 3: 4 };

/**
 * Fakten einer Frage: alles, was sie fragt oder nach der Antwort zeigt (Werte aller Antworten), als „Kennzahl:Wer“.
 * Eine Runde, eine Sitzung im freien Spiel und die Tagesquiz der letzten 14 Tage enthalten jeden Fakt höchstens einmal,
 * damit keine Frage die Antwort einer anderen verrät. Fragenarten zu derselben Kennzahl teilen sich einen Namen (ALIAS).
 */
const ALIAS: Record<string, string> = {
  "zahl-zeit": "playtimeSeconds", "sort-zeit": "playtimeSeconds",
  "zahl-dia": "diamonds", "sort-dia": "diamonds",
  "zahl-tode": "deaths", "sort-tode": "deaths",
  "zahl-bloecke": "blocksBroken", "zahl-mobs": "mobsKilled", "zahl-km": "distance", "zahl-schaden": "damageDealt",
  "zahl-totems": "totemsUsed", "zahl-essen": "foodEaten",
  "raids-gesendet": "raids", "raids-bekommen": "geraidet", "voice-meiste": "voice", km: "welt-km",
  "chat-meiste": "chat", "adv-meiste": "adv", "laengster-stream": "laengster",
  "voice-partner": "voice-paar", "nicht-voice": "voice-paar",
  treffen: "treffen-paar", "nicht-treffen": "treffen-paar", paar: "treffen-paar",
  "pvp-opfer": "pvp-paar", "raid-ziel": "raid-paar",
  "match-ursache": "ursache-spieler", "match-uhrzeit": "uhrzeit", "stream-uhrzeit": "uhrzeit",
  "match-praefix": "praefix", "praefix-wer": "praefix", "match-kopf": "kopf", "match-mob": "item-mobsKilled",
  "match-adv": "adv-erster", "match-clip": "clip", "clip-titel": "clip", "match-video": "video", "yt-titel": "video", "match-chat": "zitat",
};
/** Paar-Kennzahlen: Fakt je Paar (sym = Reihenfolge egal) */
const PAIR: Record<string, "sym" | "dir"> = { "voice-paar": "sym", "treffen-paar": "sym", "pvp-paar": "dir", "raid-paar": "dir" };
/** Paar-Werte eines Spielers ergeben bei wenigen Partnern seine Summe (zahl-voice, pvp, zahl-raids) */
const PAIR_SUM: Record<string, string> = { "voice-paar": "voice", "pvp-paar": "pvp", "raid-paar": "raids" };
export const metricOf = (kind: string) =>
  ALIAS[kind] ?? kind.replace(/^(?:zahl-item|top)-(blocksBroken|mobsKilled|blocksPlaced|animalsKilled)(?:-.*)?$/, "item-$1").replace(/^(zahl|duell|board|extra|sort|match)-/, "");
export const pairFact = (m: string, a: string, b: string) => `${m}:${PAIR[m] === "sym" && b < a ? `${b}|${a}` : `${a}|${b}`}`;
const keyOf = (o: { id?: string; label: string }) => o.id ?? o.label.replace(/^„|“$/g, "");

export function factsOf(q: QuizQ): string[] {
  if (q.facts) return q.facts;
  const m = metricOf(q.kind);
  if (q.pairs) return q.pairs.map((p) => `${m}:${keyOf(p.left)}`);
  if (q.face) return [`kopf:${q.face.id}`];
  if (q.about && PAIR[m]) return [...q.opts.filter((o) => o.id).map((o) => pairFact(m, q.about!.id, o.id!)), ...(PAIR_SUM[m] ? [`${PAIR_SUM[m]}:${q.about.id}`] : [])];
  if (q.about) return [`${m}:${q.about.id}`];
  return q.opts.filter((o, i) => i === 0 || o.value !== undefined).map((o) => `${m}:${keyOf(o)}`);
}

export const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/** Runde ziehen: je Stufe einige Fragen, keine Fragenart doppelt, Bereiche möglichst verschieden, kein Fakt doppelt (auch nicht aus `used`) */
export function pickRound(pool: QuizQ[], used: ReadonlySet<string> = new Set()): QuizQ[] {
  const facts = new Set(used);
  const clash = (q: QuizQ) => factsOf(q).some((f) => facts.has(f));
  pool = pool.filter((q) => !clash(q));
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
    for (const f of factsOf(q)) facts.add(f);
    kinds.add(q.kind);
    kinds.add(FAMILY.has(kindBase(q.kind)) ? kindBase(q.kind) : q.kind);
    cats.set(q.cat, (cats.get(q.cat) ?? 0) + 1);
  };
  // jede Runde: eine Zuordnen-/Sortier-Frage, zwei Zahl-Fragen, eine „Wer nicht“-Frage
  const count = new Map<number, number>();
  for (const fam of [["match", "sort"], ["zahl"], ["zahl"], ["nicht"]]) {
    const [q] = shuffle(pool.filter((x) => fam.includes(kindBase(x.kind)) && !picked.includes(x) && !kinds.has(x.kind) && !clash(x)));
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
        if (picked.includes(q) || kinds.has(q.kind) || clash(q) || (FAMILY.has(kindBase(q.kind)) && kinds.has(kindBase(q.kind)) && pass < 2)) continue;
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
    if (!picked.includes(q) && !kinds.has(q.kind) && !clash(q)) take(q);
  }
  picked.sort((a, b) => a.level - b.level);
  return picked.slice(0, ROUND);
}
