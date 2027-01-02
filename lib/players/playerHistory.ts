import "server-only";
import { connection } from "next/server";
import { getDb } from "../core/db";
import { playtimeOf } from "./playtime";
import { createSwrCache } from "../core/swrCache";
import { EXTRA_HISTORY_KEYS } from "./playerStats";
import type { BoardKey, PlayerPoint, PlayerState } from "../core/types";
import { insertRows, iso, toDate } from "../core/storeRows";
import { ensureLoaded } from "../core/store";

/** Verlauf je Spieler: Zeitreihe der Werte und Top-Listen */

/* ---------- Top-Listen je Spieler (Verlauf) ---------- */

/** Kompakter Stand: Liste → Item-Key → Anzahl */
export type TopSnapshot = Record<string, Record<string, number>>;
/** Spätestens nach dieser Zeit wird statt einer Änderung wieder ein vollständiger Stand gespeichert (Anker) */
const TOP_FULL_INTERVAL_MS = 60 * 60_000;
/** Letzter gespeicherter Stand je Spieler (vollständig rekonstruiert) und Zeit des letzten Ankers */
// eslint-disable-next-line no-restricted-syntax -- schreibt nur der Tracker, ein Eintrag je Spieler
const lastTopSnapshot = new Map<string, { fullAt: number; counts: TopSnapshot }>();

/**
 * Speichert die Top-Listen frisch abgefragter (also online) Spieler bei jedem Poll, aber platzsparend:
 * - nur wenn sich etwas geändert hat,
 * - meist nur die geänderten Einträge (`anchor = false`, oft unter 100 Byte),
 * - höchstens stündlich und nach jedem Neustart ein vollständiger Stand als Anker (`anchor = true`, ~1 KB).
 * Ohne Anzeigenamen (die stehen im aktuellen `players.detail`).
 */
export async function recordTopSnapshots(players: PlayerState[], at: string, freshDetail: Set<string>) {
  const t = Date.parse(at);
  const rows: unknown[][] = [];
  const written: { id: string; fullAt: number; counts: TopSnapshot }[] = [];
  for (const p of players) {
    if (!p.detail || !freshDetail.has(p.id)) continue;
    const snapshot: TopSnapshot = {};
    for (const [list, entries] of Object.entries(p.detail.tops)) {
      if (entries.length) snapshot[list] = Object.fromEntries(entries.map((e) => [e.key, e.count]));
    }
    if (Object.keys(snapshot).length === 0) continue;
    const last = lastTopSnapshot.get(p.id);
    const changes: TopSnapshot = {};
    let changed = 0;
    for (const [list, items] of Object.entries(snapshot)) {
      for (const [key, count] of Object.entries(items)) {
        if (last?.counts[list]?.[key] === count) continue;
        (changes[list] ??= {})[key] = count;
        changed += 1;
      }
    }
    if (last && changed === 0) continue;
    const full = !last || t - last.fullAt >= TOP_FULL_INTERVAL_MS;
    rows.push([p.id, toDate(at), JSON.stringify(full ? snapshot : changes), full]);
    // Auch nach einer Änderung bleibt der Gesamtstand bekannt: alte Werte plus Änderungen
    const counts: TopSnapshot = full ? snapshot : { ...last!.counts };
    if (!full) for (const [list, items] of Object.entries(changes)) counts[list] = { ...(counts[list] ?? {}), ...items };
    written.push({ id: p.id, fullAt: full ? t : last!.fullAt, counts });
  }
  if (rows.length === 0) return;
  const db = await getDb();
  await insertRows(db, "player_top_history", ["player", "at", "tops", "anchor"], rows, "ON CONFLICT (player, at) DO NOTHING");
  for (const { id, fullAt, counts } of written) lastTopSnapshot.set(id, { fullAt, counts });
}

/**
 * Stand der Top-Listen aller Spieler zu einem früheren Zeitpunkt: letzter Anker davor plus alle Änderungen bis dahin.
 * Für die ▲▼-Anzeige der Bestenlisten einzelner Blöcke/Mobs und der Vielfalt.
 */
