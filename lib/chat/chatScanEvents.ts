import { REVIEW_DIR } from "../core/reviewDir";
import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { getDb } from "../core/db";
import { getState } from "../core/store";
import type { TrackerEvent } from "../core/types";
import { deleteEventsById, insertPastEvents, updateEventMeta } from "../events/eventStore";
import { ADV_BY_ID } from "../players/advancements";
import { chatDeathGerman } from "../stats/chatDeath";

/**
 * Ereignisse aus dem Ingame-Chat der Stream-Aufnahmen (VOD-Scan in ~/craftattack-stats), die der Feed nicht gemeldet hat:
 * - Fortschritte (`chat-advancements-public.json`, ≥ 2 Streams, fehlen im Feed) → eigene Ereignisse `achievement`
 *   mit ID `chatadv-<Spieler>-<Fortschritt>` und `meta.source = "chat-scan"`.
 * - Tode (`chat-deaths-public.json`, ≥ 2 Lesungen): Der Tracker zählt jeden Tod aus der Statistik, kennt aber ohne Feed
 *   keine Ursache. Ein Chat-Tod bekommt den nächsten solchen Tod desselben Spielers (2 Min davor bis 15 Min danach,
 *   wie beim Feed) und gibt ihm Nachricht und Täter (`deathSource = "chat"`). Ohne passenden Tod wird ein eigenes
 *   Ereignis `chatdeath-…` angelegt – nur, wenn in ±20 Min kein anderer Tod des Spielers liegt und die Statistik mehr
 *   Tode zählt als es Ereignisse gibt (sonst wäre er wohl doppelt).
 * Läuft im Tracker alle 30 Min, sobald eine der Dateien neu ist; was in einer neuen Datei fehlt, wird zurückgenommen.
 */

const ADV_FILE = join(REVIEW_DIR, "chat-advancements-public.json");
const DEATH_FILE = join(REVIEW_DIR, "chat-deaths-public.json");
const SYNC_MS = 30 * 60_000;
const MIN = 60_000;
/** Von der Sync verwaltete Felder an Toden des Trackers (werden beim Zurücknehmen null) */
const CHAT_KEYS = ["deathMessage", "deathSource", "victimMinecraft", "killerId", "killerName", "chatAt", "chatVodUrl"] as const;

type AdvFile = { events: [string, string, number, string | null, string[]][] };
type DeathFile = { deaths: [string, number, string, number, string | null][] };
type Row = { id: string; at: Date; player: string; delta: number | null; meta: Record<string, string | number | boolean | null> | null };
type Meta = NonNullable<TrackerEvent["meta"]>;

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Minecraft-Namen der Spieler aus dem Feed (Spieler-ID → Name); PlayerState kennt sie nicht */
async function mcNames(): Promise<Map<string, string>> {
  const db = await getDb();
  const { rows } = await db.query<{ id: string; mc: string }>(
    `SELECT DISTINCT ON (p->>'id') p->>'id' AS id, p->>'minecraft' AS mc FROM feed_items, LATERAL (VALUES (data->'player'), (data->'victim'), (data->'killer')) v(p)
      WHERE p->>'id' IS NOT NULL AND p->>'minecraft' IS NOT NULL ORDER BY p->>'id', feed_items.at DESC`,
  );
  return new Map(rows.map((r) => [r.id, r.mc]));
}

