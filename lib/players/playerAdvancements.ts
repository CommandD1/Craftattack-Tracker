import { REVIEW_DIR } from "../core/reviewDir";
import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import { processShared } from "../core/processShared";
import { ADVANCEMENTS, ADV_BY_ID, advSource, type AdvSource } from "./advancements";
export { advSource, advSlug, advHref, type AdvSource } from "./advancements";
import type { PlayerState } from "../core/types";
import eventRaces from "./eventRaces.json";
import { getDeaths } from "../stats/deaths";

/**
 * Fortschritte je Spieler. Sicher ist nur, was der Feed von craftattack.one gemeldet hat (seit dem 10. Okt., und nur,
 * was der Tracker mitbekam). Vieles fehlt; deshalb wird zusätzlich vermutet:
 * - aus dem Baum: Wer einen Fortschritt hat, hat sehr wahrscheinlich auch die davor (Netheritrüstung → im Nether),
 * - aus Statistiken und Top-Listen: Diamanten auf der Diabank, Totem benutzt, gehandelt, Netherrack abgebaut, …
 * Vermutungen sind als solche gekennzeichnet und haben einen Grund.
 *
 * Lücken hatte der Feed nur in den ersten Tagen (zu viele Meldungen auf einmal; alle Chat-Lesungen sind vom 10. bis 18.
 * Okt.). Danach fehlt nichts mehr: Was später passiert sein muss, wäre gemeldet worden. Vermutet wird deshalb nur, was
 * vor `FEED_COMPLETE` passiert sein kann – wer erst danach dazukam, hat keine Vermutungen, und eine Statistik zählt nur,
 * wenn sie schon vor dem Stichtag über 0 war.
 *
 * Dazwischen liegen Fortschritte, die im Feed fehlen, aber im Ingame-Chat von mindestens zwei Stream-Aufnahmen zu lesen
 * waren (`chat`; chat-advancements-public.json aus ~/craftattack-stats/scripts/chat/advancements.mjs, fast alle vom 10.
 * bis 18. Okt.). Sie zählen wie gemeldete, sind aber gekennzeichnet.
 *
 * Dazu kommen die Ranglisten der Nether- und End-Events (craftattack.one/api/nether und /api/end, ändern sich nicht
 * mehr, einmalig importiert): die ersten zehn je Fortschritt mit Zeitpunkt, die Gesamtzahl der Spieler, die ihn haben,
 * und wer am meisten antiken Schutt abgebaut hat.
 */

export interface AdvStatus {
  /** ms: wann erzielt (laut Feed) */
  at?: number;
  /** Grund der Vermutung, wenn nicht gemeldet */
  guess?: string;
  /** ID des Ereignisses (Feed-Meldung), wenn es eines gibt; die Event-Ranglisten haben keines */
  ev?: string;
  /** ms: fehlt im Feed, aber im Ingame-Chat von Stream-Aufnahmen gelesen */
  chat?: number;
  chatNote?: string;
  /** VOD-Stelle der Chat-Lesung */
  href?: string;
  /** Wurzel eines Tabs (Minecraft, Nether, Das Ende, Abenteuer, Landwirtschaft): löst laut Spiel weder Chat-Nachricht
   * noch Feed-Meldung aus, folgt aber sicher aus jedem anderen Fortschritt im Tab oder einer Statistik – Grund */
  implied?: string;
}

/** Zeitpunkt, gemeldet oder aus Streams gelesen */
export const advTime = (s: AdvStatus | undefined): number | undefined => s?.at ?? s?.chat;
/** Sicher erreicht (gemeldet, gelesen oder als Wurzel abgeleitet), im Gegensatz zu vermutet */
export const advSure = (s: AdvStatus | undefined): boolean => advTime(s) !== undefined || !!s?.implied;

export interface AdvancementBoard {
  /** id → Status für diesen Spieler */
  mine: Record<string, AdvStatus>;
  /** id → [gemeldet oder aus Streams gelesen, nur vermutet] über alle Spieler */
  others: Record<string, [number, number]>;
  players: number;
}

const swr = createSwrCache("players/playerAdvancements");

/** Ab hier (Berlin, 19.10.2026 00:00) meldete der Feed alle Fortschritte */
const FEED_COMPLETE = Date.parse("2026-10-18T22:00:00Z");