export async function getTopSnapshotsAt(cutoff: Date): Promise<Map<string, TopSnapshot>> {
  const db = await getDb();
  const rows = (
    await db.query<{ player: string; tops: TopSnapshot; anchor: boolean }>(
      `SELECT t.player, t.tops, t.anchor
         FROM player_top_history t
         JOIN (SELECT player, max(at) AS anchor_at FROM player_top_history WHERE anchor AND at <= $1 GROUP BY player) a
           ON a.player = t.player AND t.at >= a.anchor_at
        WHERE t.at <= $1
        ORDER BY t.player, t.at`,
      [cutoff],
    )
  ).rows;
  const out = new Map<string, TopSnapshot>();
  for (const r of rows) {
    const state = out.get(r.player);
    if (r.anchor || !state) {
      out.set(r.player, r.tops);
      continue;
    }
    const merged: TopSnapshot = { ...state };
    for (const [list, items] of Object.entries(r.tops)) merged[list] = { ...(merged[list] ?? {}), ...items };
    out.set(r.player, merged);
  }
  return out;
}

/**
 * Verlauf der Top-Listen eines Spielers über die letzten `hours` Stunden, älteste zuerst.
 * Ab dem letzten Anker vor dem Zeitfenster werden die Änderungen aufaddiert; zurück kommt je
 * `bucketMinutes` der letzte Gesamtstand, damit das Profil nicht tausende Minutenpunkte verarbeiten muss.
 */
export async function getPlayerTopHistory(id: string, hours = 25, bucketMinutes = 30): Promise<{ at: string; tops: TopSnapshot }[]> {
  const db = await getDb();
  const since = new Date(Date.now() - hours * 3600_000);
  const rows = (
    await db.query<{ at: Date; tops: TopSnapshot; anchor: boolean }>(
      `SELECT at, tops, anchor FROM player_top_history
        WHERE player = $1
          AND at >= COALESCE(
                (SELECT max(at) FROM player_top_history WHERE player = $1 AND anchor AND at <= $2),
                (SELECT min(at) FROM player_top_history WHERE player = $1 AND anchor),
                $2)
        ORDER BY at`,
      [id, since],
    )
  ).rows;
  const bucketMs = bucketMinutes * 60_000;
  const out: { at: string; tops: TopSnapshot }[] = [];
  let state: TopSnapshot | null = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.anchor) state = r.tops;
    else if (state) {
      const merged: TopSnapshot = { ...state };
      for (const [list, items] of Object.entries(r.tops)) merged[list] = { ...(merged[list] ?? {}), ...items };
      state = merged;
    }
    // Änderungen ohne vorherigen Anker lassen sich nicht einordnen
    if (!state) continue;
    const t = new Date(r.at).getTime();
    const next = rows[i + 1] ? new Date(rows[i + 1].at).getTime() : null;
    // Letzter Stand je Bündel (und immer der allerletzte)
    if (next === null || Math.floor(next / bucketMs) !== Math.floor(t / bucketMs)) out.push({ at: iso(r.at)!, tops: state });
  }
  return out;
}

/* ---------- Spieler-Zeitreihe ---------- */

const PLAYER_POINT_MAX_GAP_MS = 5 * 60_000;
/** Zusatzwerte landen höchstens so oft im Verlauf (Speicherplatz); für Graph und Rang-Verlauf reicht das */
const EXTRA_HISTORY_INTERVAL_MS = 5 * 60_000;
// eslint-disable-next-line no-restricted-syntax -- schreibt nur der Tracker, ein Eintrag je Spieler
const lastPoint = new Map<string, { at: number; sig: string }>();
// eslint-disable-next-line no-restricted-syntax -- schreibt nur der Tracker, ein Eintrag je Spieler
const lastExtraAt = new Map<string, number>();

function pointSignature(p: PlayerPoint) {
  return [
    p.online,
    p.viewers,
    p.playtimeSeconds,
    p.deaths,
    p.diamonds,
    p.blocksBroken,
    p.mobsKilled,
    p.distance,
    p.damageDealt,
    p.totemsUsed,
    p.foodEaten,
    p.followersOnServer,
    p.followersTotal,
    p.streamGameId,
    p.streamGameName,
    JSON.stringify(p.extra ?? {}),
  ].join("|");
}

/** Schreibt pro Spieler einen Punkt, wenn sich etwas geändert hat oder der letzte Punkt zu alt ist. */
/**
 * Einen Messpunkt je Spieler anhängen. `fresh` sagt, welche Zähler in dieser Abfrage wirklich geliefert wurden.
 * Zähler ohne frische Daten werden als unbekannt (null) gespeichert, damit eine Datenlücke nicht wie Stillstand aussieht.
 * `freshDetail` enthält die Spieler, deren Zusatzwerte (/api/player) in dieser Abfrage frisch kamen.
 */
