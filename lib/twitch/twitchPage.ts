/**
 * Daten der Seite /twitch: Stream-Stunden und Zuschauer je Spieler und Stunde aus `player_history`, dazu die
 * CraftAttack-Streams aus lib/twitch/earnings.ts. Die Seite rechnet daraus alles Weitere (Tage, Wochenraster, Tabellen).
 *
 * Die Stundenwerte entstehen aus rund 1,4 Mio. Zeilen (erster Lauf ~7 s). Abgeschlossene Stunden ändern sich nicht
 * mehr; danach wird deshalb nur ab der vorletzten Stunde neu gerechnet. Ein Eintrag im SWR-Zwischenspeicher, wächst
 * nur mit der Staffel (~30 000 Stunden-Zeilen nach zwei Monaten, gepackt unter 1 MB).
 */
import { REVIEW_DIR } from "../core/reviewDir";
import { isoDayFmt } from "../ui/dateFormats";
import { getDb } from "../core/db";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { ensureLoaded } from "../core/store";
import { getAllSessions } from "../players/sessions";
import { createSwrCache } from "../core/swrCache";
import { ON_SERVER_GAP } from "../players/onServer";
import { getAllEarningStreams, getAllStreamsAnywhere, type EarningStream } from "./earnings";
import { CA_TITLE } from "../players/craftScope";
import { processShared } from "@/lib/core/processShared";

const SEASON_FROM = Date.parse("2026-10-01T00:00:00Z");
const HOUR = 3600_000;

/** Ein Spieler, eine Stunde (Beginn in ms, UTC-Stundengrenze = Berliner Stundengrenze) */
export interface TwHour {
  player: string;
  h: number;
  /** Sekunden live / davon auf dem Server */
  s: number;
  so: number;
  /** Zuschauerstunden / davon auf dem Server */
  vh: number;
  vhOn: number;
  /** Höchste Zuschauerzahl in der Stunde, während der Streamer auf dem Server war / insgesamt */
  mxOn: number;
  mx: number;
}

/**
 * Stream-Zeit aus Twitch-VODs für Zeiten, in denen der Tracker nichts aufgezeichnet hat (Ausfälle, Offday): ein Spieler,
 * eine Stunde, Sekunden live und davon „auf dem Server“. Auf dem Server ist geschätzt: Ohne Minecraft-Daten zählt wie im
 * CraftAttack-Filter (lib/players/craftScope.ts) der Titel des VODs, aber nur, wo auch die Minecraft-Daten fehlen („CraftAttack“ im Titel lag außerhalb von Lücken zu 96 %
 * wirklich auf dem Server). Zuschauer gibt es dafür nicht.
 */
export interface TwFill {
  player: string;
  h: number;
  s: number;
  so: number;
  /** davon auf dem Server laut VOD-Scan (CraftAttack-Chat oder Voicechat-Gruppe im Bild) */
  soScan: number;
  /** davon, weil der Streamer direkt vor und nach der Lücke auf dem Server war (Rest: laut Titel) */
  soEnds: number;
  /**
   * Geschätzte Zuschauerstunden auf dem Server (Zuschauer gibt es in der Lücke nicht): `so` × Ø Zuschauer des Streamers
   * auf dem Server an diesem Tag (Berlin), sonst über die ganze Staffel; 0 ohne jeden Messwert. Die Seite zeigt sie
   * als geschätzt an.
   */
  vhEst: number;
  /** Woher der Schnitt stammt */
  estFrom: "tag" | "staffel" | null;
}

export interface TwitchPageData {
  hours: TwHour[];
  fill: TwFill[];
  /** Tracker-Lücken (ms): keine Zeile in player_history über GAP_MIN */
  gaps: [number, number][];
  streams: EarningStream[];
  /** Alle Streams, auch ohne Zeit auf dem Server (Auswahl „Alles“) */
  streamsAll: EarningStream[];
}

/** Ab so viel Minuten ohne eine Zeile in player_history gilt die Zeit als Lücke */
const GAP_MIN = 15;