/** Stand vor FEED_COMPLETE je Spieler (aus player_history); wer fehlt, spielte damals noch nicht */
type Early = { playtime: number; diamonds: number; totems: number; mobs: number; blocks: number; food: number };

function loadEarly(): Promise<Map<string, Early>> {
  return swr("advancements-early", 60 * 60_000, async () => {
    const db = await getDb();
    const r = await db.query<{ player: string; pt: number; dia: number; tot: number; mob: number; blk: number; food: number }>(
      `SELECT player, coalesce(max(playtime_seconds), 0)::float8 AS pt, coalesce(max(diamonds), 0)::float8 AS dia, coalesce(max(totems_used), 0)::float8 AS tot,
              coalesce(max(mobs_killed), 0)::float8 AS mob, coalesce(max(blocks_broken), 0)::float8 AS blk, coalesce(max(food_eaten), 0)::float8 AS food
         FROM player_history WHERE at < $1 GROUP BY player`,
      [new Date(FEED_COMPLETE)],
    );
    return new Map(r.rows.filter((x) => x.pt > 0).map((x) => [x.player, { playtime: x.pt, diamonds: x.dia, totems: x.tot, mobs: x.mob, blocks: x.blk, food: x.food }]));
  });
}

type Reported = { at: number; ev?: string };

/** Gemeldete Fortschritte aller Spieler: Spieler → id → frühester Zeitpunkt (mit dem Ereignis dazu, falls vorhanden) */
function loadReported(): Promise<Map<string, Map<string, Reported>>> {
  return swr("advancements", 5 * 60_000, async () => {
    const db = await getDb();
    const r = await db.query<{ player: string; adv: string; at: Date; id: string }>(
      `SELECT DISTINCT ON (player, meta->>'advancement') player, meta->>'advancement' AS adv, at, id FROM events
        WHERE type = 'achievement' AND player IS NOT NULL AND meta->>'advancement' IS NOT NULL
          AND coalesce(meta->>'source', '') <> 'chat-scan'
        ORDER BY player, meta->>'advancement', at, id`,
    );
    const out = new Map<string, Map<string, Reported>>();
    const put = (player: string, adv: string, at: number, ev?: string) => {
      const m = out.get(player) ?? out.set(player, new Map()).get(player)!;
      const cur = m.get(adv);
      // Früheste Zeit gilt; das Ereignis bleibt erhalten, auch wenn die Event-Rangliste etwas früher war
      if (!cur || at < cur.at) m.set(adv, { at, ev: ev ?? cur?.ev });
      else if (!cur.ev && ev) cur.ev = ev;
    };
    for (const row of r.rows) put(row.player, row.adv, row.at.getTime(), String(row.id));
    for (const race of eventRaces.races) for (const [player, at] of race.entries) put(player, race.id, Date.parse(at));
    return out;
  });
}

type ChatRead = { at: number; url: string; sources: string[] };
const CHAT_FILE = join(REVIEW_DIR, "chat-advancements-public.json");
/** Twitch löscht VODs spätestens nach 60 Tagen: danach kein Link mehr */
const VOD_MS = 59 * 86_400_000;

/** Im Feed fehlende Fortschritte aus Stream-Aufnahmen: Spieler → id → Lesung (ohne Datei leer) */
function loadChatReads(): Promise<Map<string, Map<string, ChatRead>>> {
  return swr("advancements-chat", 30 * 60_000, async () => {
    const out = new Map<string, Map<string, ChatRead>>();
    try {
      const j = JSON.parse(await readFile(CHAT_FILE, "utf8")) as { events: [string, string, number, string, string[]][] };
      for (const [player, adv, at, url, sources] of j.events) (out.get(player) ?? out.set(player, new Map()).get(player)!).set(adv, { at, url, sources });
    } catch {
      /* Scan-Datei fehlt (z. B. lokal): nur Feed und Vermutungen */
    }
    return out;
  });
}

/** Nether-Event: abgebauter antiker Schutt der zehn Spieler mit dem meisten */
const DEBRIS = new Map(eventRaces.debris as [string, number][]);
/** Laut Event-Ranglisten: so viele Spieler haben den Fortschritt (unterer Wert, später können mehr dazugekommen sein) */
const EVENT_TOTAL = new Map(eventRaces.races.map((r) => [r.id, r.total]));

