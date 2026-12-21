import "server-only";
import { getAfkBoard, getAfkRanksBefore } from "../players/afk";
import { getBoardRanksBefore, getExtraRanksBefore, getFollowerRanksBefore, getTopRanksBefore, getTrackedRanksBefore } from "./ranksBefore";
import { getBoardRows, type BoardRow } from "./boardRows";
import { getEarningsTotals } from "../twitch/earnings";
import { boardValue, dec, duration, eur, num } from "../ui/format";
import { itemMetric, type Metric } from "./graphQuery";
import { NO_HISTORY_KEYS, itemRanking, restRanking, type LeaderboardKey, type SpecialKey, type TopCategory } from "./leaderboards";
import { EXTRA_STATS, FORMATTERS, type ExtraStatKey } from "../players/playerStats";
import { trackedSecondsOf } from "../players/playtime";
import { getFullBoard } from "./fullBoard";
import { getTwitchCheerBoard, getTwitchSubscriptionBoard } from "../twitch/supportStore";
import { getTwitchPage } from "../twitch/twitchPage";
import { BOARD_KEYS, type AfkKind, type BoardKey, type PlayerState, type TrackerState } from "../core/types";
import { getYoutubePage } from "../youtube/youtubePage";
import { reactionsOf } from "../youtube/youtubeReactions";

/** Zeilen, frühere Plätze und Graph-Werte der Seite /bestenlisten, je Liste aus ihrer Quelle */
export type ListKey = Exclude<LeaderboardKey, "top">;
export type ListItem = { category: TopCategory; key: string };
export type ListRow = BoardRow & {
  afkNow?: boolean;
  /** Zusatz rechts neben dem Namen */
  note?: string;
};
type ListData = { rows: ListRow[]; fmt: (v: number) => string };

const AFK_KEYS = ["afk", "afkmobs", "afkblocks"] as const;
export const isAfkKey = (k: string): k is (typeof AFK_KEYS)[number] => (AFK_KEYS as readonly string[]).includes(k);
const afkKindOf = (k: string): AfkKind | undefined => (k === "afkmobs" ? "mobs" : k === "afkblocks" ? "blocks" : undefined);
export const isBoardKey = (k: string): k is BoardKey => (BOARD_KEYS as readonly string[]).includes(k);
const isExtraKey = (k: string): k is ExtraStatKey => k in EXTRA_STATS;
const isRestKey = (k: string): k is `rest-${TopCategory}` => k.startsWith("rest-");
const restCategory = (k: `rest-${TopCategory}`) => k.slice("rest-".length) as TopCategory;
const YOUTUBE_KEYS = ["youtubeViews", "youtubeUploads", "youtubeLikes", "youtubeComments", "youtubeLikeRate", "youtubeCommentRate"];
const TWITCH_KEYS = ["twitchSubs", "twitchBits", "twitchEarnings", "followers", "streamHours", "viewerHours"];

/** Platz je Spieler vor `hours` Stunden (leer, wo der Tracker keinen früheren Stand kennt) */
export async function listRanksBefore(key: ListKey | "top", item: ListItem | null, hours: number): Promise<Record<string, number>> {
  if (key === "top") return item ? getTopRanksBefore(item.category, hours, item.key) : {};
  if (key === "tracked") return getTrackedRanksBefore(hours);
  if (isAfkKey(key)) return getAfkRanksBefore(hours, afkKindOf(key));
  if (key === "followers") return getFollowerRanksBefore(hours);
  if (isBoardKey(key)) return (await getBoardRanksBefore(hours))[key] ?? {};
  if (isExtraKey(key)) return getExtraRanksBefore(key, hours);
  return isRestKey(key) ? getTopRanksBefore(restCategory(key), hours) : {};
}

/** Dieselbe Liste als Verlauf im Graphen; Vielfalt und Listen ohne Verlauf haben keinen */
export function listMetric(key: ListKey | "top", item: ListItem | null): Metric | null {
  if (key === "top") return itemMetric(item!.category, item!.key);
  if (isExtraKey(key)) return EXTRA_STATS[key].metric as Metric;
  if (isAfkKey(key)) return key === "afk" ? "afkSeconds" : key === "afkmobs" ? "afkMobsSeconds" : "afkBlocksSeconds";
  if (key === "tracked") return "trackedSeconds";
  if (key === "streamHours") return "streamSeconds";
  // Graph-Quellen aus lib/stats/levelSeries.ts (YouTube, Zuschauerstunden): gleicher Name wie die Liste
  if (key === "viewerHours" || key.startsWith("youtube")) return key as Metric;
  return isRestKey(key) || NO_HISTORY_KEYS.includes(key as SpecialKey) ? null : (key as Metric);
}

