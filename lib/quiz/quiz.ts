import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import type { BoardKey, PlayerState } from "../core/types";
import { ADV_BY_ID } from "../players/advancements";
import { getAdvancementOverview } from "../players/playerAdvancements";
import { loadChatIndex } from "../chat/ingameChat";
import { CAUSES, getDeaths } from "../stats/deaths";
import { boardValue, num } from "../ui/format";
import { loadVoicePairs, loadVoiceSummary } from "../voice/voiceSummary";
import { getWorldTravel } from "../world/worldTravel";
import { getYoutubePage } from "../youtube/youtubePage";
import { getPrefixHistory } from "../players/prefixHistory";
import { pairFact } from "./draw";

/**
 * Quiz (/quiz, öffentlich seit 15.12.2026): Fragen aus möglichst vielen Daten der Seite. Jede Frage hat vier (oder zwei)
 * Antworten, die richtige steht vorn (die Seite mischt), dazu der echte Wert jeder Antwort für die Auflösung.
 * Schwierigkeit 1–3: aus dem Abstand zwischen richtiger und nächstbester Antwort, sonst fest je Fragenart.
 * Nur öffentliche Daten: Weltkarte (getWorldTravel), Ingame-Chat (wie /ingame-chat), kein Zuschauerchat, keine Fans.
 * Titel-Rätsel (Clip, Video) nur ohne Namen des Gesuchten im Titel.
 *
 * Formen: Auswahl (opts, richtige vorn), Zuordnen (pairs: links ↔ rechts, die Seite mischt die rechte Spalte) und
 * Sortieren (pairs mit sorted: rechts stehen die Plätze 1–4 in fester Reihenfolge).
 */

export type QuizCat = "server" | "tode" | "twitch" | "youtube" | "voice" | "welt" | "fortschritte" | "chat";

export interface QuizOpt {
  label: string;
  /** Spieler-ID, wenn die Antwort ein Spieler ist (Kopf) */
  id?: string;
  uuid?: string;
  /** Echter Wert für die Auflösung */
  value?: string;
}

export interface QuizPair {
  left: QuizOpt;
  right: string;
}

export interface QuizQ {
  /** Fragenart (damit eine Runde abwechslungsreich ist) */
  kind: string;
  cat: QuizCat;
  level: 1 | 2 | 3;
  q: string;
  /** Spieler, um den es geht (Kopf neben der Frage) */
  about?: { id: string; uuid?: string; name: string };
  /** Kopf-Rätsel: großer Kopf ohne Namen, Antworten ohne Köpfe */
  face?: { id: string; uuid?: string };
  /** Richtige Antwort = opts[0] (bei Zuordnen leer) */
  opts: QuizOpt[];
  /** Zuordnen: richtige Paare */
  pairs?: QuizPair[];
  /** Sortieren: rechts Plätze in fester Reihenfolge */
  sorted?: boolean;
  /** Zuordnen mit Köpfen ohne Namen links */
  faces?: boolean;
  /** Wo man mehr sieht */
  more?: string;
  /** Nach der Antwort: Clip bzw. Video, um das es geht */
  media?: { href: string; label: string };
  /** Fakten, die die Frage fragt oder zeigt (sonst aus Art und Antworten abgeleitet, lib/quiz/draw.ts factsOf) */
  facts?: string[];
}

const swr = createSwrCache("quiz/quiz", { maxEntries: 1 });