const has = (tops: { key: string }[] | undefined, keys: string[]) => (tops ?? []).some((t) => keys.includes(t.key));

/** Vermutungen aus Statistiken und Top-Listen (nur, was sehr wahrscheinlich ist und vor FEED_COMPLETE passiert sein kann) */
function fromStats(p: PlayerState, early: Early): [string, string][] {
  const s = { ...(p.stats ?? {}), ...((p.detail?.stats as Record<string, number> | undefined) ?? {}) } as Record<string, number>;
  const tops = p.detail?.tops ?? {};
  const out: [string, string][] = [];
  const add = (id: string, why: string) => out.push([`minecraft:${id}`, why]);
  if ((s.blocksBroken ?? 0) > 0 && early.blocks > 0) add("story/mine_stone", "hat Blöcke abgebaut");
  if ((s.diamonds ?? 0) > 0 && early.diamonds > 0) add("story/mine_diamond", "hat Diamanten auf der Diabank");
  if ((s.totemsUsed ?? 0) > 0 && early.totems > 0) add("adventure/totem_of_undying", "hat ein Totem benutzt");
  if ((s.mobsKilled ?? 0) > 0 && early.mobs > 0) add("adventure/kill_a_mob", "hat Monster getötet");
  if ((s.tradedWithVillagers ?? 0) > 0) add("adventure/trade", "hat mit Dorfbewohnern gehandelt");
  if ((s.itemsEnchanted ?? 0) > 0) add("story/enchant_item", "hat Gegenstände verzaubert");
  if ((s.animalsBred ?? 0) > 0) add("husbandry/breed_an_animal", "hat Tiere gezüchtet");
  if ((s.fishCaught ?? 0) > 0) add("husbandry/fishy_business", "hat Fische gefangen");
  if ((s.raidsWon ?? 0) > 0) add("adventure/hero_of_the_village", "hat einen Überfall gewonnen");
  const broken = tops.blocksBroken;
  const placed = tops.blocksPlaced;
  const mobs = tops.mobsKilled;
  if (has(broken, ["netherrack", "basalt", "blackstone", "soul_sand", "soul_soil", "nether_quartz_ore", "crimson_stem", "warped_stem"]) || has(placed, ["netherrack"]))
    add("story/enter_the_nether", "hat Nether-Blöcke abgebaut");
  if (has(broken, ["ancient_debris"])) add("nether/obtain_ancient_debris", "hat antiken Schutt abgebaut");
  if (has(broken, ["end_stone", "purpur_block", "chorus_plant"])) add("story/enter_the_end", "hat Endstein abgebaut");
  if (has(mobs, ["wither_skeleton", "blaze"])) add("nether/find_fortress", "hat Wither-Skelette oder Lohen getötet");
  if (has(mobs, ["shulker"])) add("end/find_end_city", "hat Shulker getötet");
  if (has(mobs, ["piglin_brute"])) add("nether/find_bastion", "hat Piglin-Barbaren getötet");
  if (has(mobs, ["warden"])) add("adventure/kill_a_mob", "hat einen Wärter getötet");
  const debris = DEBRIS.get(p.id);
  if (debris) add("nether/obtain_ancient_debris", `hat im Nether-Event ${debris} antiken Schutt abgebaut`);
  return out;
}

/** Wurzeln, die das Spiel nie meldet; dieselbe Bedingung wie „Wir müssen tiefer gehen“ bzw. „Das Ende?“ */
const ROOTS = ADVANCEMENTS.filter((a) => !a.parent);
const SAME_AS: Record<string, string> = { "minecraft:nether/root": "minecraft:story/enter_the_nether", "minecraft:end/root": "minecraft:story/enter_the_end" };

/** Spieler, die schon einmal durch ein Wesen gestorben sind (Monster, Tier, benanntes Wesen, anderer Spieler) – reicht für „Abenteuer“ */
function loadMobDeaths(): Promise<Set<string>> {
  return swr("advancements-mobdeaths", 10 * 60_000, async () => new Set((await getDeaths()).filter((d) => d.mob || d.killer).map((d) => d.player)));
}

