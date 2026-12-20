import "server-only";
import { getDb } from "../core/db";
import { getEvents, getState } from "../core/store";
import type { TrackerEvent } from "../core/types";
import { updateEventMeta } from "../events/eventStore";
import { ITEM_EVENT_TYPES, packItems, type EventItem } from "../events/eventItems";
import { EXTRA_HISTORY_KEYS } from "../players/playerStats";

/**
 * Welche Items hinter einem Zähler-Ereignis stecken (abgebaute/platzierte Blöcke, Mobs, Tiere): Vergleich der Top-10-
 * Listen des Spielers (`player_top_history`) vor und nach dem Abruf, aus dem das Ereignis stammt. Schreibt
 * `meta.items` (siehe lib/events/eventItems.ts) und `meta.itemsCover` (Anteil des Zuwachses, den die Items erklären).
 * Ohne passenden Stand der Top-Listen nur `meta.itemsCover = null` plus `itemsChecked`, damit es nicht erneut läuft.
 * Läuft im Tracker alle 5 Min; der erste Lauf ergänzt rückwirkend alle älteren Ereignisse (in Häppchen).
 */

const RUN_MS = 5 * 60_000;
const BATCH = 4000;
/** Zeilen der Top-Listen dürfen so weit neben dem Ereignis liegen (gleicher Poll, Zeitstempel minimal versetzt) */
const SLACK_MS = 5_000;

type Snap = Record<string, Record<string, number>>;
type Row = { id: string; at: Date; type: string; player: string; delta: number | null };

/** Anzeigenamen der Items aus den aktuellen Top-Listen aller Spieler */
async function itemNames(): Promise<Map<string, string>> {
  const { players } = await getState();
  const out = new Map<string, string>();
  for (const p of Object.values(players)) for (const [list, entries] of Object.entries(p.detail?.tops ?? {})) for (const e of entries) out.set(`${list}|${e.key}`, e.name);
  return out;
}