export async function recordPlayerPoints(players: PlayerState[], at: string, fresh?: Map<string, Set<BoardKey>>, freshDetail?: Set<string>) {
  await ensureLoaded();
  const db = await getDb();
  const t = Date.parse(at);
  const rows: unknown[][] = [];
  const signatures: { id: string; sig: string }[] = [];
  for (const p of players) {
    const hasData = p.online || p.live || p.followersAt !== null || Object.keys(p.stats).length > 0;
    if (!hasData) continue;
    const isFresh = (key: BoardKey) => !fresh || (fresh.get(p.id)?.has(key) ?? false);
    // Zusatzwerte nur aus frischer Abfrage und höchstens alle 5 Minuten, als integer[] in fester Reihenfolge
    let extraStats: (number | null)[] | null = null;
    const extra: Record<string, number> = {};
    if (p.detail && (!freshDetail || freshDetail.has(p.id)) && t - (lastExtraAt.get(p.id) ?? 0) >= EXTRA_HISTORY_INTERVAL_MS) {
      extraStats = EXTRA_HISTORY_KEYS.map((key) => {
        const v = p.detail!.stats[key];
        if (typeof v !== "number" || !Number.isFinite(v)) return null;
        extra[key] = v;
        return Math.max(-2147483648, Math.min(2147483647, Math.round(v)));
      });
      if (extraStats.every((v) => v === null)) extraStats = null;
    }
    const point: PlayerPoint = {
      at,
      online: p.online,
      viewers: p.live ? p.live.viewers : null,
      // Spielzeit außerhalb der Top 10: letzter API-Wert plus seitdem gemessene Online-Zeit (statt des stehenden Werts)
      playtimeSeconds: p.stats.playtimeSeconds === undefined ? null : isFresh("playtimeSeconds") ? p.stats.playtimeSeconds : Math.round(playtimeOf(p, t).seconds),
      deaths: p.stats.deaths ?? null,
      diamonds: p.stats.diamonds ?? null,
      blocksBroken: isFresh("blocksBroken") ? (p.stats.blocksBroken ?? null) : null,
      mobsKilled: isFresh("mobsKilled") ? (p.stats.mobsKilled ?? null) : null,
      distance: isFresh("distance") ? (p.stats.distance ?? null) : null,
      damageDealt: isFresh("damageDealt") ? (p.stats.damageDealt ?? null) : null,
      totemsUsed: isFresh("totemsUsed") ? (p.stats.totemsUsed ?? null) : null,
      foodEaten: isFresh("foodEaten") ? (p.stats.foodEaten ?? null) : null,
      followersOnServer: p.followersAt ? p.followersOnServer : null,
      followersTotal: p.followers,
      ranks: p.ranks ?? {},
      streamGameId: p.live?.gameId ?? null,
      streamGameName: p.live?.gameName ?? null,
      extra,
    };
    const sig = pointSignature(point);
    const last = lastPoint.get(p.id);
    // Weder auf dem Server noch live: nichts kann sich ändern. Nur der Wechsel (z. B. der Leave) wird gespeichert,
    // keine Auffrischung alle 5 Minuten; nach einem Neustart gar nichts, der letzte Stand liegt schon in der DB.
    // Ausnahme: frisch abgefragte Offline-Spieler (einmalig nachgeholt) bekommen ihren ersten Punkt.
    if (!p.online && !p.live && (last ? last.sig === sig : !freshDetail?.has(p.id))) continue;
    if (last && last.sig === sig && t - last.at < PLAYER_POINT_MAX_GAP_MS) continue;
    rows.push([
        p.id,
        toDate(at),
        point.online,
        point.viewers,
        point.playtimeSeconds,
        point.deaths,
        point.diamonds,
        point.blocksBroken,
        point.mobsKilled,
        point.distance,
        point.damageDealt,
        point.totemsUsed,
        point.foodEaten,
        point.followersOnServer,
        point.followersTotal,
        // Ränge werden nicht mehr je Messpunkt gespeichert: niemand liest sie, der Rang-Verlauf wird aus den
        // Werten berechnet. Das spart gut 400 Byte pro Zeile; alte Zeilen behalten ihre Werte.
        null,
        point.streamGameId,
        point.streamGameName,
        extraStats,
    ]);
    signatures.push({ id: p.id, sig });
    if (extraStats) lastExtraAt.set(p.id, t);
  }
  await insertRows(
    db,
    "player_history",
    [
      "player", "at", "online", "viewers", "playtime_seconds", "deaths", "diamonds", "blocks_broken",
      "mobs_killed", "distance", "damage_dealt", "totems_used", "food_eaten", "followers_on_server", "followers_total", "ranks", "stream_game_id", "stream_game_name", "extra_stats",
    ],
    rows,
    "ON CONFLICT (player, at) DO NOTHING",
  );
  for (const { id, sig } of signatures) lastPoint.set(id, { at: t, sig });
}