/**
 * Wurzeln sicher ableiten. Nether und Das Ende lösen genau dann aus wie „Wir müssen tiefer gehen“ bzw. „Das Ende?“
 * (gleicher Zeitpunkt); sonst folgt jede Wurzel aus dem frühesten Fortschritt im selben Tab, „Landwirtschaft“ aus
 * jedem Essen, „Abenteuer“ aus einem getöteten Wesen oder einem Tod durch ein Wesen oder einen Spieler.
 */
function addRoots(st: Record<string, AdvStatus>, p: PlayerState | undefined, mobDeath: boolean) {
  const NEVER = "wird im Spiel nie gemeldet";
  for (const root of ROOTS) {
    if (st[root.id]) continue;
    const same = SAME_AS[root.id] ? st[SAME_AS[root.id]] : undefined;
    if (same && advTime(same) !== undefined) {
      const title = ADV_BY_ID.get(SAME_AS[root.id])!.title;
      st[root.id] = { ...(same.at !== undefined ? { at: same.at } : { chat: same.chat }), implied: `${NEVER}, löst aber zugleich mit „${title}“ aus` };
      continue;
    }
    let first: { t: number; title: string } | null = null;
    for (const [id, s] of Object.entries(st)) {
      const a = ADV_BY_ID.get(id);
      const t = advTime(s);
      if (!a || t === undefined || a.cat !== root.cat || id === root.id) continue;
      if (!first || t < first.t) first = { t, title: a.title };
    }
    if (first) st[root.id] = { implied: `${NEVER}, folgt aber aus „${first.title}“` };
  }
  const s = (p?.stats ?? {}) as Record<string, number>;
  if (!st["minecraft:husbandry/root"] && (s.foodEaten ?? 0) > 0) st["minecraft:husbandry/root"] = { implied: `${NEVER}, hat aber gegessen` };
  if (!st["minecraft:adventure/root"] && ((s.mobsKilled ?? 0) > 0 || mobDeath))
    st["minecraft:adventure/root"] = { implied: `${NEVER}, hat aber ein Wesen getötet oder ist durch ein Wesen oder einen Spieler gestorben` };
}

/** Status aller Fortschritte für einen Spieler */
function statusOf(
  p: PlayerState | undefined,
  reported: Map<string, Reported> | undefined,
  chat: Map<string, ChatRead> | undefined,
  names: Record<string, PlayerState>,
  early: Early | undefined,
  mobDeath = false,
): Record<string, AdvStatus> {
  const st: Record<string, AdvStatus> = {};
  for (const [id, r] of reported ?? []) if (ADV_BY_ID.has(id)) st[id] = r.ev ? { at: r.at, ev: r.ev } : { at: r.at };
  for (const [id, c] of chat ?? []) {
    if (!ADV_BY_ID.has(id) || st[id]) continue;
    const who = c.sources.map((s) => names[s]?.name ?? s);
    const more = who.length - 3;
    st[id] = {
      chat: c.at,
      // Ereignis, das der Tracker aus der Lesung macht (lib/chat/chatScanEvents.ts)
      ...(p ? { ev: `chatadv-${p.id}-${id}` } : {}),
      chatNote: `Fehlt im offiziellen Feed, zu lesen im Stream von ${who.slice(0, 3).join(", ")}${more > 0 ? ` und ${more} weiteren` : ""}`,
      ...(Date.now() - c.at < VOD_MS ? { href: c.url } : {}),
    };
  }
  addRoots(st, p, mobDeath);
  // Erst nach FEED_COMPLETE dabei: Der Feed hat alles gemeldet, es gibt nichts zu vermuten
  if (!early) return st;
  if (p) for (const [id, why] of fromStats(p, early)) if (ADV_BY_ID.has(id) && !st[id]) st[id] = { guess: why };
  // Baum: Vorgänger von allem, was er hat (gemeldet oder vermutet), sind vermutlich auch erreicht
  for (const id of Object.keys(st)) {
    let parent = ADV_BY_ID.get(id)?.parent ?? null;
    const child = ADV_BY_ID.get(id)!;
    while (parent) {
      if (!st[parent]) st[parent] = { guess: `kommt vor „${child.title}“` };
      parent = ADV_BY_ID.get(parent)?.parent ?? null;
    }
  }
  return st;
}