/**
 * Stunden-Zeilen kompakt (je Zeile ~22 Byte statt eines Objekts mit Feldnamen); die Seite bekommt je Aufruf
 * frische Objekte, die danach wieder freigegeben werden.
 */
interface Packed {
  players: string[];
  p: Uint16Array;
  /** Stunde seit 1970 */
  h: Uint32Array;
  s: Uint16Array;
  so: Uint16Array;
  vh: Float32Array;
  vhOn: Float32Array;
  mxOn: Uint32Array;
  mx: Uint32Array;
  /** Beginn der jüngsten Stunde (ms) */
  upTo: number;
}

function pack(rows: TwHour[], upTo: number): Packed {
  const players = [...new Set(rows.map((r) => r.player))];
  const idx = new Map(players.map((x, i) => [x, i]));
  const n = rows.length;
  const out: Packed = {
    players,
    p: new Uint16Array(n),
    h: new Uint32Array(n),
    s: new Uint16Array(n),
    so: new Uint16Array(n),
    vh: new Float32Array(n),
    vhOn: new Float32Array(n),
    mxOn: new Uint32Array(n),
    mx: new Uint32Array(n),
    upTo,
  };
  rows.forEach((r, i) => {
    out.p[i] = idx.get(r.player)!;
    out.h[i] = r.h / HOUR;
    out.s[i] = r.s;
    out.so[i] = r.so;
    out.vh[i] = r.vh;
    out.vhOn[i] = r.vhOn;
    out.mxOn[i] = r.mxOn;
    out.mx[i] = r.mx;
  });
  return out;
}

function unpack(k: Packed): TwHour[] {
  return Array.from(k.h, (h, i) => ({ player: k.players[k.p[i]], h: h * HOUR, s: k.s[i], so: k.so[i], vh: k.vh[i], vhOn: k.vhOn[i], mxOn: k.mxOn[i], mx: k.mx[i] }));
}

const swr = createSwrCache("twitch/twitchPage", { maxEntries: 1 });
const M = processShared("twitch/twitchPage", () => ({
  packed: null as Packed | null,
  presenceCache: null as { mtime: number; byPlayer: Map<string, [number, number][]> } | null,
}));
/** Minuten (seit 1970) mit mindestens einer Zeile in player_history, aufsteigend; ~6 KB je Tag */
let minutes: Int32Array = new Int32Array(0);

async function loadHours(): Promise<{ k: Packed; fill: TwFill[]; gaps: [number, number][] }> {
  await ensureLoaded();
  const db = await getDb();
  // Ab der vorletzten Stunde neu rechnen: die laufende und die letzte könnten noch Zeilen bekommen haben
  const from = M.packed ? M.packed.upTo - HOUR : SEASON_FROM;
  // lead() über alle Zeilen (auch ohne Zuschauer), damit das Stream-Ende nicht bis zur nächsten Messung zählt.
  // Lücken über ON_SERVER_GAP (Tracker-Ausfall) zählen nicht, jede Messung höchstens 5 Minuten.
  const r = await db.query<{ player: string; h: Date; s: number; so: number; vh: number; vh_on: number; mx_on: number; mx: number }>(
    `WITH x AS (
       SELECT player, at, viewers, online, lead(at) OVER (PARTITION BY player ORDER BY at) AS nx
         FROM player_history WHERE at >= $1
     ), y AS (
       SELECT player, at, viewers, online, least(extract(epoch FROM nx - at), 300) AS dt
         FROM x WHERE viewers IS NOT NULL AND nx - at <= interval '${ON_SERVER_GAP}'
     )
     SELECT player, date_trunc('hour', at) AS h,
            sum(dt)::float8 AS s, coalesce(sum(dt) FILTER (WHERE online), 0)::float8 AS so,
            (sum(viewers * dt) / 3600)::float8 AS vh, coalesce(sum(viewers * dt) FILTER (WHERE online) / 3600, 0)::float8 AS vh_on,
            coalesce(max(viewers) FILTER (WHERE online), 0)::int AS mx_on, coalesce(max(viewers), 0)::int AS mx
       FROM y GROUP BY 1, 2`,
    [new Date(from)],
  );
  const fresh: TwHour[] = r.rows.map((x) => ({
    player: x.player,
    h: x.h.getTime(),
    s: Math.min(3600, Math.round(x.s)),
    so: Math.min(3600, Math.round(x.so)),
    vh: x.vh,
    vhOn: x.vh_on,
    mxOn: x.mx_on,
    mx: x.mx,
  }));
  const kept = M.packed ? unpack(M.packed).filter((x) => x.h < from) : [];
  const rows = [...kept, ...fresh].sort((a, b) => a.h - b.h);
  // Abgedeckte Minuten (für die Lücken) im selben Zeitraum nachziehen
  const fromMin = Math.floor(from / 60_000);
  const mins = await db.query<{ m: number }>(`SELECT DISTINCT (extract(epoch FROM at) / 60)::int AS m FROM player_history WHERE at >= $1 ORDER BY 1`, [new Date(from)]);
  const keptMin = minutes.filter((m) => m < fromMin);
  const next = new Int32Array(keptMin.length + mins.rows.length);
  next.set(keptMin);
  next.set(mins.rows.map((r) => r.m), keptMin.length);
  minutes = next;
  M.packed = pack(rows, Math.max(from, rows.length ? rows[rows.length - 1].h : from));
  const { fill, gaps } = await vodFill();
  return { k: M.packed, fill: estimateViewers(fill, rows), gaps };
}