async function syncAdvancements(f: AdvFile): Promise<{ added: number; removed: number; total: number }> {
  const { players } = await getState();
  const db = await getDb();
  const mc = await mcNames();
  // Was der Feed inzwischen doch gemeldet hat, nicht doppelt
  const fed = new Set(
    (
      await db.query<{ k: string }>(
        `SELECT player || ' ' || (meta->>'advancement') AS k FROM events
          WHERE type = 'achievement' AND player IS NOT NULL AND coalesce(meta->>'source', '') <> 'chat-scan'`,
      )
    ).rows.map((r) => r.k),
  );
  const events: TrackerEvent[] = [];
  for (const [id, adv, at, url, sources] of f.events) {
    const p = players[id];
    const a = ADV_BY_ID.get(adv);
    if (!p || !a || fed.has(`${id} ${adv}`)) continue;
    events.push({
      id: `chatadv-${id}-${adv}`,
      at: new Date(at).toISOString(),
      type: "achievement",
      player: id,
      playerName: p.name,
      uuid: p.uuid,
      where: "server",
      meta: {
        advancement: adv,
        frame: a.frame,
        title: a.title,
        message: `${mc.get(id) ?? p.name} hat den Fortschritt [${a.title}] erzielt`,
        playerMinecraft: mc.get(id) ?? null,
        source: "chat-scan",
        streams: sources.length,
        ...(url ? { vodUrl: url } : {}),
      },
    });
  }
  const have = new Set((await db.query<{ id: string }>(`SELECT id FROM events WHERE id LIKE 'chatadv-%'`)).rows.map((r) => r.id));
  const want = new Set(events.map((e) => e.id));
  const added = await insertPastEvents(events.filter((e) => !have.has(e.id)));
  const removed = await deleteEventsById([...have].filter((id) => !want.has(id)));
  return { added, removed, total: events.length };
}

async function syncDeaths(f: DeathFile): Promise<{ matched: number; added: number; changed: number; removed: number }> {
  const { players } = await getState();
  const db = await getDb();
  const mc = await mcNames();
  const mcToId = new Map([...mc].map(([id, name]) => [name, id]));
  const { rows } = await db.query<Row>(`SELECT id, at, player, delta, meta FROM events WHERE type = 'death' AND player IS NOT NULL ORDER BY at`);
  const byPlayer = new Map<string, Row[]>();
  for (const r of rows) (byPlayer.get(r.player) ?? byPlayer.set(r.player, []).get(r.player)!).push(r);
  const fromFeed = (r: Row) => typeof r.meta?.deathMessage === "string" && r.meta?.deathSource !== "chat";
  const own = (r: Row) => r.id.startsWith("chatdeath-");
  // Spielraum je Spieler: Tode laut Statistik minus Tode als Ereignisse (ohne die eigenen)
  const room = new Map<string, number>();
  for (const [id, rs] of byPlayer) {
    const counted = rs.filter((r) => !own(r)).reduce((s, r) => s + (fromFeed(r) ? 1 : Math.max(1, r.delta ?? 1)), 0);
    room.set(id, (players[id]?.stats.deaths ?? 0) - counted);
  }

  const want = new Map<string, Meta>(); // Ereignis des Trackers → Chat-Felder
  const fresh: TrackerEvent[] = [];
  const used = new Set<string>();
  let matched = 0;
  for (const [player, at, text, reads, url] of [...f.deaths].sort((a, b) => a[1] - b[1])) {
    const p = players[player];
    if (!p) continue;
    const rs = (byPlayer.get(player) ?? []).filter((r) => !own(r));
    // Schon im Feed (dessen Zeit oder die des Zählers)
    if (rs.some((r) => fromFeed(r) && Math.abs(Date.parse(String(r.meta?.feedAt ?? r.at.toISOString())) - at) <= 3 * MIN)) continue;
    const g = chatDeathGerman(text, mcToId, reads);
    if (!g) continue;
    const meta: Meta = {
      deathMessage: `${mc.get(player) ?? p.name} ${g.message}`,
      deathSource: "chat",
      victimMinecraft: mc.get(player) ?? null,
      killerId: g.killer?.playerId ?? null,
      killerName: g.killer?.playerId ? (players[g.killer.playerId]?.name ?? null) : null,
      chatAt: new Date(at).toISOString(),
      chatVodUrl: url,
    };
    // Nur Tode mit genau einem Zähler-Schritt: bei mehreren gehört die eine Nachricht nicht zu allen
    const hit = rs
      .filter((r) => !used.has(r.id) && !fromFeed(r) && (r.delta ?? 1) === 1)
      .map((r) => ({ r, off: r.at.getTime() - at }))
      .filter(({ off }) => off >= -2 * MIN && off <= 15 * MIN)
      .sort((a, b) => Math.abs(a.off) - Math.abs(b.off))[0]?.r;
    if (hit) {
      used.add(hit.id);
      want.set(hit.id, meta);
      matched++;
      continue;
    }
    if (rs.some((r) => Math.abs(r.at.getTime() - at) <= 20 * MIN) || (room.get(player) ?? 0) <= 0) continue;
    room.set(player, (room.get(player) ?? 0) - 1);
    fresh.push({ id: `chatdeath-${player}-${at}`, at: new Date(at).toISOString(), type: "death", player, playerName: p.name, uuid: p.uuid, where: "server", delta: 1, meta });
  }

  // Abgleich mit dem Bestand
  let changed = 0;
  const nulls = Object.fromEntries(CHAT_KEYS.map((k) => [k, null])) as Meta;
  for (const r of rows) {
    if (own(r)) continue;
    const next = want.get(r.id);
    const cur = r.meta ?? {};
    const ev = { id: r.id, at: r.at.toISOString(), type: "death", where: "server", meta: cur } as TrackerEvent;
    if (next) {
      if (CHAT_KEYS.every((k) => (cur[k] ?? null) === (next[k] ?? null))) continue;
      await updateEventMeta(ev, next);
      changed++;
    } else if (cur.deathSource === "chat") {
      // Inzwischen vom Feed ergänzt: Nachricht und Täter gehören dem Feed, nur die Chat-Kennzeichnung weg
      await updateEventMeta(ev, cur.feedAt ? { deathSource: null, chatAt: null, chatVodUrl: null } : nulls);
      changed++;
    }
  }
  const have = new Set(rows.filter(own).map((r) => r.id));
  const keep = new Set(fresh.map((e) => e.id));
  const added = await insertPastEvents(fresh.filter((e) => !have.has(e.id)));
  const removed = await deleteEventsById([...have].filter((id) => !keep.has(id)));
  return { matched, added, changed, removed };
}