/* Die Zahlen über alle Spieler sind für jede Spielerseite gleich: höchstens einmal pro Minute (und bei neuen Daten)
   rechnen statt bei jedem Aufruf für alle Spieler den ganzen Baum */
const othersMemo = processShared("players/playerAdvancements:others", () => ({ at: 0, deps: [] as unknown[], value: null as { others: Record<string, [number, number]>; count: number } | null }));

export async function getAdvancementBoard(id: string, players: Record<string, PlayerState>): Promise<AdvancementBoard> {
  const [reported, chat, early, mobDeaths] = await Promise.all([loadReported(), loadChatReads(), loadEarly(), loadMobDeaths()]);
  const deps = [players, reported, chat, early, mobDeaths];
  if (!othersMemo.value || Date.now() - othersMemo.at > 60_000 || deps.some((d, i) => d !== othersMemo.deps[i])) {
    othersMemo.value = countOthers(players, reported, chat, early, mobDeaths);
    othersMemo.at = Date.now();
    othersMemo.deps = deps;
  }
  const { others, count } = othersMemo.value;
  return { mine: statusOf(players[id], reported.get(id), chat.get(id), players, early.get(id), mobDeaths.has(id)), others, players: count };
}

function countOthers(
  players: Record<string, PlayerState>,
  reported: Awaited<ReturnType<typeof loadReported>>,
  chat: Awaited<ReturnType<typeof loadChatReads>>,
  early: Awaited<ReturnType<typeof loadEarly>>,
  mobDeaths: Awaited<ReturnType<typeof loadMobDeaths>>,
) {
  const others: Record<string, [number, number]> = Object.fromEntries(ADVANCEMENTS.map((a) => [a.id, [0, 0]]));
  let count = 0;
  for (const p of Object.values(players)) {
    const st = statusOf(p, reported.get(p.id), chat.get(p.id), players, early.get(p.id), mobDeaths.has(p.id));
    if (!Object.keys(st).length) continue;
    count++;
    for (const [aid, s] of Object.entries(st)) if (others[aid]) others[aid][advSure(s) ? 0 : 1]++;
  }
  // Die Event-Zahlen sind sicher und oft höher als das, was der Feed mitbekam: dann gelten so viele als gemeldet
  for (const [aid, total] of EVENT_TOTAL) {
    const o = others[aid];
    if (!o || total <= o[0]) continue;
    o[1] = Math.max(0, Math.min(o[1], count - total));
    o[0] = Math.min(total, count);
  }
  return { others, count };
}

/**
 * Mehrere Spieler (Auswahl auf /fortschritte): Status je Spieler und die Zählung wie bei der Übersicht, nur über die
 * Gewählten (Baum im Übersichtsmodus zeigt dann „x von N Gewählten“)
 */
export async function getAdvancementGroup(ids: string[], players: Record<string, PlayerState>): Promise<{ status: Record<string, Record<string, AdvStatus>>; others: Record<string, [number, number]>; count: number }> {
  const [reported, chat, early, mobDeaths] = await Promise.all([loadReported(), loadChatReads(), loadEarly(), loadMobDeaths()]);
  const others: Record<string, [number, number]> = Object.fromEntries(ADVANCEMENTS.map((a) => [a.id, [0, 0]]));
  const status: Record<string, Record<string, AdvStatus>> = {};
  for (const id of ids) {
    const st = statusOf(players[id], reported.get(id), chat.get(id), players, early.get(id), mobDeaths.has(id));
    status[id] = st;
    for (const [aid, x] of Object.entries(st)) if (others[aid]) others[aid][advSure(x) ? 0 : 1]++;
  }
  return { status, others, count: ids.length };
}

export interface AdvDetailRow {
  id: string;
  s: AdvStatus;
  src: AdvSource;
}