/** Zuschauer für die aus VODs ergänzten Stunden aus dem Schnitt des Streamers schätzen (TwFill.vhEst) */
function estimateViewers(fill: Omit<TwFill, "vhEst" | "estFrom">[], rows: TwHour[]): TwFill[] {
  const day = new Map<string, { vh: number; so: number }>();
  const all = new Map<string, { vh: number; so: number }>();
  const add = (m: Map<string, { vh: number; so: number }>, k: string, r: TwHour) => {
    const a = m.get(k) ?? { vh: 0, so: 0 };
    a.vh += r.vhOn;
    a.so += r.so;
    m.set(k, a);
  };
  for (const r of rows) {
    if (!r.so) continue;
    add(day, `${r.player}|${isoDayFmt.format(new Date(r.h))}`, r);
    add(all, r.player, r);
  }
  // Ein Tag zählt erst ab einer gemessenen Stunde auf dem Server, sonst schwankt der Schnitt zu stark
  return fill.map((f) => {
    const d = day.get(`${f.player}|${isoDayFmt.format(new Date(f.h))}`);
    const a = all.get(f.player);
    const [src, from] = d && d.so >= 3600 ? [d, "tag" as const] : a && a.so > 0 ? [a, "staffel" as const] : [null, null];
    return { ...f, vhEst: src && f.so > 0 ? Math.round((f.so / 3600) * (src.vh / (src.so / 3600)) * 10) / 10 : 0, estFrom: f.so > 0 ? from : null };
  });
}

/**
 * Ergebnis des Lücken-Scans in ~/craftattack-stats (scripts/chat/export-gap-presence.mjs): je Spieler Zeiträume (ms),
 * in denen sein VOD in einer Tracker-Lücke CraftAttack zeigt (Chat mit Teilnehmern oder Voicechat-Gruppe mit ihnen).
 * Fehlt die Datei, gilt nur die Regel davor/danach und der Titel.
 */
const PRESENCE_FILE = join(REVIEW_DIR, "gap-presence.json");
async function gapPresence(): Promise<Map<string, [number, number][]>> {
  const m = await stat(PRESENCE_FILE).then((x) => x.mtimeMs, () => 0);
  if (!m) return new Map();
  if (M.presenceCache?.mtime === m) return M.presenceCache.byPlayer;
  try {
    const j = JSON.parse(await readFile(PRESENCE_FILE, "utf8")) as { players?: Record<string, [number, number][]> };
    M.presenceCache = { mtime: m, byPlayer: new Map(Object.entries(j.players ?? {})) };
  } catch {
    M.presenceCache = { mtime: m, byPlayer: new Map() };
  }
  return M.presenceCache.byPlayer;
}