interface PlayerPointRow {
  at: Date;
  online: boolean;
  viewers: number | null;
  playtime_seconds: number | null;
  deaths: number | null;
  diamonds: number | null;
  blocks_broken: number | null;
  mobs_killed: number | null;
  distance: number | null;
  damage_dealt: number | string | null;
  totems_used: number | null;
  food_eaten: number | null;
  followers_on_server: number | null;
  followers_total?: number | null;
  ranks?: PlayerPoint["ranks"] | null;
  stream_game_id?: string | null;
  stream_game_name?: string | null;
  extra_stats?: (number | null)[] | null;
}

/** integer[] aus `player_history.extra_stats` → {key: wert} */
function decodeExtraStats(values: (number | null)[] | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!values) return out;
  EXTRA_HISTORY_KEYS.forEach((key, i) => {
    const v = values[i];
    if (v !== null && v !== undefined) out[key] = Number(v);
  });
  return out;
}

/**
 * Eigener, kleiner Zwischenspeicher für den Spielerverlauf: Er bündelt nur die Abrufe der Abschnitte eines Profils
 * (Kacheln, Auswertung, Verlauf …), gilt 30 s. Im allgemeinen Zwischenspeicher (48 Einträge, 30 Min.) lagen bis zu 48
 * Profile mit je 3000 Punkten (~1,4 MB) – rund 70 MB des Heaps (scripts/memwho.mjs, 1.12.2026) – und verdrängten
 * nebenbei die Bestenlisten.
 */
const historySwr = createSwrCache("players/playerHistory", { maxEntries: 4, idleMs: 2 * 60_000 });

export async function getPlayerHistory(id: string, limit = 3000): Promise<PlayerPoint[]> {
  await connection();
  return historySwr(`playerHistory:${id}:${limit}`, 30000, async () => {
    await ensureLoaded();
    const db = await getDb();
    let rows = (
      await db.query<PlayerPointRow>(`SELECT * FROM player_history WHERE player = $1 ORDER BY at DESC LIMIT $2`, [id, limit])
    ).rows;
    // Serverwerte (Strecke, Mobs, …) gibt es nur bei Messpunkten online. Wer lange nicht auf dem Server war, aber
    // weiter streamt, hat in den letzten `limit` Punkten keine davon → die letzten Online-Punkte davor dazunehmen,
    // sonst bleiben die Kacheln leer (LesleyBunny, 30.11.2026)
    if (rows.filter((r) => r.distance !== null).length < 2 && rows.length >= limit) {
      const oldest = rows[rows.length - 1].at;
      const older = (
        await db.query<PlayerPointRow>(
          `SELECT * FROM player_history WHERE player = $1 AND at < $2 AND distance IS NOT NULL ORDER BY at DESC LIMIT $3`,
          [id, oldest, Math.round(limit / 2)],
        )
      ).rows;
      rows = [...rows, ...older];
    }
    return rows.reverse().map((r) => ({
      at: iso(r.at)!,
      online: r.online,
      viewers: r.viewers,
      playtimeSeconds: r.playtime_seconds,
      deaths: r.deaths,
      diamonds: r.diamonds,
      blocksBroken: r.blocks_broken,
      mobsKilled: r.mobs_killed,
      distance: r.distance === null ? null : Number(r.distance),
      damageDealt: r.damage_dealt === null ? null : Number(r.damage_dealt),
      totemsUsed: r.totems_used,
      foodEaten: r.food_eaten,
      followersOnServer: r.followers_on_server,
      followersTotal: r.followers_total ?? null,
      ranks: r.ranks ?? {},
      streamGameId: r.stream_game_id ?? null,
      streamGameName: r.stream_game_name ?? null,
      extra: decodeExtraStats(r.extra_stats),
    }));
  });
}