/** Ein Fortschritt über alle Spieler (Seite /fortschritte/<Kategorie>/<Name>): wer ihn hat und woher das bekannt ist */
export async function getAdvancementDetail(advId: string, players: Record<string, PlayerState>): Promise<{ rows: AdvDetailRow[]; open: string[]; eventTotal: number | null }> {
  const [reported, chat, early, mobDeaths] = await Promise.all([loadReported(), loadChatReads(), loadEarly(), loadMobDeaths()]);
  const rows: AdvDetailRow[] = [];
  const open: string[] = [];
  for (const p of Object.values(players)) {
    const st = statusOf(p, reported.get(p.id), chat.get(p.id), players, early.get(p.id), mobDeaths.has(p.id));
    // nur Spieler, die überhaupt etwas haben (sonst nie auf dem Server)
    if (!Object.keys(st).length) continue;
    const s = st[advId];
    const src = advSource(s);
    if (s && src) rows.push({ id: p.id, s, src });
    else open.push(p.id);
  }
  rows.sort((a, b) => (advTime(a.s) ?? Infinity) - (advTime(b.s) ?? Infinity));
  return { rows, open, eventTotal: EVENT_TOTAL.get(advId) ?? null };
}

export interface AdvPlayerRow {
  id: string;
  /** Gemeldet oder aus Streams gelesen */
  got: number;
  /** davon nur im Ingame-Chat gelesen */
  chat: number;
  /** Nur vermutet */
  guess: number;
  /** Herausforderungen (lila Rahmen), gemeldet oder gelesen */
  challenges: number;
  /** ms: jüngster gemeldeter oder gelesener */
  last: number | null;
  lastId: string | null;
}

export interface AdvRow {
  /** Spieler mit gemeldet/gelesen, nur vermutet */
  got: number;
  guess: number;
  /** Die ersten bis zu drei (gemeldet oder gelesen), früheste zuerst */
  first: { player: string; at: number; ev?: string }[];
  /** Laut Nether-/End-Event mindestens so viele (sicher), sonst null */
  eventTotal: number | null;
}

export interface AdvOverview {
  players: AdvPlayerRow[];
  advs: Record<string, AdvRow>;
  /** Zeitpunkte aller gemeldeten oder gelesenen Fortschritte (ms), für den Verlauf je Tag */
  times: number[];
}

/** Alle Spieler auf einmal (Seite /fortschritte); gleiche Regeln wie das Spielerprofil */
export async function getAdvancementOverview(players: Record<string, PlayerState>): Promise<AdvOverview> {
  const [reported, chat, early, mobDeaths] = await Promise.all([loadReported(), loadChatReads(), loadEarly(), loadMobDeaths()]);
  const advs: Record<string, AdvRow> = Object.fromEntries(ADVANCEMENTS.map((a) => [a.id, { got: 0, guess: 0, first: [], eventTotal: EVENT_TOTAL.get(a.id) ?? null }]));
  const rows: AdvPlayerRow[] = [];
  const times: number[] = [];
  for (const p of Object.values(players)) {
    const st = statusOf(p, reported.get(p.id), chat.get(p.id), players, early.get(p.id), mobDeaths.has(p.id));
    const row: AdvPlayerRow = { id: p.id, got: 0, chat: 0, guess: 0, challenges: 0, last: null, lastId: null };
    for (const [aid, s] of Object.entries(st)) {
      const a = advs[aid];
      if (!a) continue;
      const t = advTime(s);
      if (s.implied && t === undefined) {
        // sicher, aber ohne Zeitpunkt: zählt mit, nicht bei „Wer war zuerst“
        a.got++;
        row.got++;
        continue;
      }
      if (t === undefined) {
        a.guess++;
        row.guess++;
        continue;
      }
      a.got++;
      row.got++;
      if (s.at === undefined) row.chat++;
      if (ADV_BY_ID.get(aid)?.frame === "challenge") row.challenges++;
      if (row.last === null || t > row.last) {
        row.last = t;
        row.lastId = aid;
      }
      times.push(t);
      a.first.push({ player: p.id, at: t, ...(s.ev ? { ev: s.ev } : {}) });
    }
    if (row.got || row.guess) rows.push(row);
  }
  for (const a of Object.values(advs)) {
    a.first.sort((x, y) => x.at - y.at);
    a.first.length = Math.min(a.first.length, 3);
    // Die Event-Zahlen sind sicher und oft höher als das, was der Feed mitbekam
    if (a.eventTotal && a.eventTotal > a.got) a.guess = Math.max(0, a.guess - (a.eventTotal - a.got));
  }
  rows.sort((a, b) => b.got - a.got || b.guess - a.guess);
  return { players: rows, advs, times };
}