/** Überschneidung (s) von [a, b) mit sortierten Zeiträumen */
const overlapS = (iv: [number, number][] | undefined, a: number, b: number) =>
  (iv ?? []).reduce((t, [x, y]) => t + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0) / 1000;

/**
 * Lücken ohne Aufzeichnung (ms), dazu je VOD die Stream-Zeit darin, nach Stunden aufgeteilt. „Auf dem Server“ in der
 * Lücke, in dieser Reihenfolge: (1) laut VOD-Scan, (2) der Streamer war direkt vor und direkt nach der Lücke auf dem
 * Server (eine Session spannt über sie), (3) „CraftAttack“ im Titel, wo auch die Minecraft-Daten fehlen.
 */
async function vodFill(): Promise<{ fill: Omit<TwFill, "vhEst" | "estFrom">[]; gaps: [number, number][] }> {
  const gaps: [number, number][] = [];
  for (let i = 1; i < minutes.length; i++) if (minutes[i] - minutes[i - 1] > GAP_MIN) gaps.push([(minutes[i - 1] + 1) * 60_000, minutes[i] * 60_000]);
  if (!gaps.length) return { fill: [], gaps };
  const [presence, sessions] = await Promise.all([gapPresence(), getAllSessions()]);
  const sessOf = new Map<string, [number, number][]>();
  for (const x of sessions) (sessOf.get(x.player) ?? sessOf.set(x.player, []).get(x.player)!).push([Date.parse(x.start), x.end ? Date.parse(x.end) : Infinity]);
  const onlineAt = (p: string, t: number) => (sessOf.get(p) ?? []).some(([a, b]) => a <= t && t <= b);
  // Session-Ende wird erst beim ersten Abruf nach der Lücke erkannt: 3 Minuten Abstand zu beiden Rändern
  const db = await getDb();
  // Ob jemand auf dem Server war, ist nur unbekannt, wo auch die Minecraft-Daten fehlen (Tabelle history). Am Offday
  // (26.10.) lief die Server-Abfrage weiter (niemand online), nur Twitch nicht: dort zählt der Titel nicht.
  const mcGaps = (
    await db.query<{ prev: Date; at: Date }>(
      `SELECT prev, at FROM (SELECT at, lag(at) OVER (ORDER BY at) AS prev FROM history WHERE at >= $1) x WHERE at - prev > make_interval(mins => $2)`,
      [new Date(SEASON_FROM), GAP_MIN],
    )
  ).rows.map((r) => [r.prev.getTime(), r.at.getTime()] as const);
  const mcUnknown = (a: number, b: number) => mcGaps.some(([g0, g1]) => a >= g0 && b <= g1);
  const vods = (
    await db.query<{ player: string; st: Date; secs: number; title: string }>(
      `SELECT player, created_at AS st, duration_s AS secs, title FROM twitch_vods WHERE created_at >= $1 ORDER BY created_at`,
      [new Date(SEASON_FROM)],
    )
  ).rows;
  const out = new Map<string, Omit<TwFill, "vhEst" | "estFrom">>();
  for (const v of vods) {
    const a = v.st.getTime();
    const b = a + v.secs * 1000;
    const on = CA_TITLE.test(v.title);
    const seen = presence.get(v.player);
    for (const [g0, g1] of gaps) {
      let x = Math.max(a, g0);
      const y = Math.min(b, g1);
      if (x >= y) continue;
      const ends = onlineAt(v.player, g0 - 3 * 60_000) && onlineAt(v.player, g1 + 3 * 60_000);
      while (x < y) {
        const h = Math.floor(x / HOUR) * HOUR;
        const e = Math.min(y, h + HOUR);
        const key = `${v.player}|${h}`;
        const f = out.get(key) ?? { player: v.player, h, s: 0, so: 0, soScan: 0, soEnds: 0 };
        const len = (e - x) / 1000;
        // Scan nur, wo auch die Minecraft-Daten fehlen (Offday 26.10.: Server lief, niemand online – Voicechat dort = anderswo)
        const scan = mcUnknown(x, e) ? Math.min(len, overlapS(seen, x, e)) : 0;
        f.s += len;
        f.soScan += scan;
        if (ends) f.soEnds += len - scan;
        f.so += scan + (ends || (on && mcUnknown(x, e)) ? len - scan : 0);
        out.set(key, f);
        x = e;
      }
    }
  }
  return { fill: [...out.values()].map((f) => ({ ...f, s: Math.round(f.s), so: Math.round(f.so), soScan: Math.round(f.soScan), soEnds: Math.round(f.soEnds) })), gaps };
}

