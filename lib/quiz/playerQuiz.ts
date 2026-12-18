import "server-only";
import { getDb } from "../core/db";
import type { PlayerState } from "../core/types";
import { getAllSessions } from "../players/sessions";
import { getAdvancementOverview } from "../players/playerAdvancements";
import { overlapsFor } from "../community/overlap";
import { getNetworkSummary } from "../community/networkSummary";
import { DEFAULT_WEIGHTS, weigh } from "../community/connectionWeights";
import { loadChatIndex } from "../chat/ingameChat";
import { CAUSES, getDeaths } from "../stats/deaths";
import { loadVoicePairs } from "../voice/voiceSummary";
import { getWorldTravel } from "../world/worldTravel";
import { getYoutubePage } from "../youtube/youtubePage";
import { num } from "../ui/format";

/**
 * Quiz über einen einzelnen Spieler (/quiz/<spieler>): Der Streamer schätzt seine eigenen Zahlen und rät, mit wem er
 * am meisten zu tun hatte. Wird bei jedem Aufruf neu gebaut (nicht zwischengespeichert, scripts/cached-server.mjs).
 * Nur öffentliche Daten wie im großen Quiz (lib/quiz/quiz.ts): kein Zuschauerchat, keine Fans.
 *
 * Zwei Formen: Schätzen (`est`: Zahl eintippen, Punkte nach Abstand) und Auswahl (`opts`, richtige vorn, die Seite mischt).
 */

export interface PQOpt {
  label: string;
  id?: string;
  uuid?: string;
  /** Echter Wert für die Auflösung */
  value?: string;
  /** Vorschaubild (eigener Bild-Proxy, keine Drittanbieter im Browser) */
  img?: string;
}

export interface PQ {
  kind: string;
  q: string;
  /** Schätzen: echter Wert und Einheit hinter dem Eingabefeld */
  est?: { value: number; unit: string };
  /** Auswahl: richtige Antwort vorn */
  opts?: PQOpt[];
  more?: string;
}

const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/** Höchstens so viele Fragen je Runde */
const MAX = 16;

