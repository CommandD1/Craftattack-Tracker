/**
 * Daten der Seite /twitch: Stream-Stunden und Zuschauer je Spieler und Stunde aus `player_history`, dazu die
 * CraftAttack-Streams aus lib/earnings.ts. Die Seite rechnet daraus alles Weitere (Tage, Wochenraster, Tabellen).
 *
 * Die Stundenwerte entstehen aus rund 1,4 Mio. Zeilen (erster Lauf ~7 s). Abgeschlossene Stunden ändern sich nicht
 * mehr; danach wird deshalb nur ab der vorletzten Stunde neu gerechnet. Ein Eintrag im SWR-Zwischenspeicher, wächst
 * nur mit der Staffel (~30 000 Stunden-Zeilen nach zwei Monaten, gepackt unter 1 MB).
 */
import { getDb } from "./db";
import { ensureLoaded } from "./store";
import { createSwrCache } from "./swrCache";
import { ON_SERVER_GAP } from "./onServer";
import { getAllEarningStreams, type EarningStream } from "./earnings";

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
  /** Höchste Zuschauerzahl in der Stunde, während der Streamer auf dem Server war */
  mxOn: number;
}

export interface TwitchPageData {
  hours: TwHour[];
  streams: EarningStream[];
}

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
  });
  return out;
}

function unpack(k: Packed): TwHour[] {
  return Array.from(k.h, (h, i) => ({ player: k.players[k.p[i]], h: h * HOUR, s: k.s[i], so: k.so[i], vh: k.vh[i], vhOn: k.vhOn[i], mxOn: k.mxOn[i] }));
}

const swr = createSwrCache({ maxEntries: 1 });
let packed: Packed | null = null;

async function loadHours(): Promise<Packed> {
  await ensureLoaded();
  const db = await getDb();
  // Ab der vorletzten Stunde neu rechnen: die laufende und die letzte könnten noch Zeilen bekommen haben
  const from = packed ? packed.upTo - HOUR : SEASON_FROM;
  // lead() über alle Zeilen (auch ohne Zuschauer), damit das Stream-Ende nicht bis zur nächsten Messung zählt.
  // Lücken über ON_SERVER_GAP (Tracker-Ausfall) zählen nicht, jede Messung höchstens 5 Minuten.
  const r = await db.query<{ player: string; h: Date; s: number; so: number; vh: number; vh_on: number; mx_on: number }>(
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
            coalesce(max(viewers) FILTER (WHERE online), 0)::int AS mx_on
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
  }));
  const kept = packed ? unpack(packed).filter((x) => x.h < from) : [];
  const rows = [...kept, ...fresh].sort((a, b) => a.h - b.h);
  packed = pack(rows, Math.max(from, rows.length ? rows[rows.length - 1].h : from));
  return packed;
}

/**
 * Stunden alle 10 Minuten neu (im Hintergrund, die Seite bekommt solange den alten Stand). Die Streams hält
 * lib/earnings.ts ohnehin zwischengespeichert; sie werden je Aufruf daraus gelesen statt hier ein zweites Mal gehalten.
 */
export async function getTwitchPage(): Promise<TwitchPageData> {
  const [k, streams] = await Promise.all([swr("twitch-hours", 10 * 60_000, loadHours), getAllEarningStreams()]);
  return { hours: unpack(k), streams };
}