/**
 * Stunden alle 10 Minuten neu (im Hintergrund, die Seite bekommt solange den alten Stand). Die Streams hält
 * lib/twitch/earnings.ts ohnehin zwischengespeichert; sie werden je Aufruf daraus gelesen statt hier ein zweites Mal gehalten.
 */
export async function getTwitchPage(): Promise<TwitchPageData> {
  const [{ k, fill, gaps }, streams, streamsAll] = await Promise.all([swr("twitch-hours", 10 * 60_000, loadHours), getAllEarningStreams(), getAllStreamsAnywhere()]);
  return { hours: unpack(k), fill, gaps, streams, streamsAll };
}

export interface TwitchAllExtras {
  /** Zuschauer aller Streamer zusammen, Höchstwert je Minute (auch neben dem Server) */
  peakViewers: { value: number; at: number } | null;
  /** Gleichzeitig live, Höchstwert je Minute */
  peakLive: { value: number; at: number } | null;
  /** Follower-Zuwachs seit Staffelbeginn je Spieler (erster bis letzter Messwert, Nullwerte ausgelassen) */
  followerGain: Map<string, number>;
}

const swrAll = createSwrCache("twitch/twitchPage-all", { maxEntries: 1 });

/**
 * Werte für die Auswahl „Alles“ auf /twitch, über die ganze Stream-Zeit. Je Spieler und Minute zählt die letzte
 * Messung. Rund 5–8 s Datenbank, deshalb alle 30 Minuten im Hintergrund.
 */
export function getTwitchAllExtras(): Promise<TwitchAllExtras> {
  return swrAll("alle", 30 * 60_000, async () => {
    const db = await getDb();
    const from = new Date(SEASON_FROM);
    const [peak, live, fol] = await Promise.all([
      db.query<{ t: Date; v: string }>(
        `WITH m AS (SELECT DISTINCT ON (player, date_trunc('minute', at)) date_trunc('minute', at) AS t, viewers
                      FROM player_history WHERE at >= $1 AND viewers IS NOT NULL ORDER BY player, date_trunc('minute', at), at DESC)
         SELECT t, sum(viewers) AS v FROM m GROUP BY t ORDER BY 2 DESC LIMIT 1`,
        [from],
      ),
      db.query<{ t: Date; v: string }>(
        `WITH m AS (SELECT DISTINCT player, date_trunc('minute', at) AS t FROM player_history WHERE at >= $1 AND viewers IS NOT NULL)
         SELECT t, count(*) AS v FROM m GROUP BY t ORDER BY 2 DESC, 1 LIMIT 1`,
        [from],
      ),
      db.query<{ player: string; g: string }>(
        `SELECT player, (array_agg(followers_total ORDER BY at DESC))[1] - (array_agg(followers_total ORDER BY at))[1] AS g
           FROM player_history WHERE at >= $1 AND followers_total > 0 GROUP BY player`,
        [from],
      ),
    ]);
    const rec = (x: { t: Date; v: string } | undefined) => (x ? { value: Number(x.v), at: x.t.getTime() } : null);
    return { peakViewers: rec(peak.rows[0]), peakLive: rec(live.rows[0]), followerGain: new Map(fol.rows.map((x) => [x.player, Math.max(0, Number(x.g))])) };
  });
}