const rowOf = (p: PlayerState, value: number, at: string | null = null): ListRow => ({ id: p.id, name: p.name, uuid: p.uuid, value, at, online: p.online });
const byValue = (a: ListRow, b: ListRow) => b.value - a.value || a.name.localeCompare(b.name, "de");
/** [Spieler, Wert] → Zeilen (nur bekannte Spieler, Wert > 0, absteigend) */
const rowsFrom = (state: TrackerState, pairs: Iterable<[string, number]>) =>
  [...pairs].flatMap(([id, value]) => (state.players[id] && value > 0 ? [rowOf(state.players[id], value)] : [])).sort(byValue);

async function twitchList(key: string, state: TrackerState): Promise<ListData> {
  if (key === "twitchSubs") return { rows: await getTwitchSubscriptionBoard(), fmt: num };
  if (key === "twitchBits") return { rows: await getTwitchCheerBoard(), fmt: num };
  if (key === "followers") return { rows: await getFullBoard("followers"), fmt: num };
  if (key === "twitchEarnings") return { rows: rowsFrom(state, [...(await getEarningsTotals())].map(([id, v]) => [id, Math.round(v * 100) / 100])), fmt: eur };
  const hours = key === "streamHours";
  const sums = new Map<string, number>();
  const tw = await getTwitchPage();
  for (const h of tw.hours) sums.set(h.player, (sums.get(h.player) ?? 0) + (hours ? h.so : h.vhOn));
  // Stream-Stunden inkl. Ergänzung aus VODs in Tracker-Lücken (wie auf /twitch); Zuschauerstunden dort aus dem
  // Schnitt des Streamers geschätzt (lib/twitch/twitchPage.ts estimateViewers)
  for (const f of tw.fill) sums.set(f.player, (sums.get(f.player) ?? 0) + (hours ? f.so : f.vhEst));
  return { rows: rowsFrom(state, [...sums].map(([id, v]) => [id, Math.round(v)])), fmt: hours ? duration : (v) => `${num(v)} h` };
}

async function youtubeList(key: string, state: TrackerState): Promise<ListData> {
  const videos = (await getYoutubePage()).videos;
  // Raten wie auf /youtube/reaktionen: nur Uploads mit Likes und Kommentaren, ab MIN_UPLOADS_CREATOR Uploads
  if (key === "youtubeLikeRate" || key === "youtubeCommentRate") {
    const k = key === "youtubeLikeRate" ? "likesPm" : "commentsPm";
    const rows = reactionsOf(videos).creators.map((c) => [c.player, Math.round((c[k] ?? 0) * 10) / 10] as [string, number]);
    return { rows: rowsFrom(state, rows), fmt: (v) => `${dec(v)} ‰` };
  }
  const sums = new Map<string, number>();
  const valueOf = (v: (typeof videos)[number]) => (key === "youtubeViews" ? v.views : key === "youtubeLikes" ? (v.likes ?? 0) : key === "youtubeComments" ? (v.comments ?? 0) : 1);
  for (const v of videos) sums.set(v.player, (sums.get(v.player) ?? 0) + valueOf(v));
  return { rows: rowsFrom(state, sums), fmt: num };
}

/** Listen aus /api/player: Zusatzwerte, Vielfalt (Gesamtwert minus eigene Top 10) und einzelne Items */
function detailList(key: ListKey | "top", item: ListItem | null, players: PlayerState[]): ListData {
  if (isExtraKey(key)) {
    const rows = players.flatMap((p) => {
      const v = p.detail?.stats[key];
      return typeof v === "number" && v > 0 ? [rowOf(p, v, p.detail!.fetchedAt)] : [];
    });
    return { rows: rows.sort(byValue), fmt: FORMATTERS[EXTRA_STATS[key].format] };
  }
  if (isRestKey(key))
    return {
      rows: restRanking(players, restCategory(key)).map(({ player: p, rest, total }) => ({ ...rowOf(p, rest, p.detail!.fetchedAt), note: `${Math.round((rest / total) * 100)} % von ${num(total)}` })),
      fmt: num,
    };
  // Einzelnes Item: nur Spieler, bei denen es in den eigenen Top 10 steht
  return { rows: itemRanking(players, item!.category, item!.key).map(({ player: p, count }) => rowOf(p, count, p.detail!.fetchedAt)), fmt: num };
}

/** Zeilen einer Liste samt Schreibweise der Werte */
export async function listRows(key: ListKey | "top", item: ListItem | null, state: TrackerState, now: number): Promise<ListData> {
  if (isBoardKey(key)) return { rows: await getBoardRows(key, state, now), fmt: (v) => boardValue(key, v) };
  if (isAfkKey(key)) return { rows: (await getAfkBoard(afkKindOf(key))).map((r) => ({ ...r, at: null })), fmt: duration };
  if (TWITCH_KEYS.includes(key)) return twitchList(key, state);
  if (YOUTUBE_KEYS.includes(key)) return youtubeList(key, state);
  const players = Object.values(state.players);
  if (key === "tracked") return { rows: players.map((p) => rowOf(p, trackedSecondsOf(p, now))).filter((r) => r.value > 0).sort((a, b) => b.value - a.value), fmt: duration };
  return detailList(key, item, players);
}