/** Tracker: Fortschritte und Tode aus dem Chat-Scan übernehmen (beim Start nach 6 Min, dann alle 30 Min bei neuer Datei) */
export function startChatScanSync() {
  const gl = globalThis as typeof globalThis & { __acChatScan?: boolean };
  if (gl.__acChatScan) return;
  gl.__acChatScan = true;
  const last = { adv: 0, death: 0 };
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const mAdv = (await stat(ADV_FILE).catch(() => null))?.mtimeMs ?? 0;
      if (mAdv && mAdv !== last.adv) {
        const f = await readJson<AdvFile>(ADV_FILE);
        // Schutz: eine halbe oder leere Datei nimmt nicht alles zurück
        if (f && Array.isArray(f.events) && f.events.length >= 100) {
          const r = await syncAdvancements(f);
          console.log(`[chat-scan] ${r.total} Fortschritte aus dem Chat · ${r.added} neu · ${r.removed} entfernt`);
        }
        last.adv = mAdv;
      }
      const mDeath = (await stat(DEATH_FILE).catch(() => null))?.mtimeMs ?? 0;
      if (mDeath && mDeath !== last.death) {
        const f = await readJson<DeathFile>(DEATH_FILE);
        if (f && Array.isArray(f.deaths) && f.deaths.length >= 100) {
          const r = await syncDeaths(f);
          console.log(`[chat-scan] Tode aus dem Chat: ${r.matched} zugeordnet · ${r.added} neu · ${r.changed} geändert · ${r.removed} entfernt`);
        }
        last.death = mDeath;
      }
    } catch (err) {
      console.warn("[chat-scan] Abgleich fehlgeschlagen:", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 6 * 60_000).unref();
  setInterval(run, SYNC_MS).unref();
}