export async function buildPlayerQuiz(id: string, players: Record<string, PlayerState>): Promise<PQ[]> {
  const me = players[id];
  if (!me) return [];
  const P = (x: string) => players[x];
  const who = (x: string, value?: string): PQOpt => ({ label: P(x)?.name ?? x, id: x, uuid: P(x)?.uuid, value });
  const known = Object.values(players).filter((p) => p.id !== id && (p.stats.playtimeSeconds ?? 0) > 20 * 3600);
  const est: PQ[] = [];
  const pick: PQ[] = [];
  const hours = (s: number) => Math.round(s / 3600);

  /** Schätzfrage, nur mit echtem Wert über 0 */
  const guess = (kind: string, q: string, value: number | null | undefined, unit: string, more?: string) => {
    if (value === null || value === undefined || !Number.isFinite(value) || value < 1) return;
    est.push({ kind, q, est: { value: Math.round(value), unit }, more });
  };
  /** „Mit wem …?“ aus einer Rangliste [Spieler, Wert]: der Erste plus drei aus den nächsten Plätzen */
  const top = (kind: string, q: string, rows: [string, number][], fmt: (v: number) => string, more?: string) => {
    const r = rows.filter(([x, v]) => x !== id && P(x) && v > 0).sort((a, b) => b[1] - a[1]);
    if (!r.length || r[0][1] === r[1]?.[1]) return;
    const near = shuffle(r.slice(1, 8)).slice(0, 3);
    const fill = shuffle(known.map((p) => p.id).filter((x) => !r.some(([y]) => y === x))).slice(0, 3 - near.length);
    const value = new Map(r);
    pick.push({ kind, q, opts: [r[0][0], ...near.map(([x]) => x), ...fill].map((x) => who(x, value.has(x) ? fmt(value.get(x)!) : "–")), more });
  };

  // ---------- Server
  const s = me.stats;
  guess("spielzeit", "Wie viele Stunden hast du auf dem Server gespielt?", (s.playtimeSeconds ?? 0) / 3600, "Stunden", `/spieler/${id}`);
  guess("tode", "Wie oft bist du gestorben?", s.deaths, "Tode", `/tode?spieler=${id}`);
  guess("diamanten", "Wie viele Diamanten hast du auf der Diabank?", s.diamonds, "Diamanten", `/spieler/${id}`);
  guess("mobs", "Wie viele Mobs hast du getötet?", s.mobsKilled, "Mobs", `/spieler/${id}`);
  guess("bloecke", "Wie viele Blöcke hast du abgebaut?", s.blocksBroken, "Blöcke", `/spieler/${id}`);
  guess("session", "Wie viele Stunden dauerte deine längste Session am Stück?", (me.longestSession ?? 0) / 3600, "Stunden", `/spieler/${id}`);
  {
    const ranked = Object.values(players).filter((p) => (p.stats.playtimeSeconds ?? 0) > 0).sort((a, b) => (b.stats.playtimeSeconds ?? 0) - (a.stats.playtimeSeconds ?? 0));
    const place = ranked.findIndex((p) => p.id === id) + 1;
    if (place > 0) guess("platz", `Auf welchem Platz bist du bei der Spielzeit (von ${num(ranked.length)})?`, place, ". Platz", "/bestenlisten");
  }
  const extra = (me.detail?.stats ?? {}) as Record<string, number>;
  const EXTRA: [string, string, string][] = [
    ["jumps", "Wie oft bist du gesprungen?", "Sprünge"],
    ["blocksPlaced", "Wie viele Blöcke hast du gesetzt?", "Blöcke"],
    ["chestsOpened", "Wie oft hast du eine Kiste geöffnet?", "Kisten"],
    ["fishCaught", "Wie viele Fische hast du gefangen?", "Fische"],
    ["tradedWithVillagers", "Wie oft hast du mit Dorfbewohnern gehandelt?", "Handel"],
    ["animalsBred", "Wie viele Tiere hast du gezüchtet?", "Tiere"],
  ];
  for (const [k, q, unit] of shuffle(EXTRA).slice(0, 2)) guess(`extra-${k}`, q, extra[k], unit, `/spieler/${id}`);

  const [sessions, deaths, adv, net, vp, wt, chat, yt] = await Promise.all([
    getAllSessions().catch(() => []),
    getDeaths().catch(() => []),
    getAdvancementOverview(players).catch(() => null),
    getNetworkSummary("ca").catch(() => null),
    loadVoicePairs().catch(() => null),
    getWorldTravel().catch(() => null),
    loadChatIndex().catch(() => null),
    getYoutubePage().catch(() => null),
  ]);

  // Gleichzeitig online
  const over = overlapsFor(id, sessions);
  top("online-mit", "Mit wem warst du am längsten gleichzeitig online?", over.map((o) => [o.player, o.seconds]), (v) => `${num(hours(v))} h`, `/spieler/${id}#verlauf-h`);

  // Tode
  const mine = deaths.filter((d) => d.player === id);
  {
    const byCause = new Map<string, number>();
    const byKiller = new Map<string, number>();
    for (const d of mine) {
      if (d.cause && d.cause !== "other") byCause.set(d.cause, (byCause.get(d.cause) ?? 0) + d.n);
      if (d.killer && d.cause === "pvp" && d.killer !== id) byKiller.set(d.killer, (byKiller.get(d.killer) ?? 0) + 1);
    }
    const r = [...byCause].sort((a, b) => b[1] - a[1]);
    if (r.length && r[0][1] !== r[1]?.[1] && r[0][1] >= 2) {
      const label = (c: string) => CAUSES.find((x) => x.key === c)?.label ?? c;
      const wrong = shuffle(CAUSES.map((c) => c.key as string).filter((c) => c !== r[0][0] && c !== "other")).slice(0, 3);
      pick.push({ kind: "ursache", q: "Woran bist du am häufigsten gestorben?", opts: [r[0][0], ...wrong].map((c) => ({ label: label(c), value: `${num(byCause.get(c) ?? 0)}×` })), more: `/tode?spieler=${id}` });
    }
    if ([...byKiller.values()].reduce((a, b) => a + b, 0) >= 2) top("killer", "Wer hat dich am häufigsten getötet?", [...byKiller], (v) => `${num(v)}×`, `/tode?spieler=${id}`);
    const victims = new Map<string, number>();
    for (const d of deaths) if (d.killer === id && d.cause === "pvp" && d.player !== id) victims.set(d.player, (victims.get(d.player) ?? 0) + 1);
    guess("kills", "Wie viele andere Spieler hast du getötet?", [...victims.values()].reduce((a, b) => a + b, 0), "Kills", `/tode?spieler=${id}`);
    if ([...victims.values()].reduce((a, b) => a + b, 0) >= 2) top("opfer", "Wen hast du am häufigsten getötet?", [...victims], (v) => `${num(v)}×`, `/tode?spieler=${id}`);
  }

  // Fortschritte
  if (adv) guess("fortschritte", "Wie viele Fortschritte hast du geschafft?", adv.players.find((r) => r.id === id)?.got, "Fortschritte", `/spieler/${id}#fortschritte-h`);

  // Verbindungen: stärkste nach denselben Gewichten wie im Profil
  if (net) {
    const w = new Map<string, number>();
    for (const e of net.edges) {
      if (e.a !== id && e.b !== id) continue;
      const { weight } = weigh(e, DEFAULT_WEIGHTS);
      if (weight > 0) w.set(e.a === id ? e.b : e.a, weight);
    }
    top("verbindung", "Wer ist deine stärkste Verbindung (Raids, Chat, Voicechat, gemeinsame Streams)?", [...w], (v) => `${num(Math.round(v))} Punkte`, `/spieler/${id}#verbindungen`);
  }

  // Voicechat
  if (vp) {
    const list: [string, number][] = [];
    for (const [a, b, sec] of vp.pairs) if (a === id || b === id) list.push([a === id ? b : a, sec]);
    guess("voice", "Wie viele Stunden warst du mit anderen im Voicechat?", list.reduce((t, [, sec]) => t + sec, 0) / 3600, "Stunden", "/voicechat");
    top("voice-mit", "Mit wem warst du am längsten im Voicechat?", list, (v) => `${num(hours(v))} h`, "/voicechat");
  }

  // Welt (Koordinaten aus den Streams)
  if (wt) {
    const tp = wt.players.find((p) => p.id === id);
    if (tp) guess("km", "Wie viele Kilometer bist du laut Weltkarte gereist?", (tp.blocks[0] + tp.blocks[1] + tp.blocks[2]) / 1000, "km", `/unterwegs?spieler=${id}`);
    const meets: [string, number][] = wt.meets.filter((m) => m.a === id || m.b === id).map((m) => [m.a === id ? m.b : m.a, m.hours]);
    top("treffen", "Wen hast du in der Welt am längsten getroffen?", meets, (v) => (v < 1 ? `${Math.max(1, Math.round(v * 60))} min` : `${num(Math.round(v))} h`), `/unterwegs?spieler=${id}`);
  }

  // Ingame-Chat
  const ic = chat?.players[id];
  if (ic) guess("chat", "Wie viele Nachrichten hast du im Ingame-Chat geschrieben?", ic.n, "Nachrichten", "/ingame-chat");

  // Twitch (nur CraftAttack-Streams) und YouTube
  if (me.twitchLogin || me.live) {
    guess("stream", "Wie viele Stunden hast du CraftAttack gestreamt?", (me.streamOnServerSeconds ?? 0) / 3600, "Stunden", "/twitch");
    guess("peak", "Wie viele Zuschauer hattest du höchstens gleichzeitig auf CraftAttack?", me.peakViewersOnServer, "Zuschauer", "/twitch");
  }
  const db = await getDb();
  const [clips, raids] = await Promise.all([
    db.query<{ id: string; title: string; views: number; thumb: boolean; age: number }>(
      `SELECT id, title, view_count AS views, thumbnail IS NOT NULL AS thumb, extract(epoch FROM now() - created_at)::float8 / 86400 AS age
         FROM twitch_clips WHERE on_server AND player = $1 ORDER BY view_count DESC LIMIT 200`,
      [id],
    ).catch(() => ({ rows: [] })),
    db.query<{ src: string; target: string; n: number }>(
      `SELECT player AS src, meta->>'raidTargetPlayerId' AS target, count(*)::int AS n FROM events
        WHERE type = 'raid' AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL AND (player = $1 OR meta->>'raidTargetPlayerId' = $1) GROUP BY 1, 2`,
      [id],
    ).catch(() => ({ rows: [] })),
  ]);
  /** Meiste/wenigste Aufrufe mit Vorschaubild; „wenigste“ nur unter Dingen, die älter als eine Woche sind */
  const views = (kind: string, what: string, items: { title: string; views: number; img?: string; age: number }[], more: string) => {
    const r = items.filter((x) => x.title.trim().length >= 3).sort((a, b) => b.views - a.views);
    const opt = (x: (typeof r)[number]): PQOpt => ({ label: `„${x.title.trim()}“`, value: `${num(x.views)} Aufrufe`, img: x.img });
    if (r.length >= 4 && r[0].views > r[1].views)
      pick.push({ kind: `${kind}-meiste`, q: `Welche${what} hat die meisten Aufrufe?`, opts: [r[0], ...shuffle(r.slice(1, 12)).slice(0, 3)].map(opt), more });
    const old = r.filter((x) => x.age >= 7);
    const low = old.at(-1);
    if (old.length >= 4 && low && low.views < old.at(-2)!.views)
      pick.push({ kind: `${kind}-wenigste`, q: `Welche${what} hat die wenigsten Aufrufe?`, opts: [low, ...shuffle(old.slice(-12, -1)).slice(0, 3)].map(opt), more });
  };
  views("clip", "r deiner CraftAttack-Clips", clips.rows.map((c) => ({ ...c, img: c.thumb ? `/api/clip-thumb/${encodeURIComponent(c.id)}` : undefined })), "/twitch/clips");
  top("raid-an", "Wen hast du am häufigsten geraidet?", raids.rows.filter((r) => r.src === id).map((r) => [r.target, r.n]), (v) => `${num(v)}×`, "/raids");
  top("raid-von", "Wer hat dich am häufigsten geraidet?", raids.rows.filter((r) => r.target === id).map((r) => [r.src, r.n]), (v) => `${num(v)}×`, "/raids");
  if (yt) {
    const mine = yt.videos.filter((v) => v.player === id);
    const now = Math.max(...yt.videos.map((v) => v.at));
    guess("yt", "Wie oft wurden deine CraftAttack-Videos auf YouTube insgesamt angesehen?", mine.reduce((t, v) => t + Number(v.views), 0), "Aufrufe", "/youtube/videos");
    const item = (v: (typeof mine)[number]) => ({ title: v.title, views: Number(v.views), img: `/api/yt-thumb/${encodeURIComponent(v.id)}`, age: (now - v.at) / 86_400_000 });
    views("video", "s deiner CraftAttack-Videos", mine.filter((v) => v.format !== "short").map(item), "/youtube/videos");
    views("short", "r deiner CraftAttack-Shorts", mine.filter((v) => v.format === "short").map(item), "/youtube/videos");
  }

  // Mischung: alle Auswahlfragen (die „mit wem“-Fragen sind der Kern), mit Schätzfragen aufgefüllt, dann gemischt
  const chosen = [...shuffle(pick).slice(0, Math.ceil(MAX / 2)), ...shuffle(est)].slice(0, MAX);
  return shuffle(chosen);
}