const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};
const sample = <T,>(a: T[], n: number) => shuffle(a).slice(0, n);
/** Schwierigkeit aus Verhältnis richtige / nächstbeste */
/** Stunden lesbar, unter einer Stunde in Minuten */
const hrs = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${num(Math.round(h))} h`);
const levelOf = (best: number, next: number): 1 | 2 | 3 => (next <= 0 || best / next >= 1.6 ? 1 : best / next >= 1.15 ? 2 : 3);

const BOARD: [BoardKey, string][] = [
  ["playtimeSeconds", "die meiste Spielzeit"],
  ["diamonds", "die meisten Diamanten auf der Diabank"],
  ["deaths", "die meisten Tode"],
  ["blocksBroken", "die meisten Blöcke abgebaut"],
  ["mobsKilled", "die meisten Mobs getötet"],
  ["distance", "die weiteste Strecke zurückgelegt"],
  ["damageDealt", "den meisten Schaden verteilt"],
  ["totemsUsed", "die meisten Totems benutzt"],
  ["foodEaten", "am meisten gegessen"],
];
const BOARD_SHORT: Record<BoardKey, string> = {
  playtimeSeconds: "Spielzeit",
  diamonds: "Diabank",
  deaths: "Tode",
  blocksBroken: "abgebaute Blöcke",
  mobsKilled: "getötete Mobs",
  distance: "Strecke",
  damageDealt: "Schaden",
  totemsUsed: "Totems",
  foodEaten: "Gegessenes",
};
/** Weitere Statistiken aus /api/player (detail.stats) */
const EXTRA: [string, string, string][] = [
  ["jumps", "ist am häufigsten gesprungen", "Sprünge"],
  ["blocksPlaced", "hat die meisten Blöcke gesetzt", "Blöcke gesetzt"],
  ["chestsOpened", "hat die meisten Kisten geöffnet", "Kisten"],
  ["itemsCrafted", "hat am meisten hergestellt", "hergestellt"],
  ["animalsBred", "hat die meisten Tiere gezüchtet", "Tiere"],
  ["tradedWithVillagers", "hat am meisten mit Dorfbewohnern gehandelt", "Handel"],
  ["bellsRung", "hat am häufigsten Glocken geläutet", "Glocken"],
  ["fishCaught", "hat die meisten Fische gefangen", "Fische"],
  ["itemsEnchanted", "hat am meisten verzaubert", "Verzauberungen"],
  ["raidsWon", "hat die meisten Überfälle abgewehrt", "Überfälle"],
];

async function build(players: Record<string, PlayerState>): Promise<QuizQ[]> {
  const out: QuizQ[] = [];
  const all = Object.values(players);
  const P = (id: string) => players[id];
  const who = (id: string, value?: string): QuizOpt => ({ label: P(id)?.name ?? id, id, uuid: P(id)?.uuid, value });
  const about = (id: string) => ({ id, uuid: P(id)?.uuid, name: P(id)?.name ?? id });
  const known = all.filter((p) => (p.stats.playtimeSeconds ?? 0) > 20 * 3600);

  /** „Wer hat am meisten …?“ aus einer Rangliste [id, Wert] */
  const topQ = (kind: string, cat: QuizCat, q: string, rows: [string, number][], fmt: (v: number) => string, more?: string, fixed?: 1 | 2 | 3) => {
    const r = rows.filter(([id, v]) => P(id) && v > 0).sort((a, b) => b[1] - a[1]);
    if (r.length < 4) return;
    const others = sample(r.slice(1, 8), 3);
    out.push({ kind, cat, level: fixed ?? levelOf(r[0][1], r[1][1]), q, opts: [r[0], ...others].map(([id, v]) => who(id, fmt(v))), more });
  };

  /** Zuordnen: 4 Paare [links, rechts] mit lauter verschiedenen rechten Werten */
  const matchQ = (kind: string, cat: QuizCat, q: string, rows: [QuizOpt, string][], level: 1 | 2 | 3, more?: string, faces?: boolean) => {
    const seen = new Set<string>();
    const pick: [QuizOpt, string][] = [];
    for (const r of shuffle(rows)) {
      if (seen.has(r[1]) || pick.some(([l]) => l.label === r[0].label)) continue;
      seen.add(r[1]);
      pick.push(r);
      if (pick.length === 4) break;
    }
    if (pick.length === 4) out.push({ kind, cat, level, q, opts: [], pairs: pick.map(([left, right]) => ({ left, right })), more, ...(faces && { faces }) });
  };
  /** Sortieren: 4 Spieler, deren Werte sich deutlich unterscheiden (≥ 10 %), größter zuerst */
  const sortQ = (kind: string, cat: QuizCat, q: string, rows: [string, number][], fmt: (v: number) => string, more?: string) => {
    const pool = shuffle(rows.filter(([id, v]) => P(id) && v > 0));
    const pick: [string, number][] = [];
    for (const r of pool) {
      if (pick.some(([, v]) => Math.max(v, r[1]) / Math.min(v, r[1]) < 1.1)) continue;
      pick.push(r);
      if (pick.length === 4) break;
    }
    if (pick.length < 4) return;
    pick.sort((a, b) => b[1] - a[1]);
    out.push({ kind, cat, level: 3, q, opts: [], sorted: true, pairs: pick.map(([id, v], i) => ({ left: who(id, fmt(v)), right: `${i + 1}.` })), more });
  };
  /**
   * Zahl raten: echter Wert plus drei erfundene, deren Abstand zufällig ist; der echte steht der Größe nach zufällig an
   * Platz 1–4 (nie immer der größte/kleinste/mittlere). Erfundene Werte sind nicht rund, damit Runden nichts verraten.
   * int: ganze Zahlen (sonst eine Nachkommastelle). Kleine Werte bekommen feste Schritte statt Faktoren.
   */
  const numOpts = (v: number, fmt: (v: number) => string, int = true): { opts: QuizOpt[]; level: 1 | 2 | 3 } | null => {
    const r = (x: number) => (int ? Math.round(x) : Math.round(x * 10) / 10);
    v = r(v);
    if (v <= 0) return null;
    const hard = Math.random() < 0.35;
    const [lo, hi] = hard ? [1.15, 1.45] : [1.3, 2.1];
    const small = int && v < 12;
    // so viele Werte unterhalb wie möglich bzw. gewürfelt
    let below = Math.floor(Math.random() * 4);
    if (small) below = Math.min(below, v - 1);
    const vals = new Set<number>([v]);
    let x = v;
    for (let i = 0; i < below; i++) {
      x = small ? x - Math.max(1, Math.round(v * (0.15 + Math.random() * 0.25))) : x / (lo + Math.random() * (hi - lo));
      const y = r(x * (1 + (Math.random() - 0.5) * 0.04));
      if (y > 0 && !vals.has(y)) vals.add(y);
    }
    x = v;
    while (vals.size < 4) {
      x = small ? x + Math.max(1, Math.round(v * (0.2 + Math.random() * 0.4))) : x * (lo + Math.random() * (hi - lo));
      const y = r(x * (1 + (Math.random() - 0.5) * 0.04));
      if (!vals.has(y)) vals.add(y);
    }
    const labels = [...vals].map(fmt);
    if (new Set(labels).size < 4) return null; // Format macht Werte gleich (z. B. Rundung)
    return { opts: labels.map((label) => ({ label })), level: hard ? 3 : 2 };
  };
  /** Zahl-Fragen für n zufällige Spieler einer Liste [id, Wert] (je Spieler eine eigene Frage) */
  const numQ = (kind: string, cat: QuizCat, q: (name: string) => string, rows: [string, number][], fmt: (v: number) => string, n = 2, more?: (id: string) => string, int = true) => {
    for (const [id, v] of sample(rows.filter(([id, v]) => P(id) && v > 0), n)) {
      const o = numOpts(v, fmt, int);
      if (o) out.push({ kind: `zahl-${kind}`, cat, level: o.level, q: q(P(id)!.name), about: about(id), opts: o.opts, more: more?.(id) ?? `/spieler/${id}` });
    }
  };
  /** Wer gehört NICHT dazu: 3 aus der Liste, 1 aktiver Spieler, der nicht darin vorkommt */
  const notQ = (kind: string, cat: QuizCat, pid: string, q: string, partners: [string, number][], fmt: (v: number) => string, more?: string) => {
    const inList = new Set(partners.map(([t]) => t));
    const ins = sample(partners.filter(([t]) => P(t) && t !== pid), 3);
    const [odd] = sample(known.filter((x) => x.id !== pid && !inList.has(x.id)), 1);
    if (ins.length < 3 || !odd) return;
    out.push({ kind, cat, level: 2, q, about: about(pid), opts: [who(odd.id, "nie"), ...ins.map(([t, v]) => who(t, fmt(v)))], more });
  };

  // ---------- Server: Ranglisten, Duelle, Summen
  for (const [k, text] of BOARD)
    topQ(`board-${k}`, "server", `Wer hat ${text}?`, all.map((p) => [p.id, p.stats[k] ?? 0]), (v) => boardValue(k, v), `/bestenlisten`);
  for (const [k, text, unit] of EXTRA)
    topQ(`extra-${k}`, "server", `Wer ${text}?`, all.map((p) => [p.id, Number(p.detail?.stats?.[k] ?? 0)]), (v) => `${num(v)} ${unit}`);
  for (let i = 0; i < 12; i++) {
    const [k] = BOARD[Math.floor(Math.random() * BOARD.length)];
    const [a, b] = sample(known, 2);
    const va = a.stats[k] ?? 0, vb = b.stats[k] ?? 0;
    if (!va || !vb || va === vb) continue;
    const [w, l] = va > vb ? [a, b] : [b, a];
    const lv = levelOf(Math.max(va, vb), Math.min(va, vb));
    out.push({ kind: `duell-${k}`, cat: "server", level: lv === 1 ? 1 : 2, q: `Wer hat mehr ${BOARD_SHORT[k]}?`, opts: [who(w.id, boardValue(k, w.stats[k]!)), who(l.id, boardValue(k, l.stats[k]!))] });
  }
  const sum = (k: BoardKey) => all.reduce((s, p) => s + (p.stats[k] ?? 0), 0);
  const guessNum = (kind: string, cat: QuizCat, q: string, v: number, fmt: (v: number) => string, level: 1 | 2 | 3 = 2) => {
    // Summen: grob gerundet (2 Stellen), Abstände wie bei den Zahl-Fragen
    const m = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(1, v))) - 1));
    const o = numOpts(v / m, (x) => fmt(x * m));
    if (o) out.push({ kind, cat, level: Math.max(level, o.level) as 1 | 2 | 3, q, opts: o.opts });
  };
  guessNum("summe-zeit", "server", "Wie viele Stunden haben alle zusammen gespielt?", sum("playtimeSeconds") / 3600, (v) => `${num(v)} h`);
  guessNum("summe-dia", "server", "Wie viele Diamanten liegen bei allen zusammen auf der Diabank?", sum("diamonds"), num);
  guessNum("summe-tode", "tode", "Wie oft sind alle zusammen gestorben?", sum("deaths"), num);
  guessNum("summe-bloecke", "server", "Wie viele Blöcke haben alle zusammen abgebaut?", sum("blocksBroken"), num, 3);
  guessNum("summe-mobs", "server", "Wie viele Mobs haben alle zusammen getötet?", sum("mobsKilled"), num, 3);
  guessNum("summe-km", "server", "Wie viele Kilometer sind alle zusammen gelaufen, geflogen und geschwommen?", sum("distance") / 1000, (v) => `${num(v)} km`, 3);
  // pro Spielstunde (nur wer mindestens 20 h gespielt hat), damit nicht immer die Vielspieler gewinnen
  const perHour = (k: BoardKey) => known.map((p) => [p.id, (p.stats[k] ?? 0) / ((p.stats.playtimeSeconds ?? 1) / 3600)] as [string, number]);
  topQ("rate-dia", "server", "Wer zahlt pro Spielstunde die meisten Diamanten auf die Diabank ein?", perHour("diamonds"), (v) => `${num(Math.round(v * 10) / 10)} pro h`, "/bestenlisten");
  topQ("rate-tode", "tode", "Wer stirbt pro Spielstunde am häufigsten?", perHour("deaths"), (v) => `${num(Math.round(v * 100) / 100)} pro h`, "/tode");
  topQ("rate-mobs", "server", "Wer tötet pro Spielstunde die meisten Mobs?", perHour("mobsKilled"), (v) => `${num(Math.round(v))} pro h`, "/bestenlisten");
  // ---------- Zahlen raten: alle Statistiken je Spieler
  const st = (k: string) => known.map((p) => [p.id, Number(p.detail?.stats?.[k] ?? 0)] as [string, number]);
  const bs = (k: BoardKey) => known.map((p) => [p.id, p.stats[k] ?? 0] as [string, number]);
  numQ("zeit", "server", (n) => `Wie viele Stunden hat ${n} gespielt?`, bs("playtimeSeconds").map(([id, v]) => [id, v / 3600]), (v) => `${num(v)} h`);
  numQ("dia", "server", (n) => `Wie viele Diamanten hat ${n} auf der Diabank?`, bs("diamonds"), num);
  numQ("tode", "tode", (n) => `Wie oft ist ${n} gestorben?`, bs("deaths"), num);
  numQ("bloecke", "server", (n) => `Wie viele Blöcke hat ${n} abgebaut?`, bs("blocksBroken"), num);
  numQ("mobs", "server", (n) => `Wie viele Mobs hat ${n} getötet?`, bs("mobsKilled"), num);
  numQ("km", "server", (n) => `Wie viele Kilometer hat ${n} zurückgelegt?`, bs("distance").map(([id, v]) => [id, v / 1000]), (v) => `${num(v)} km`, 2, undefined, false);
  numQ("schaden", "server", (n) => `Wie viele Herzen Schaden hat ${n} verteilt?`, bs("damageDealt"), (v) => `${num(v)} Herzen`, 2, undefined, false);
  numQ("totems", "server", (n) => `Wie viele Totems hat ${n} benutzt?`, bs("totemsUsed"), num);
  numQ("essen", "server", (n) => `Wie oft hat ${n} gegessen?`, bs("foodEaten"), num);
  numQ("afk", "server", (n) => `Wie viele Stunden stand ${n} AFK herum?`, all.map((p) => [p.id, (p.afkSeconds ?? 0) / 3600] as [string, number]), (v) => `${num(v)} h`);
  const STATS: [string, (n: string) => string, (v: number) => string][] = [
    ["jumps", (n) => `Wie oft ist ${n} gesprungen?`, num],
    ["blocksPlaced", (n) => `Wie viele Blöcke hat ${n} gesetzt?`, num],
    ["chestsOpened", (n) => `Wie oft hat ${n} eine Kiste geöffnet?`, num],
    ["itemsCrafted", (n) => `Wie viele Gegenstände hat ${n} hergestellt?`, num],
    ["itemsDropped", (n) => `Wie viele Gegenstände hat ${n} fallen gelassen?`, num],
    ["itemsPickedUp", (n) => `Wie viele Gegenstände hat ${n} aufgehoben?`, num],
    ["animalsBred", (n) => `Wie viele Tiere hat ${n} gezüchtet?`, num],
    ["animalsKilled", (n) => `Wie viele Tiere hat ${n} getötet?`, num],
    ["tradedWithVillagers", (n) => `Wie oft hat ${n} mit Dorfbewohnern gehandelt?`, num],
    ["fishCaught", (n) => `Wie viele Fische hat ${n} geangelt?`, num],
    ["itemsEnchanted", (n) => `Wie oft hat ${n} etwas verzaubert?`, num],
    ["bellsRung", (n) => `Wie oft hat ${n} eine Glocke geläutet?`, num],
    ["raidsWon", (n) => `Wie viele Überfälle hat ${n} abgewehrt?`, num],
  ];
  for (const [k, q, fmt] of STATS) numQ(k, "server", q, st(k), fmt);
  numQ("schleichen", "server", (n) => `Wie viele Minuten ist ${n} geschlichen?`, st("sneakSeconds").map(([id, v]) => [id, v / 60]), (v) => `${num(v)} min`);
  // einzelne Blöcke, Mobs und Tiere aus den Top-Listen der Spieler
  const TOP_Q: [string, (item: string, n: string) => string][] = [
    ["blocksBroken", (i, n) => `Wie viel ${i} hat ${n} abgebaut?`],
    ["blocksPlaced", (i, n) => `Wie viel ${i} hat ${n} gesetzt?`],
    ["mobsKilled", (i, n) => `Wie viele „${i}“ hat ${n} getötet?`],
    ["animalsKilled", (i, n) => `Wie viele „${i}“ hat ${n} getötet?`],
  ];
  for (const [k, q] of TOP_Q)
    for (const p of sample(known.filter((x) => (x.detail?.tops?.[k]?.length ?? 0) >= 3), 4)) {
      const [t] = sample(p.detail!.tops[k].filter((t) => t.count >= 3), 1);
      const o = t && numOpts(t.count, num);
      if (o) out.push({ kind: `zahl-item-${k}-${t.key}`, cat: "server", level: o.level, q: q(t.name, p.name), about: about(p.id), opts: o.opts, more: `/spieler/${p.id}` });
    }
  sortQ("sort-zeit", "server", "Sortiere nach Spielzeit (meiste zuerst)", known.map((p) => [p.id, p.stats.playtimeSeconds ?? 0]), (v) => boardValue("playtimeSeconds", v), "/bestenlisten");
  sortQ("sort-dia", "server", "Sortiere nach Diabank (meiste zuerst)", known.map((p) => [p.id, p.stats.diamonds ?? 0]), num, "/bestenlisten");
  sortQ("sort-tode", "tode", "Sortiere nach Toden (meiste zuerst)", known.map((p) => [p.id, p.stats.deaths ?? 0]), num, "/tode");
  {
    const k = (["diamonds", "deaths", "playtimeSeconds", "mobsKilled"] as BoardKey[])[Math.floor(Math.random() * 4)];
    matchQ(`match-${k}`, "server", `Ordne zu: ${BOARD_SHORT[k]}`, known.map((p) => [who(p.id), boardValue(k, p.stats[k] ?? 0)] as [QuizOpt, string]).filter(([, v]) => v !== "0"), 3, "/bestenlisten");
  }
  matchQ("match-kopf", "server", "Ordne die Köpfe den Namen zu", known.filter((p) => p.uuid).map((p) => [{ label: p.name, id: p.id, uuid: p.uuid }, p.name] as [QuizOpt, string]), 2, undefined, true);
  matchQ("match-mob", "server", "Ordne zu: am häufigsten getötetes Monster", known.filter((p) => p.detail?.tops?.mobsKilled?.length).map((p) => [who(p.id), p.detail!.tops.mobsKilled[0].name] as [QuizOpt, string]), 3);
  topQ("afk", "server", "Wer stand am längsten AFK herum?", all.map((p) => [p.id, p.afkSeconds ?? 0]), (v) => `${num(Math.round(v / 3600))} h`, undefined);
  topQ("amstueck", "server", "Wer hat am längsten am Stück gespielt?", all.map((p) => [p.id, p.longestSession ?? 0]), (v) => `${num(Math.round(v / 3600))} h`);

  // Lieblingsblock und -monster einzelner Spieler
  const TOPS: [string, string][] = [
    ["blocksBroken", "Welchen Block hat {n} am meisten abgebaut?"],
    ["mobsKilled", "Welches Monster hat {n} am häufigsten getötet?"],
    ["blocksPlaced", "Welchen Block hat {n} am meisten gesetzt?"],
  ];
  for (const [k, q] of TOPS) {
    const names = new Set<string>();
    for (const p of all) for (const t of p.detail?.tops?.[k]?.slice(0, 3) ?? []) names.add(t.name);
    for (const p of sample(known.filter((x) => (x.detail?.tops?.[k]?.length ?? 0) >= 2), 4)) {
      const tops = p.detail!.tops[k];
      const own = new Set(tops.slice(0, 4).map((t) => t.name));
      const wrong = sample([...names].filter((n) => !own.has(n)), 3);
      if (wrong.length < 3) continue;
      out.push({ kind: `top-${k}`, cat: "server", level: 3, q: q.replace("{n}", p.name), about: about(p.id), opts: [{ label: tops[0].name, value: `${num(tops[0].count)}×` }, ...wrong.map((label) => ({ label }))] });
    }
  }

  // Kopf-Rätsel
  for (const p of sample(known.filter((x) => x.uuid), 6)) {
    const wrong = sample(known.filter((x) => x.id !== p.id), 3);
    out.push({ kind: "kopf", cat: "server", level: 1, q: "Wessen Kopf ist das?", face: { id: p.id, uuid: p.uuid }, opts: [p, ...wrong].map((x) => ({ label: x.name })) });
  }

  // ---------- Tode
  const deaths = await getDeaths().catch(() => []);
  if (deaths.length) {
    const byKiller = new Map<string, number>();
    const byMob = new Map<string, number>();
    const byCause = new Map<string, number>();
    const byDay = new Map<string, number>();
    const byWeekday = new Map<string, number>();
    const victims = new Map<string, Map<string, number>>();
    const perPlayer = new Map<string, Map<string, number>>();
    for (const d of deaths) {
      if (d.killer && d.cause === "pvp") byKiller.set(d.killer, (byKiller.get(d.killer) ?? 0) + 1);
      if (d.mob && d.cause === "mob") byMob.set(d.mob, (byMob.get(d.mob) ?? 0) + 1);
      if (d.cause && d.cause !== "other") {
        byCause.set(d.cause, (byCause.get(d.cause) ?? 0) + d.n);
        const m = perPlayer.get(d.player) ?? perPlayer.set(d.player, new Map()).get(d.player)!;
        m.set(d.cause, (m.get(d.cause) ?? 0) + 1);
      }
      const day = new Date(d.at).toLocaleDateString("de-DE", { day: "numeric", month: "long", timeZone: "Europe/Berlin" });
      byDay.set(day, (byDay.get(day) ?? 0) + d.n);
      const wd = new Date(d.at).toLocaleDateString("de-DE", { weekday: "long", timeZone: "Europe/Berlin" });
      byWeekday.set(wd, (byWeekday.get(wd) ?? 0) + d.n);
      if (d.killer && d.cause === "pvp" && d.killer !== d.player) {
        const m = victims.get(d.killer) ?? victims.set(d.killer, new Map()).get(d.killer)!;
        m.set(d.player, (m.get(d.player) ?? 0) + 1);
      }
    }
    topQ("pvp", "tode", "Wer hat die meisten anderen Spieler getötet?", [...byKiller], (v) => `${num(v)} Kills`, "/tode");
    const label = (c: string) => CAUSES.find((x) => x.key === c)?.label ?? c;
    const things = (kind: string, q: string, m: Map<string, number>, fmt: (k: string) => string, fixed?: 1 | 2 | 3) => {
      const r = [...m].sort((a, b) => b[1] - a[1]);
      if (r.length < 4) return;
      out.push({ kind, cat: "tode", level: fixed ?? levelOf(r[0][1], r[1][1]), q, opts: [r[0], ...sample(r.slice(1, 8), 3)].map(([k, v]) => ({ label: fmt(k), value: `${num(v)}×` })), more: "/tode" });
    };
    things("mob", "Welches Monster hat die meisten Spieler getötet?", byMob, (k) => k);
    things("ursache", "Woran sterben die meisten?", byCause, label);
    things("todestag", "An welchem Tag starben die meisten?", byDay, (k) => k, 3);
    things("todes-wochentag", "An welchem Wochentag wird am meisten gestorben?", byWeekday, (k) => k, 3);
    for (const [pid, m] of sample([...victims].filter(([id, m]) => P(id) && [...m.values()].reduce((s, x) => s + x, 0) >= 3), 3)) {
      const r = [...m].filter(([v]) => P(v)).sort((a, b) => b[1] - a[1]);
      if (!r.length || r[0][1] === r[1]?.[1]) continue;
      const wrong = [...r.slice(1).map(([v]) => v), ...sample(known.map((x) => x.id), 8)].filter((v, i, a) => v !== pid && v !== r[0][0] && a.indexOf(v) === i).slice(0, 3);
      out.push({ kind: "pvp-opfer", cat: "tode", level: 2, q: `Wen hat ${P(pid)!.name} am häufigsten getötet?`, about: about(pid), opts: [r[0][0], ...wrong].map((v) => who(v, `${num(m.get(v) ?? 0)}×`)), more: `/tode?spieler=${pid}` });
    }
    {
      const main = [...perPlayer].filter(([id, m]) => P(id) && [...m.values()].reduce((s, x) => s + x, 0) >= 5).flatMap(([id, m]) => {
        const r = [...m].sort((a, b) => b[1] - a[1]);
        return r.length && r[0][1] !== r[1]?.[1] ? [[who(id), label(r[0][0])] as [QuizOpt, string]] : [];
      });
      matchQ("match-ursache", "tode", "Ordne zu: häufigste Todesursache", main, 3, "/tode");
    }
    for (const [pid, m] of sample([...perPlayer].filter(([id, m]) => P(id) && [...m.values()].reduce((s, x) => s + x, 0) >= 6), 4)) {
      const r = [...m].sort((a, b) => b[1] - a[1]);
      if (r.length < 2 || r[0][1] === r[1][1]) continue;
      const wrong = sample(CAUSES.map((x) => x.key as string).filter((c) => c !== r[0][0] && c !== "other"), 3);
      out.push({ kind: "ursache-spieler", cat: "tode", level: 2, q: `Woran ist ${P(pid)!.name} am häufigsten gestorben?`, about: about(pid), opts: [{ label: label(r[0][0]), value: `${num(r[0][1])}×` }, ...wrong.map((c) => ({ label: label(c), value: m.get(c) ? `${num(m.get(c)!)}×` : "0×" }))], more: `/tode?spieler=${pid}` });
    }
  }

  // ---------- Fortschritte: wer war zuerst?
  const adv = await getAdvancementOverview(players).catch(() => null);
  if (adv) {
    const cands = Object.entries(adv.advs).filter(([id, a]) => a.first.length >= 3 && a.got >= 4 && ADV_BY_ID.get(id)?.parent);
    for (const [id, a] of sample(cands, 8)) {
      const firsts = a.first.map((f) => f.player).filter((p) => P(p));
      const rest = sample(known.map((p) => p.id).filter((p) => !firsts.includes(p)), 3 - Math.min(2, firsts.length - 1));
      const opts = [...firsts.slice(0, 3), ...rest].slice(0, 4);
      if (opts.length < 4) continue;
      const when = (pid: string) => {
        const f = a.first.find((x) => x.player === pid);
        return f ? new Date(f.at).toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }) : undefined;
      };
      out.push({ kind: "adv-erster", cat: "fortschritte", level: 3, q: `Wer hat „${ADV_BY_ID.get(id)!.title}“ als Erster geschafft?`, opts: opts.map((p) => who(p, when(p))), more: "/fortschritte", facts: [`adv-erster:${ADV_BY_ID.get(id)!.title}`] });
    }
    matchQ("match-adv", "fortschritte", "Ordne zu: Wer hat diesen Fortschritt als Erster geschafft?",
      cands.flatMap(([id, a]) => (a.first[0] && P(a.first[0].player) ? [[{ label: ADV_BY_ID.get(id)!.title }, P(a.first[0].player)!.name] as [QuizOpt, string]] : [])), 3, "/fortschritte");
    numQ("adv", "fortschritte", (n) => `Wie viele Fortschritte hat ${n} geschafft?`, adv.players.map((r) => [r.id, r.got]), num, 2, () => "/fortschritte");
    topQ("adv-meiste", "fortschritte", "Wer hat die meisten Fortschritte?", adv.players.map((r) => [r.id, r.got]), (v) => `${num(v)}`, "/fortschritte");
    const rare = Object.entries(adv.advs).filter(([, a]) => a.got >= 1).sort((a, b) => a[1].got - b[1].got);
    if (rare.length > 10) {
      const common = sample(rare.slice(-30), 3);
      out.push({ kind: "adv-selten", cat: "fortschritte", level: 2, q: "Welchen Fortschritt haben die wenigsten?", opts: [rare[0], ...common].map(([id, a]) => ({ label: ADV_BY_ID.get(id)!.title, value: `${num(a.got)} Spieler` })), more: "/fortschritte" });
    }
  }

  // ---------- Twitch: nur Streams, in denen CraftAttack gespielt wurde (Spieler während des VODs online auf dem Server);
  // keine Kanalwerte wie Follower
  topQ("peak", "twitch", "Wer hatte die meisten Zuschauer gleichzeitig auf CraftAttack?", all.map((p) => [p.id, p.peakViewersOnServer ?? 0]), (v) => `${num(v)} Zuschauer`, "/twitch");
  topQ("streamzeit", "twitch", "Wer hat am längsten CraftAttack gestreamt?", all.map((p) => [p.id, p.streamOnServerSeconds ?? 0]), (v) => `${num(Math.round(v / 3600))} h`, "/twitch");
  const db = await getDb();
  const CA_VODS = `SELECT v.player, v.created_at, v.duration_s FROM twitch_vods v WHERE v.created_at >= '2026-10-10'
    AND EXISTS (SELECT 1 FROM player_history h WHERE h.player = v.player AND h.online AND h.at BETWEEN v.created_at AND v.created_at + make_interval(secs => v.duration_s))`;
  const [clips, raids, topClips, vods] = await Promise.all([
    db.query<{ player: string; n: number }>(`SELECT player, count(*)::int AS n FROM twitch_clips WHERE on_server GROUP BY player`).catch(() => ({ rows: [] })),
    db.query<{ player: string; target: string; n: number }>(
      `WITH ca AS (${CA_VODS})
       SELECT player, meta->>'raidTargetPlayerId' AS target, count(*)::int AS n FROM events e WHERE type = 'raid' AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL
         AND EXISTS (SELECT 1 FROM ca WHERE ca.player = e.player AND e.at BETWEEN ca.created_at AND ca.created_at + make_interval(secs => ca.duration_s) + interval '20 minutes')
       GROUP BY 1, 2`,
    ).catch(() => ({ rows: [] })),
    db.query<{ player: string; title: string; views: number; url: string }>(`SELECT player, title, view_count AS views, url FROM twitch_clips WHERE on_server ORDER BY view_count DESC LIMIT 60`).catch(() => ({ rows: [] })),
    // je Spieler: längster Stream, Streams nach Startzeit (Berlin) morgens/mittags/abends/nachts
    db.query<{ player: string; longest: number; n: number; m: number; d: number; a: number; x: number }>(
      `SELECT player, max(duration_s)::int AS longest, count(*)::int AS n,
         count(*) FILTER (WHERE h >= 6 AND h < 12)::int AS m, count(*) FILTER (WHERE h >= 12 AND h < 17)::int AS d,
         count(*) FILTER (WHERE h >= 17 AND h < 22)::int AS a, count(*) FILTER (WHERE h >= 22 OR h < 6)::int AS x
       FROM (SELECT player, duration_s, extract(hour FROM created_at AT TIME ZONE 'Europe/Berlin') AS h FROM (${CA_VODS}) ca) v GROUP BY player`,
    ).catch(() => ({ rows: [] })),
  ]);
  /** Kommt der Name (Anzeigename, Twitch, ID) im Titel vor? Dann wäre die Frage verraten */
  const named = (pid: string, title: string) => {
    const t = title.toLowerCase();
    const names = [P(pid)?.name, P(pid)?.twitchLogin, pid].filter((n): n is string => !!n && n.length >= 3).map((n) => n.toLowerCase());
    if (names.some((n) => t.includes(n))) return true;
    // auch Kurzformen („Gtime“ für GTimeTV): ein Wort ab 4 Zeichen, mit dem ein Name beginnt
    const words = t.split(/[^a-z0-9äöüß_]+/).filter((w) => w.length >= 4);
    return words.some((w) => names.some((n) => n.startsWith(w)));
  };
  const titleQ = (kind: "clip-titel" | "yt-titel", cat: QuizCat, q: (t: string) => string, rows: { player: string; title: string; value: string; href?: string }[], n: number, more: string) => {
    const pool = rows.filter((r) => P(r.player) && r.title.trim().length >= 8 && !named(r.player, r.title));
    const seen = new Set<string>();
    for (const r of sample(pool.slice(0, 40), pool.length)) {
      if (seen.size >= n) break;
      if (seen.has(r.player)) continue;
      const wrong = sample([...new Set(pool.map((x) => x.player))].filter((x) => x !== r.player), 3);
      if (wrong.length < 3) break;
      seen.add(r.player);
      out.push({ kind, cat, level: 2, q: q(r.title.trim()), opts: [who(r.player, r.value), ...wrong.map((x) => who(x))], more,
        ...(r.href && { media: { href: r.href, label: kind === "clip-titel" ? "Clip ansehen" : "Video ansehen" } }), facts: [`${kind === "clip-titel" ? "clip" : "video"}:${r.title.trim()}`] });
    }
  };
  titleQ("clip-titel", "twitch", (t) => `Aus wessen Stream stammt der Clip „${t}“?`, topClips.rows.map((r) => ({ ...r, value: `${num(r.views)} Aufrufe`, href: r.url })), 4, "/twitch/clips");
  {
    const pool = topClips.rows.filter((r) => P(r.player) && r.title.trim().length >= 8 && !named(r.player, r.title));
    matchQ("match-clip", "twitch", "Ordne die Clips den Streams zu", pool.slice(0, 40).map((r) => [{ label: `„${r.title.trim()}“` }, P(r.player)!.name] as [QuizOpt, string]), 3, "/twitch/clips");
  }
  numQ("peak", "twitch", (n) => `Wie viele Zuschauer hatte ${n} höchstens gleichzeitig auf CraftAttack?`, all.map((p) => [p.id, p.peakViewersOnServer ?? 0]), num, 2, () => "/twitch");
  numQ("streamzeit", "twitch", (n) => `Wie viele Stunden hat ${n} CraftAttack gestreamt?`, all.map((p) => [p.id, (p.streamOnServerSeconds ?? 0) / 3600]), (v) => `${num(v)} h`, 2, () => "/twitch");
  numQ("streams", "twitch", (n) => `Wie viele CraftAttack-Streams hatte ${n}?`, vods.rows.map((r) => [r.player, r.n]), num, 2, () => "/twitch");
  numQ("laengster", "twitch", (n) => `Wie viele Stunden dauerte der längste CraftAttack-Stream von ${n}?`, vods.rows.map((r) => [r.player, r.longest / 3600]), (v) => `${num(v)} h`, 2, () => "/twitch", false);
  numQ("clips", "twitch", (n) => `Wie viele CraftAttack-Clips gibt es von ${n}?`, clips.rows.map((r) => [r.player, r.n]), num, 2, () => "/twitch/clips");
  topQ("laengster-stream", "twitch", "Wer hatte den längsten einzelnen CraftAttack-Stream?", vods.rows.map((r) => [r.player, r.longest]), (v) => `${num(Math.round(v / 3600))} h`, "/twitch");
  const SLOTS = [["m", "morgens (6–12 Uhr)"], ["d", "mittags (12–17 Uhr)"], ["a", "abends (17–22 Uhr)"], ["x", "nachts (22–6 Uhr)"]] as const;
  {
    const habit = vods.rows.filter((r) => P(r.player) && r.n >= 8).flatMap((r) => {
      const c = SLOTS.map(([k, label]) => [label, r[k]] as [string, number]).sort((a, b) => b[1] - a[1]);
      return c[0][1] >= r.n * 0.5 && c[0][1] >= c[1][1] * 2 ? [[who(r.player), c[0][0].replace(/ \(.*/, "")] as [QuizOpt, string]] : [];
    });
    matchQ("match-uhrzeit", "twitch", "Ordne zu: Wann streamen sie CraftAttack meistens?", habit, 3, "/twitch");
  }
  for (const r of sample(vods.rows.filter((r) => P(r.player) && r.n >= 8), 12)) {
    const c = SLOTS.map(([k, label]) => [label, r[k]] as [string, number]).sort((a, b) => b[1] - a[1]);
    if (c[0][1] < r.n * 0.5 || c[0][1] < c[1][1] * 2) continue; // nur eindeutige Gewohnheiten
    out.push({ kind: "stream-uhrzeit", cat: "twitch", level: 2, q: `Wann startet ${P(r.player)!.name} meistens den CraftAttack-Stream?`, about: about(r.player), opts: c.map(([label, n]) => ({ label, value: `${num(n)} von ${num(r.n)}` })), more: `/spieler/${r.player}` });
    if (out.filter((q) => q.kind === "stream-uhrzeit").length >= 4) break;
  }
  // Gemeinsam gestreamt (Stream Together): vorerst keine Fragen (Nutzerwunsch 15.12.)
  guessNum("summe-stream", "twitch", "Wie viele Stunden wurde CraftAttack insgesamt gestreamt?", all.reduce((s, p) => s + (p.streamOnServerSeconds ?? 0), 0) / 3600, (v) => `${num(v)} h`);
  topQ("clips", "twitch", "Von wessen Streams gibt es die meisten CraftAttack-Clips?", clips.rows.map((r) => [r.player, r.n]), (v) => `${num(v)} Clips`, "/twitch/clips");
  const sent = new Map<string, number>();
  const recv = new Map<string, number>();
  const pairs = new Map<string, [string, number][]>();
  for (const r of raids.rows) {
    sent.set(r.player, (sent.get(r.player) ?? 0) + r.n);
    recv.set(r.target, (recv.get(r.target) ?? 0) + r.n);
    (pairs.get(r.player) ?? pairs.set(r.player, []).get(r.player)!).push([r.target, r.n]);
  }
  numQ("raids", "twitch", (n) => `Wie oft hat ${n} andere geraidet?`, [...sent], num, 2, () => "/raids");
  numQ("geraidet", "twitch", (n) => `Wie oft wurde ${n} geraidet?`, [...recv], num, 2, () => "/raids");
  topQ("raids-gesendet", "twitch", "Wer hat am häufigsten andere geraidet?", [...sent], (v) => `${num(v)} Raids`, "/raids");
  topQ("raids-bekommen", "twitch", "Wer wurde am häufigsten geraidet?", [...recv], (v) => `${num(v)} Raids`, "/raids");
  for (const [pid, list] of sample([...pairs].filter(([id, l]) => P(id) && l.length >= 3), 4)) {
    const r = list.filter(([t]) => P(t)).sort((a, b) => b[1] - a[1]);
    if (r.length < 2 || r[0][1] === r[1][1]) continue;
    const pool = r.slice(1).map(([t]) => t);
    const wrong = [...pool, ...sample(known.map((x) => x.id), 6)].filter((t, i, a) => t !== pid && t !== r[0][0] && a.indexOf(t) === i).slice(0, 3);
    const n = new Map(r);
    out.push({ kind: "raid-ziel", cat: "twitch", level: 2, q: `Wen hat ${P(pid)!.name} am häufigsten geraidet?`, about: about(pid), opts: [r[0][0], ...wrong].map((t) => who(t, `${num(n.get(t) ?? 0)}×`)), more: `/raids` });
  }

  // ---------- YouTube
  const yt = await getYoutubePage().catch(() => null);
  if (yt) {
    const views = new Map<string, number>();
    const uploads = new Map<string, number>();
    for (const v of yt.videos) {
      views.set(v.player, (views.get(v.player) ?? 0) + Number(v.views));
      uploads.set(v.player, (uploads.get(v.player) ?? 0) + 1);
    }
    numQ("yt-views", "youtube", (n) => `Wie oft wurden die CraftAttack-Videos von ${n} insgesamt angesehen?`, [...views], num, 2, () => "/youtube");
    numQ("yt-uploads", "youtube", (n) => `Wie viele CraftAttack-Videos hat ${n} hochgeladen?`, [...uploads], num, 2, () => "/youtube/videos");
    for (const v of sample(yt.videos.filter((v) => P(v.player) && Number(v.views) >= 1000 && v.title.trim().length >= 8), 3)) {
      const o = numOpts(Number(v.views), num);
      if (o) out.push({ kind: `zahl-yt-video-${v.id}`, cat: "youtube", level: o.level, q: `Wie oft wurde „${v.title.trim()}“ von ${P(v.player)!.name} angesehen?`, about: about(v.player), opts: o.opts, more: "/youtube/videos",
        media: { href: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`, label: "Video ansehen" }, facts: [`video:${v.title.trim()}`] });
    }
    topQ("yt-views", "youtube", "Wessen CraftAttack-Videos wurden am häufigsten angesehen?", [...views], (v) => `${num(v)} Aufrufe`, "/youtube");
    topQ("yt-uploads", "youtube", "Wer hat die meisten CraftAttack-Videos hochgeladen?", [...uploads], (v) => `${num(v)} Videos`, "/youtube/videos");
    const best = [...yt.videos].sort((a, b) => Number(b.views) - Number(a.views));
    titleQ("yt-titel", "youtube", (t) => `Wer hat das Video „${t}“ hochgeladen?`, best.map((v) => ({ player: v.player, title: v.title, value: `${num(Number(v.views))} Aufrufe`, href: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}` })), 4, "/youtube/videos");
    {
      const pool = best.filter((v) => P(v.player) && v.title.trim().length >= 8 && !named(v.player, v.title));
      matchQ("match-video", "youtube", "Ordne die Videos zu", pool.slice(0, 40).map((v) => [{ label: `„${v.title.trim()}“` }, P(v.player)!.name] as [QuizOpt, string]), 3, "/youtube/videos");
    }
    guessNum("summe-yt", "youtube", "Wie oft wurden alle CraftAttack-Videos zusammen angesehen?", best.reduce((s, v) => s + Number(v.views), 0), num, 3);
    if (best.length > 4) {
      const top = best[0];
      const wrong = sample([...new Set(best.slice(1, 30).map((v) => v.player))].filter((p) => p !== top.player && P(p)), 3);
      if (wrong.length === 3) out.push({ kind: "yt-top", cat: "youtube", level: 2, q: "Von wem ist das meistgesehene CraftAttack-Video?", opts: [who(top.player, `${num(Number(top.views))} Aufrufe`), ...wrong.map((p) => who(p))], more: "/youtube/videos", facts: [`video:${top.title.trim()}`] });
    }
  }

  // ---------- Voicechat
  const [vp, vs] = await Promise.all([loadVoicePairs().catch(() => null), loadVoiceSummary().catch(() => null)]);
  if (vp) {
    const per = new Map<string, [string, number][]>();
    for (const [a, b, s] of vp.pairs) for (const [x, y] of [[a, b], [b, a]] as const) (per.get(x) ?? per.set(x, []).get(x)!).push([y, s]);
    // Sekunden mit mindestens einem anderen in der Gruppe (voice-summary.json), nicht die Summe über die Partner
    const total = new Map<string, number>((vs?.players ?? []).filter((p) => p.hours > 0).map((p) => [p.id, p.hours * 3600]));
    numQ("voice", "voice", (n) => `Wie viele Stunden war ${n} mit anderen im Voicechat?`, [...total].map(([id, v]) => [id, v / 3600]), (v) => `${num(v)} h`, 2, () => "/voicechat");
    topQ("voice-meiste", "voice", "Wer war am längsten mit anderen im Voicechat?", [...total], (v) => `${num(Math.round(v / 3600))} h`, "/voicechat");
    for (const [pid, list] of sample([...per].filter(([id, l]) => P(id) && l.length >= 4), 5)) {
      const r = list.filter(([t]) => P(t)).sort((a, b) => b[1] - a[1]);
      if (r.length < 4) continue;
      const opts = [r[0], ...sample(r.slice(1, 10), 3)];
      notQ("nicht-voice", "voice", pid, `Mit wem war ${P(pid)!.name} NICHT im Voicechat?`, r, (s) => hrs(s / 3600), "/voicechat");
      out.push({ kind: "voice-partner", cat: "voice", level: levelOf(r[0][1], r[1][1]), q: `Mit wem war ${P(pid)!.name} am längsten im Voicechat?`, about: about(pid), opts: opts.map(([t, s]) => who(t, hrs(s / 3600))), more: `/voicechat` });
    }
  }

  // ---------- Welt
  const wt = await getWorldTravel().catch(() => null);
  if (wt) {
    const ps = wt.players.filter((p) => P(p.id) && p.hours >= 5);
    const share = (p: (typeof ps)[number], i: number) => p.dims[i] / Math.max(1, p.dims[0] + p.dims[1] + p.dims[2]);
    topQ("nether", "welt", "Wer war (anteilig) am meisten im Nether?", ps.map((p) => [p.id, share(p, 1)]), (v) => `${Math.round(v * 100)} %`, "/unterwegs");
    topQ("end", "welt", "Wer war (anteilig) am meisten im End?", ps.map((p) => [p.id, share(p, 2)]), (v) => `${Math.round(v * 100)} %`, "/unterwegs");
    topQ("tief", "welt", "Wer war (anteilig) am meisten unter Höhe 0?", ps.map((p) => [p.id, p.heights[0] / Math.max(1, p.heights.reduce((s, x) => s + x, 0))]), (v) => `${Math.round(v * 100)} %`, "/unterwegs");
    numQ("welt-km", "welt", (n) => `Wie viele Kilometer ist ${n} laut Weltkarte gereist?`, ps.map((p) => [p.id, (p.blocks[0] + p.blocks[1] + p.blocks[2]) / 1000]), (v) => `${num(v)} km`, 2, (id) => `/unterwegs?spieler=${id}`);
    topQ("km", "welt", "Wer ist laut Karte am weitesten gereist?", ps.map((p) => [p.id, p.blocks[0] + p.blocks[1] + p.blocks[2]]), (v) => `${num(Math.round(v / 1000))} km`, "/unterwegs");
    const meets = new Map<string, [string, number][]>();
    for (const m of wt.meets)
      for (const [x, y] of [[m.a, m.b], [m.b, m.a]] as const) (meets.get(x) ?? meets.set(x, []).get(x)!).push([y, m.hours]);
    for (const [pid, list] of sample([...meets].filter(([id, l]) => P(id) && l.length >= 4), 4)) {
      const r = list.filter(([t]) => P(t)).sort((a, b) => b[1] - a[1]);
      if (r.length < 4) continue;
      notQ("nicht-treffen", "welt", pid, `Wen hat ${P(pid)!.name} in der Welt NIE getroffen?`, r, hrs, `/unterwegs?spieler=${pid}`);
      out.push({ kind: "treffen", cat: "welt", level: levelOf(r[0][1], r[1][1]), q: `Wen hat ${P(pid)!.name} in der Welt am häufigsten getroffen?`, about: about(pid), opts: [r[0], ...sample(r.slice(1, 10), 3)].map(([t, h]) => who(t, hrs(h))), more: `/unterwegs?spieler=${pid}` });
    }
    if (wt.meets.length > 4) {
      const m = [...wt.meets].sort((a, b) => b.hours - a.hours);
      const pair = (x: (typeof m)[number]) => `${P(x.a)?.name ?? x.a} & ${P(x.b)?.name ?? x.b}`;
      const four = [m[0], ...sample(m.slice(1, 12), 3)];
      out.push({ kind: "paar", cat: "welt", level: levelOf(m[0].hours, m[1].hours), q: "Welche zwei waren in der Welt am meisten zusammen unterwegs?", opts: four.map((x) => ({ label: pair(x), value: hrs(x.hours) })), more: "/unterwegs", facts: four.map((x) => pairFact("treffen-paar", x.a, x.b)) });
    }
  }

  // ---------- Ingame-Chat (wie /ingame-chat)
  const chat = await loadChatIndex().catch(() => null);
  if (chat) {
    const cp = Object.entries(chat.players).filter(([id]) => P(id));
    numQ("chat", "chat", (n) => `Wie viele Nachrichten hat ${n} im Ingame-Chat geschrieben?`, cp.map(([id, c]) => [id, c.n]), num, 2, () => "/ingame-chat");
    topQ("chat-meiste", "chat", "Wer hat im Ingame-Chat am meisten geschrieben?", cp.map(([id, c]) => [id, c.n]), (v) => `${num(v)} Nachrichten`, "/ingame-chat");
    topQ("chat-liege", "chat", "Wer hat am häufigsten „liege wie“ geschrieben?", cp.map(([id, c]) => [id, c.liege]), (v) => `${num(v)}×`, "/ingame-chat");
    topQ("chat-tage", "chat", "Wer hat an den meisten Tagen im Chat geschrieben?", cp.map(([id, c]) => [id, c.days]), (v) => `${num(v)} Tage`, "/ingame-chat");
    const writers = cp.filter(([, c]) => c.n >= 5).map(([id]) => id);
    const quotes = cp.flatMap(([id, c]) =>
      c.some.filter((m) => m.x.length >= 18 && m.x.length <= 90 && m.x.includes(" ") && !/liege wie|lay like/i.test(m.x) && !named(id, m.x)).map((m) => ({ id, m })),
    );
    matchQ("match-chat", "chat", "Ordne zu: Wer hat das geschrieben?", quotes.map(({ id, m }) => [{ label: `„${m.x}“` }, P(id)!.name] as [QuizOpt, string]), 3, "/ingame-chat");
    const used = new Set<string>();
    for (const { id, m } of sample(quotes, quotes.length)) {
      if (used.size >= 6) break;
      if (used.has(id)) continue;
      const wrong = sample(writers.filter((x) => x !== id), 3);
      if (wrong.length < 3) break;
      used.add(id);
      const when = new Date(m.t).toLocaleDateString("de-DE", { day: "numeric", month: "short", timeZone: "Europe/Berlin" });
      out.push({ kind: "chat-zitat", cat: "chat", level: 2, q: `Wer hat im Chat geschrieben: „${m.x}“?`, opts: [who(id, when), ...wrong.map((x) => who(x))], more: "/ingame-chat", facts: [`zitat:${m.x}`] });
    }
  }

  // Präfixe im Ingame-Chat (lib/players/prefixHistory.ts): zuletzt getragenes je Spieler
  const ph = await getPrefixHistory().catch(() => null);
  if (ph) {
    const tag = (k: string) => `[${ph.styles[k].text}]`;
    const cur = Object.entries(ph.players).flatMap(([id, l]) => {
      const k = l.at(-1)?.prefix;
      return k && ph.styles[k] && P(id) ? [[id, k] as [string, string]] : [];
    });
    matchQ("match-praefix", "chat", "Ordne zu: Wer trägt welches Präfix?", cur.map(([id, k]) => [who(id), tag(k)] as [QuizOpt, string]), 2, "/praefixe");
    const size = new Map<string, number>();
    for (const [, k] of cur) size.set(k, (size.get(k) ?? 0) + 1);
    const groups = [...size].sort((a, b) => b[1] - a[1]);
    if (groups.length >= 4 && groups[0][1] > groups[1][1])
      out.push({ kind: "praefix-groesste", cat: "chat", level: 1, q: "Welches Präfix tragen die meisten Spieler?", opts: [groups[0], ...sample(groups.slice(1, 8), 3)].map(([k, n]) => ({ label: tag(k), value: `${num(n)} Spieler` })), more: "/praefixe" });
    for (const [k] of sample(groups.filter(([, n]) => n >= 2), 3)) {
      const m = cur.filter(([, x]) => x === k);
      const wrong = sample(cur.filter(([, x]) => x !== k), 3);
      if (wrong.length === 3) out.push({ kind: "praefix-wer", cat: "chat", level: 2, q: `Wer trägt im Chat ${tag(k)}?`, opts: [who(sample(m, 1)[0][0], tag(k)), ...wrong.map(([id, x]) => who(id, tag(x)))], more: `/praefixe#${k}` });
    }
    const switches = Object.entries(ph.players).filter(([id]) => P(id)).map(([id, l]) => [id, l.length - 1] as [string, number]);
    topQ("praefix-wechsel", "chat", "Wer hat am häufigsten das Präfix gewechselt?", switches, (v) => `${num(v)}×`, "/praefixe#wechsel");
  }

  return out;
}

/** Fragenpool, alle 30 Minuten neu gemischt */
export function getQuizPool(players: Record<string, PlayerState>): Promise<QuizQ[]> {
  return swr("pool", 30 * 60_000, () => build(players));
}