async function run(): Promise<{ done: number; withItems: number } | null> {
  const db = await getDb();
  const rows = (
    await db.query<Row>(
      `SELECT id, at, type, player, delta FROM events
        WHERE type = ANY($1) AND player IS NOT NULL AND delta > 0
          AND at < now() - interval '2 minutes'
          AND (meta IS NULL OR (NOT meta ? 'itemsCover' AND NOT meta ? 'itemsChecked'))
        ORDER BY player, at LIMIT $2`,
      [ITEM_EVENT_TYPES, BATCH],
    )
  ).rows;
  if (!rows.length) return null;
  const names = await itemNames();
  const inMemory = new Map((await getEvents()).filter((e) => (ITEM_EVENT_TYPES as readonly string[]).includes(e.type)).map((e) => [e.id, e]));
  // Je Spieler in Stücken von höchstens einem Tag, damit Verlauf und Top-Listen klein bleiben
  const byPlayer = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.player}|${Math.floor(r.at.getTime() / 86_400_000)}`;
    (byPlayer.get(k) ?? byPlayer.set(k, []).get(k)!).push(r);
  }
  let done = 0;
  let withItems = 0;
  for (const evs of byPlayer.values()) {
    const player = evs[0].player;
    const from = evs[0].at;
    const until = new Date(evs.at(-1)!.at.getTime() + SLACK_MS);
    // Ab dem letzten vollständigen Stand vor dem ersten Ereignis
    const tops = (
      await db.query<{ at: Date; tops: Snap; anchor: boolean }>(
        `SELECT at, tops, anchor FROM player_top_history
          WHERE player = $1 AND at <= $3
            AND at >= COALESCE((SELECT max(at) FROM player_top_history WHERE player = $1 AND anchor AND at < $2::timestamptz - interval '10 minutes'), '-infinity')
          ORDER BY at`,
        [player, from, until],
      )
    ).rows;
    // Zählerverlauf, um zu prüfen, ob der Vergleich der Top-Listen denselben Zeitraum abdeckt wie das Ereignis (bis
    // Mitte November kamen die Zähler jede Minute, die Top-Listen nur alle 5–12 Minuten)
    const hist = (
      await db.query<{ at: Date; blocksBroken: number | null; mobsKilled: number | null; blocksPlaced: number | null; animalsKilled: number | null }>(
        `SELECT at, blocks_broken AS "blocksBroken", mobs_killed AS "mobsKilled",
                extra_stats[${EXTRA_HISTORY_KEYS.indexOf("blocksPlaced") + 1}] AS "blocksPlaced",
                extra_stats[${EXTRA_HISTORY_KEYS.indexOf("animalsKilled") + 1}] AS "animalsKilled"
           FROM player_history WHERE player = $1 AND at >= $2 AND at <= $3 ORDER BY at`,
        [player, tops[0]?.at ?? from, until],
      )
    ).rows;
    const times = hist.map((h) => h.at.getTime());
    /** Letzter Wert bis t (binäre Suche, dann rückwärts bis zu einem gefüllten Wert) */
    const valueAt = (type: string, t: number): number | null => {
      let lo = 0;
      let hi = times.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (times[mid] <= t + SLACK_MS) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo - 1; i >= 0 && i >= lo - 30; i--) {
        const x = hist[i][type as keyof (typeof hist)[number]];
        if (typeof x === "number") return x;
      }
      return null;
    };
    // Stände nach jeder Zeile: [Zeit, Stand davor, Stand danach, Zeit des Stands davor]
    const states: [number, Snap | null, Snap, number | null][] = [];
    let cur: Snap | null = null;
    let curT: number | null = null;
    for (const t of tops) {
      const prev: Snap | null = cur;
      let next: Snap;
      if (t.anchor) next = t.tops;
      else if (prev) {
        next = { ...prev };
        for (const [list, items] of Object.entries(t.tops)) next[list] = { ...(next[list] ?? {}), ...items };
      } else continue;
      states.push([t.at.getTime(), prev, next, curT]);
      cur = next;
      curT = t.at.getTime();
    }
    for (const r of evs) {
      const at = r.at.getTime();
      const delta = Number(r.delta);
      // Zeile dieses Polls (Top-Listen geändert) bzw. letzter Stand davor (dann hat sich in den Top 10 nichts getan)
      const hit = states.find(([t]) => Math.abs(t - at) <= SLACK_MS);
      const before = hit ? hit[1] : ([...states].reverse().find(([t]) => t < at - SLACK_MS)?.[2] ?? null);
      let patch: NonNullable<TrackerEvent["meta"]>;
      if (!before) patch = { itemsChecked: true, itemsCover: null, items: null };
      else {
        const a = before[r.type] ?? {};
        const b = hit ? (hit[2][r.type] ?? {}) : a;
        // Untergrenze für Items, die erst jetzt in die Top 10 kamen: vorher höchstens so viele wie der Letzte der Liste
        const floor = Object.keys(a).length >= 10 ? Math.min(...Object.values(a)) : 0;
        const items: EventItem[] = [];
        for (const [key, n] of Object.entries(b)) {
          const known = key in a;
          const d = known ? n - a[key] : Math.max(0, n - floor);
          if (d > 0) items.push({ key, name: names.get(`${r.type}|${key}`) ?? key, n: d, min: !known });
        }
        items.sort((x, y) => y.n - x.n);
        const sum = items.reduce((s, x) => s + x.n, 0);
        // Gleicher Zeitraum? Zuwachs des Zählers zwischen den beiden Top-Ständen muss dem Ereignis entsprechen
        const span = hit && hit[3] !== null ? (valueAt(r.type, hit[0]) ?? NaN) - (valueAt(r.type, hit[3]) ?? NaN) : delta;
        const same = Number.isFinite(span) && Math.abs(span - delta) <= Math.max(1, delta * 0.05);
        // Mehr als der Zuwachs oder anderer Zeitraum: nicht verwendbar
        if (!same || sum > delta * 1.05 + 1) patch = { itemsChecked: true, itemsCover: null, items: null };
        else {
          patch = { items: packItems(items), itemsCover: Math.round(Math.min(1, sum / delta) * 100) / 100 };
          if (items.length) withItems++;
        }
      }
      const e = inMemory.get(r.id) ?? ({ id: r.id, at: r.at.toISOString(), type: r.type, where: "server" } as TrackerEvent);
      await updateEventMeta(e, patch);
      done++;
    }
  }
  return { done, withItems };
}

/** Tracker: Items an Zähler-Ereignisse hängen (nach 4 Min, dann alle 5 Min; ältere in Häppchen nach) */
export function startEventItems() {
  const gl = globalThis as typeof globalThis & { __acEventItems?: boolean };
  if (gl.__acEventItems) return;
  gl.__acEventItems = true;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await run();
      if (r) console.log(`[items] ${r.done} Zähler-Ereignisse geprüft · ${r.withItems} mit Items`);
    } catch (err) {
      console.warn("[items] fehlgeschlagen:", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 4 * 60_000).unref();
  setInterval(tick, RUN_MS).unref();
}
