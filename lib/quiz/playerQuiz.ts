import "server-only";
import { getDb } from "../core/db";
import type { PlayerState } from "../core/types";
import { getAllSessions } from "../players/sessions";
import { advSure, getAdvancementBoard, getAdvancementOverview } from "../players/playerAdvancements";
import { ADV_BY_ID } from "../players/advancements";
import { dayKey, dayStart } from "../core/days";
import { overlapsFor } from "../community/overlap";
import { getNetworkSummary } from "../community/networkSummary";
import { DEFAULT_WEIGHTS, weigh } from "../community/connectionWeights";
import { loadChatIndex } from "../chat/ingameChat";
import { CAUSES, getDeaths } from "../stats/deaths";
import { loadVoicePairs, loadVoiceSummary } from "../voice/voiceSummary";
import { getWorldTravel } from "../world/worldTravel";
import { loadWorldTiles } from "../world/worldTiles";
import { getYoutubePage } from "../youtube/youtubePage";
import { num } from "../ui/format";
import { getPrefixHistory, periodDays } from "../players/prefixHistory";

/**
 * Quiz über einen einzelnen Spieler (/quiz/<spieler>): Der Streamer schätzt seine eigenen Zahlen und rät, mit wem er
 * am meisten zu tun hatte. Wird bei jedem Aufruf neu gebaut (nicht zwischengespeichert, scripts/cached-server.mjs).
 * Nur öffentliche Daten wie im großen Quiz (lib/quiz/quiz.ts): kein Zuschauerchat, keine Fans.
 *
 * Formen: Schätzen (`est`: Zahl eintippen, Punkte nach Abstand), Auswahl (`opts`, richtige vorn, die Seite mischt; zwei
 * Antworten = Duell „mehr oder weniger“, „was zuerst“) und Zuordnen (`pairs`: links Begriff, rechts Wert).
 */

export interface PQOpt {
  label: string;
  id?: string;
  uuid?: string;
  /** Echter Wert für die Auflösung */
  value?: string;
  /** Vorschaubild (eigener Bild-Proxy, keine Drittanbieter im Browser) */
  img?: string;
  /** Kartenausschnitt um (x, z) aus den vorhandenen 512er-Kacheln „tx_tz“ der Weltkarte */
  map?: { x: number; z: number; tiles: string[] };
}

export interface PQ {
  kind: string;
  q: string;
  /** Schätzen: echter Wert und Einheit hinter dem Eingabefeld */
  est?: { value: number; unit: string };
  /** Auswahl: richtige Antwort vorn */
  opts?: PQOpt[];
  /** Bild zur Frage (Vorschaubild) */
  img?: string;
  /** Zuordnen: jedes linke Feld bekommt einen der rechten Werte */
  pairs?: { left: string; right: string }[];
  more?: string;
  /** Nach der Antwort: Clip bzw. Video der richtigen Antwort öffnen */
  media?: { href: string; label: string };
  /** Fakten, die die Frage fragt oder zeigt (sonst nur die Fragenart); eine Runde enthält jeden Fakt höchstens einmal */
  facts?: string[];
}

const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/** Ranglisten, deren Einzelwerte zusammen die Summe einer Schätzfrage ergeben können (wenige Partner) */
const SUM_OF: Record<string, string> = { opfer: "kills", "voice-mit": "voice" };
/** Höchstens so viele Fragen je Runde */
const MAX = 16;
/** Davon höchstens so viele Auswahl-/Zuordnen-Fragen (der Rest Schätzen) */
const MAX_PICK = 10;
/** Breite der Kartenausschnitte (Blöcke) */
const MAP_VIEW = 256;

const dateLabel = (ms: number) => new Date(ms).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Berlin" });
/** Runde, gut lesbare Vergleichszahl (1,2,2.5,5 × 10^n) */
function niceNum(v: number): number {
  const e = 10 ** Math.floor(Math.log10(Math.max(1, v)));
  return [1, 2, 2.5, 5, 10].map((m) => m * e).reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
}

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
    const ids = [r[0][0], ...near.map(([x]) => x), ...fill];
    const m = kind === "online-mit" ? "online" : kind;
    pick.push({ kind, q, opts: ids.map((x) => who(x, value.has(x) ? fmt(value.get(x)!) : "–")), more, facts: [...ids.map((x) => `${m}:${x}`), ...(SUM_OF[kind] ? [SUM_OF[kind]] : [])] });
  };

  // ---------- Server
  const s = me.stats;
  guess("spielzeit", "Wie viele Stunden hast du auf dem Server gespielt?", (s.playtimeSeconds ?? 0) / 3600, "Stunden", `/spieler/${id}`);
  guess("tode", "Wie oft bist du gestorben?", s.deaths, "Tode", `/tode?spieler=${id}`);
  guess("diamanten", "Wie viele Diamanten hast du auf der Diabank?", s.diamonds, "Diamanten", `/spieler/${id}`);
  guess("mobs", "Wie viele Mobs hast du getötet?", s.mobsKilled, "Mobs", `/spieler/${id}`);
  guess("bloecke", "Wie viele Blöcke hast du abgebaut?", s.blocksBroken, "Blöcke", `/spieler/${id}`);
  guess("session", "Wie viele Stunden dauerte deine längste Session am Stück?", (me.longestSession ?? 0) / 3600, "Stunden", `/spieler/${id}`);
  /** „Auf welchem Platz bist du bei …?“ unter allen mit Wert über 0 */
  const rank = (kind: string, what: string, val: (p: PlayerState) => number | null | undefined, more: string) => {
    const r = Object.values(players).filter((p) => (val(p) ?? 0) > 0).sort((a, b) => (val(b) ?? 0) - (val(a) ?? 0));
    const place = r.findIndex((p) => p.id === id) + 1;
    if (place > 0 && r.length >= 10) guess(`platz-${kind}`, `Auf welchem Platz bist du ${what} (von ${num(r.length)})?`, place, ". Platz", more);
  };
  const RANKS: [string, string, (p: PlayerState) => number | null | undefined, string][] = [
    ["spielzeit", "bei der Spielzeit", (p) => p.stats.playtimeSeconds, "/bestenlisten"],
    ["tode", "bei den Toden", (p) => p.stats.deaths, "/bestenlisten"],
    ["diamanten", "bei den Diamanten auf der Diabank", (p) => p.stats.diamonds, "/bestenlisten"],
    ["mobs", "bei den getöteten Mobs", (p) => p.stats.mobsKilled, "/bestenlisten"],
    ["bloecke", "bei den abgebauten Blöcken", (p) => p.stats.blocksBroken, "/bestenlisten"],
    ["strecke", "bei der zurückgelegten Strecke", (p) => p.stats.distance, "/bestenlisten"],
    ["stream", "bei den CraftAttack-Streamstunden", (p) => p.streamOnServerSeconds, "/twitch"],
    ["peak", "bei den meisten Zuschauern gleichzeitig", (p) => p.peakViewersOnServer, "/twitch"],
  ];
  for (const [k, what, val, more] of shuffle(RANKS).slice(0, 3)) rank(k, what, val, more);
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

  const [sessions, deaths, adv, net, vp, wt, chat, yt, board, tiles, vs] = await Promise.all([
    getAllSessions().catch(() => []),
    getDeaths().catch(() => []),
    getAdvancementOverview(players).catch(() => null),
    getNetworkSummary("ca").catch(() => null),
    loadVoicePairs().catch(() => null),
    getWorldTravel().catch(() => null),
    loadChatIndex().catch(() => null),
    getYoutubePage().catch(() => null),
    getAdvancementBoard(id, players).catch(() => null),
    loadWorldTiles().catch(() => null),
    loadVoiceSummary().catch(() => null),
  ]);
  /** Eigene Zahlen für „mehr oder weniger“ und Zuordnen: [Bezeichnung, Wert, Einheit] */
  const own: [string, number, string, string][] = [];
  /** fact = Art der Schätzfrage mit demselben Wert (damit Duell/Zuordnen sie nicht verraten) */
  const addOwn = (label: string, v: number | null | undefined, unit: string, fact: string) => {
    if (v !== null && v !== undefined && Number.isFinite(v) && v >= 1) own.push([label, Math.round(v), unit, fact]);
  };

  // Gleichzeitig online
  const over = overlapsFor(id, sessions);
  top("online-mit", "Mit wem warst du am längsten gleichzeitig online?", over.map((o) => [o.player, o.seconds]), (v) => `${num(hours(v))} h`, `/spieler/${id}#verlauf-h`);
  {
    const met = new Set(over.filter((o) => o.seconds > 0).map((o) => o.player));
    const never = known.filter((p) => !met.has(p.id));
    const some = over.filter((o) => o.seconds >= 3600 && P(o.player)).sort((a, b) => b.seconds - a.seconds).slice(0, 15);
    if (never.length && some.length >= 3) {
      const n = never[Math.floor(Math.random() * never.length)];
      const three = shuffle(some).slice(0, 3);
      pick.push({ kind: "nie-online", q: "Mit wem warst du NIE gleichzeitig online?", opts: [who(n.id, "0 h"), ...three.map((o) => who(o.player, `${num(hours(o.seconds))} h`))], more: `/spieler/${id}#verlauf-h`, facts: [n.id, ...three.map((o) => o.player)].map((x) => `online:${x}`) });
    }
  }
  {
    // Spielzeit je Berlin-Tag aus den Sessions (über Mitternacht aufgeteilt)
    const perDay = new Map<string, number>();
    const nowMs = Date.now();
    for (const x of sessions) {
      if (x.player !== id) continue;
      let t = Date.parse(x.start);
      const end = x.end ? Date.parse(x.end) : nowMs;
      while (t < end) {
        const day = dayKey(t);
        const next = Math.min(end, nextMidnight(day));
        perDay.set(day, (perDay.get(day) ?? 0) + (next - t));
        t = next;
      }
    }
    const r = [...perDay].sort((a, b) => b[1] - a[1]);
    if (r.length >= 6 && r[0][1] - r[1][1] >= 10 * 60_000) {
      const label = (d: string) => dateLabel(dayStart(d) + 12 * 3600_000);
      addOwn("Stunden an deinem längsten Tag", r[0][1] / 3600_000, "h", "langer-tag");
      pick.push({ kind: "langer-tag", q: "An welchem Tag warst du am längsten online?", opts: [r[0], ...shuffle(r.slice(1, 15)).slice(0, 3)].map(([d, ms]) => ({ label: label(d), value: `${num(Math.round(ms / 360_000) / 10)} h` })), more: `/spieler/${id}#verlauf-h` });
    }
  }

  // Tode
  const mine = deaths.filter((d) => d.player === id);
  {
    const byCause = new Map<string, number>();
    const byKiller = new Map<string, number>();
    for (const d of mine) {
      if (d.cause && d.cause !== "other") byCause.set(d.cause, (byCause.get(d.cause) ?? 0) + d.n);
      if (d.killer && d.cause === "pvp" && d.killer !== id) byKiller.set(d.killer, (byKiller.get(d.killer) ?? 0) + 1);
    }
    const label = (c: string) => CAUSES.find((x) => x.key === c)?.label ?? c;
    const first = [...mine].sort((a, b) => a.at - b.at)[0];
    if (first?.cause && first.cause !== "other" && mine.length >= 3) {
      const wrong = shuffle(CAUSES.map((c) => c.key as string).filter((c) => c !== first.cause && c !== "other")).slice(0, 3);
      pick.push({ kind: "erster-tod", q: "Woran bist du zum ersten Mal gestorben?", opts: [{ label: label(first.cause), value: dateLabel(first.at) }, ...wrong.map((c) => ({ label: label(c) }))], more: `/tode?spieler=${id}` });
    }
    const r = [...byCause].sort((a, b) => b[1] - a[1]);
    if (r.length && r[0][1] !== r[1]?.[1] && r[0][1] >= 2) {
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
  if (adv) {
    const got = adv.players.find((r) => r.id === id)?.got;
    guess("fortschritte", "Wie viele Fortschritte hast du geschafft?", got, "Fortschritte", `/spieler/${id}#fortschritte-h`);
    addOwn("Fortschritte", got, "", "fortschritte");
  }
  if (board) {
    // Ein seltener Fortschritt, den du hast, gegen drei ähnlich seltene, die du (auch vermutet) nicht hast
    const count = (a: string) => board.others[a]?.[0] ?? 0;
    const title = (a: string) => ADV_BY_ID.get(a)?.title;
    const have = Object.keys(board.mine).filter((a) => advSure(board.mine[a]) && title(a) && ADV_BY_ID.get(a)?.parent && count(a) >= 1 && count(a) <= Math.max(3, board.players * 0.15));
    const lack = Object.keys(board.others).filter((a) => !board.mine[a] && title(a) && ADV_BY_ID.get(a)?.parent && count(a) >= 1 && count(a) <= board.players * 0.4);
    if (have.length && lack.length >= 3) {
      const a = have[Math.floor(Math.random() * have.length)];
      const opt = (x: string) => ({ label: title(x)!, value: `${num(count(x))} Spieler` });
      pick.push({ kind: "selten", q: "Welchen dieser seltenen Fortschritte hast du geschafft?", opts: [opt(a), ...shuffle(lack).slice(0, 3).map(opt)], more: `/spieler/${id}#fortschritte-h` });
    }
  }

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
    // Zeit mit mindestens einem anderen in der Gruppe (nicht die Summe über die Partner: eine Stunde zu zehnt wären sonst zehn)
    const mine = vs?.players.find((p) => p.id === id)?.hours;
    if (mine) guess("voice", "Wie viele Stunden warst du mit anderen im Voicechat?", mine, "Stunden", "/voicechat");
    top("voice-mit", "Mit wem warst du am längsten im Voicechat?", list, (v) => `${num(hours(v))} h`, "/voicechat");
  }

  // Welt (Koordinaten aus den Streams)
  if (wt) {
    const tp = wt.players.find((p) => p.id === id);
    // Wo ist deine Basis? Vier Kartenausschnitte (je MAP_VIEW Blöcke) um die Basen, mindestens 200 Blöcke auseinander
    const have = new Set(tiles?.one ?? []);
    const view = (b: { x: number; z: number }) => {
      const list: string[] = [];
      for (let tx = Math.floor((b.x - MAP_VIEW / 2) / 512); tx <= Math.floor((b.x + MAP_VIEW / 2) / 512); tx++)
        for (let tz = Math.floor((b.z - MAP_VIEW / 2) / 512); tz <= Math.floor((b.z + MAP_VIEW / 2) / 512); tz++) if (have.has(`${tx}_${tz}`)) list.push(`${tx}_${tz}`);
      return list;
    };
    const covered = (b: { x: number; z: number }) => have.has(`${Math.floor(b.x / 512)}_${Math.floor(b.z / 512)}`);
    if (tp?.base && covered(tp.base)) {
      const picked = [tp.base];
      for (const o of shuffle(wt.players.filter((p) => p.id !== id && p.base && covered(p.base)))) {
        if (picked.length >= 4) break;
        if (picked.every((b) => Math.hypot(b.x - o.base!.x, b.z - o.base!.z) >= 200)) picked.push(o.base!);
      }
      const opt = (b: { x: number; z: number }): PQOpt => ({ label: `X ${num(Math.round(b.x))} · Z ${num(Math.round(b.z))}`, map: { x: Math.round(b.x), z: Math.round(b.z), tiles: view(b) } });
      if (picked.length === 4) pick.push({ kind: "basis", q: "Wo liegt deine Basis?", opts: picked.map(opt), more: "/weltkarte" });
    }
    if (tp) guess("km", "Wie viele Kilometer bist du laut Weltkarte gereist?", (tp.blocks[0] + tp.blocks[1] + tp.blocks[2]) / 1000, "km", `/unterwegs?spieler=${id}`);
    const meets: [string, number][] = wt.meets.filter((m) => m.a === id || m.b === id).map((m) => [m.a === id ? m.b : m.a, m.hours]);
    top("treffen", "Wen hast du in der Welt am längsten getroffen?", meets, (v) => (v < 1 ? `${Math.max(1, Math.round(v * 60))} min` : `${num(Math.round(v))} h`), `/unterwegs?spieler=${id}`);
  }

  addOwn("Spielstunden", (s.playtimeSeconds ?? 0) / 3600, "h", "spielzeit");
  addOwn("Tode", s.deaths, "", "tode");
  addOwn("Diamanten", s.diamonds, "", "diamanten");
  addOwn("getötete Mobs", s.mobsKilled, "", "mobs");
  addOwn("abgebaute Blöcke", s.blocksBroken, "", "bloecke");
  addOwn("Sprünge", extra.jumps, "", "extra-jumps");
  addOwn("gesetzte Blöcke", extra.blocksPlaced, "", "extra-blocksPlaced");
  addOwn("geöffnete Kisten", extra.chestsOpened, "", "extra-chestsOpened");
  addOwn("gefangene Fische", extra.fishCaught, "", "extra-fishCaught");
  addOwn("gezüchtete Tiere", extra.animalsBred, "", "extra-animalsBred");

  // Ingame-Chat
  const ic = chat?.players[id];
  addOwn("Chat-Nachrichten", ic?.n, "", "chat");
  if (ic) guess("chat", "Wie viele Nachrichten hast du im Ingame-Chat geschrieben?", ic.n, "Nachrichten", "/ingame-chat");

  // Twitch (nur CraftAttack-Streams) und YouTube
  if (me.twitchLogin || me.live) {
    guess("stream", "Wie viele Stunden hast du CraftAttack gestreamt?", (me.streamOnServerSeconds ?? 0) / 3600, "Stunden", "/twitch");
    guess("peak", "Wie viele Zuschauer hattest du höchstens gleichzeitig auf CraftAttack?", me.peakViewersOnServer, "Zuschauer", "/twitch");
  }
  const db = await getDb();
  const [clips, raids, starts] = await Promise.all([
    db.query<{ id: string; url: string; title: string; views: number; thumb: boolean; age: number; at: number }>(
      `SELECT id, url, title, view_count AS views, thumbnail IS NOT NULL AS thumb, extract(epoch FROM now() - created_at)::float8 / 86400 AS age,
         extract(epoch FROM created_at)::float8 * 1000 AS at
         FROM twitch_clips WHERE on_server AND player = $1 ORDER BY view_count DESC LIMIT 200`,
      [id],
    ).catch(() => ({ rows: [] })),
    db.query<{ src: string; target: string; n: number; first: number }>(
      `SELECT player AS src, meta->>'raidTargetPlayerId' AS target, count(*)::int AS n, extract(epoch FROM min(at))::float8 * 1000 AS first FROM events
        WHERE type = 'raid' AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL AND (player = $1 OR meta->>'raidTargetPlayerId' = $1) GROUP BY 1, 2`,
      [id],
    ).catch(() => ({ rows: [] })),
    // Startzeit (Berlin) der CraftAttack-Streams: Spieler während des VODs online auf dem Server
    db.query<{ m: number; d: number; a: number; x: number; n: number }>(
      `SELECT count(*) FILTER (WHERE h >= 6 AND h < 12)::int AS m, count(*) FILTER (WHERE h >= 12 AND h < 17)::int AS d,
              count(*) FILTER (WHERE h >= 17 AND h < 22)::int AS a, count(*) FILTER (WHERE h >= 22 OR h < 6)::int AS x, count(*)::int AS n
         FROM (SELECT extract(hour FROM v.created_at AT TIME ZONE 'Europe/Berlin') AS h FROM twitch_vods v
                WHERE v.player = $1 AND v.created_at >= '2026-10-10'
                  AND EXISTS (SELECT 1 FROM player_history h WHERE h.player = v.player AND h.online AND h.at BETWEEN v.created_at AND v.created_at + make_interval(secs => v.duration_s))) s`,
      [id],
    ).catch(() => ({ rows: [] })),
  ]);
  {
    const v = starts.rows[0];
    if (v && v.n >= 5) {
      const SLOTS = [["m", "morgens (6–12 Uhr)"], ["d", "mittags (12–17 Uhr)"], ["a", "abends (17–22 Uhr)"], ["x", "nachts (22–6 Uhr)"]] as const;
      const c = SLOTS.map(([k, label]) => [label, v[k]] as [string, number]).sort((a, b) => b[1] - a[1]);
      if (c[0][1] > c[1][1]) pick.push({ kind: "stream-start", q: "Wann startest du meistens deinen CraftAttack-Stream?", opts: c.map(([label, n]) => ({ label, value: `${num(n)} von ${num(v.n)}` })), more: "/twitch" });
    }
  }
  {
    const from = raids.rows.filter((r) => r.target === id && r.src !== id && P(r.src)).sort((a, b) => a.first - b.first);
    if (from.length >= 2) {
      const fill = shuffle(known.map((p) => p.id).filter((x) => !from.some((r) => r.src === x))).slice(0, Math.max(0, 3 - (from.length - 1)));
      pick.push({ kind: "erster-raid", q: "Wer hat dich als Erstes geraidet?", opts: [from[0], ...shuffle(from.slice(1)).slice(0, 3)].map((r) => who(r.src, dateLabel(r.first))).concat(fill.map((x) => who(x))).slice(0, 4), more: "/raids" });
    }
  }
  /** Bild-Fragen zu Uploads/Clips: Welcher Titel gehört zum Bild? Mehr oder weniger als X? Was kam zuerst? */
  const med = (kind: string, x: { href?: string }) => (x.href ? { href: x.href, label: kind === "clip" ? "Clip ansehen" : "Video ansehen" } : undefined);
  const pics = (kind: string, what: string, items: { title: string; views: number; img?: string; at: number; href?: string }[], more: string) => {
    const r = items.filter((x) => x.img && x.title.trim().length >= 3);
    const titles = [...new Map(r.map((x) => [x.title.trim().toLowerCase(), x])).values()];
    if (titles.length >= 4) {
      const [a, ...rest] = shuffle(titles);
      pick.push({ kind: `${kind}-titel`, q: `Welcher Titel gehört zu diesem ${what}?`, img: a.img, opts: [a, ...rest.slice(0, 3)].map((x) => ({ label: `„${x.title.trim()}“`, value: `${num(x.views)} Aufrufe` })), more, media: med(kind, a), facts: [a, ...rest.slice(0, 3)].map((x) => `${kind}:${x.title.trim()}`) });
    }
    const big = r.filter((x) => x.views >= 20);
    if (big.length) {
      const a = big[Math.floor(Math.random() * big.length)];
      const factor = [0.4, 0.6, 1.7, 2.5][Math.floor(Math.random() * 4)];
      const x = niceNum(a.views * factor);
      if (x !== a.views) {
        const more2 = a.views > x;
        pick.push({ kind: `${kind}-mehr`, q: `Hat ${what === "Video" ? "dieses Video" : what === "Short" ? "dieser Short" : "dieser Clip"} mehr oder weniger als ${num(x)} Aufrufe?`, img: a.img, opts: [more2 ? "Mehr" : "Weniger", more2 ? "Weniger" : "Mehr"].map((label, i) => ({ label, value: i === 0 ? `${num(a.views)} Aufrufe` : undefined })), more, media: med(kind, a), facts: [`${kind}:${a.title.trim()}`] });
      }
    }
    if (r.length >= 2) {
      const [a, b] = shuffle(r);
      if (Math.abs(a.at - b.at) >= 2 * 86_400_000) {
        const [old, neu] = a.at < b.at ? [a, b] : [b, a];
        pick.push({ kind: `${kind}-zuerst`, q: `Welche${what === "Video" ? "s Video" : what === "Short" ? "r Short" : "r Clip"} kam zuerst?`, opts: [old, neu].map((x) => ({ label: `„${x.title.trim()}“`, value: dateLabel(x.at), img: x.img })), more, media: med(kind, old), facts: [old, neu].map((x) => `${kind}-datum:${x.title.trim()}`) });
      }
    }
  };
  /** Meiste/wenigste Aufrufe mit Vorschaubild; „wenigste“ nur unter Dingen, die älter als eine Woche sind */
  const views = (kind: string, what: string, items: { title: string; views: number; img?: string; age: number; href?: string }[], more: string) => {
    // gleiche Titel nur einmal (sonst zwei gleich lautende Antworten), der meistgesehene bleibt
    const r = [...new Map(items.filter((x) => x.title.trim().length >= 3).sort((a, b) => a.views - b.views).map((x) => [x.title.trim().toLowerCase(), x])).values()].sort((a, b) => b.views - a.views);
    const opt = (x: (typeof r)[number]): PQOpt => ({ label: `„${x.title.trim()}“`, value: `${num(x.views)} Aufrufe`, img: x.img });
    const facts = (xs: typeof r) => xs.map((x) => `${kind}:${x.title.trim()}`);
    if (r.length >= 4 && r[0].views > r[1].views) {
      const xs = [r[0], ...shuffle(r.slice(1, 12)).slice(0, 3)];
      pick.push({ kind: `${kind}-meiste`, q: `Welche${what} hat die meisten Aufrufe?`, opts: xs.map(opt), more, media: med(kind, xs[0]), facts: facts(xs) });
    }
    const old = r.filter((x) => x.age >= 7);
    const low = old.at(-1);
    if (old.length >= 4 && low && low.views < old.at(-2)!.views) {
      const xs = [low, ...shuffle(old.slice(-12, -1)).slice(0, 3)];
      pick.push({ kind: `${kind}-wenigste`, q: `Welche${what} hat die wenigsten Aufrufe?`, opts: xs.map(opt), more, media: med(kind, xs[0]), facts: facts(xs) });
    }
  };
  const clipItems = clips.rows.map((c) => ({ ...c, href: c.url, img: c.thumb ? `/api/clip-thumb/${encodeURIComponent(c.id)}` : undefined }));
  views("clip", "r deiner CraftAttack-Clips", clipItems, "/twitch/clips");
  pics("clip", "Clip", clipItems, "/twitch/clips");
  top("raid-an", "Wen hast du am häufigsten geraidet?", raids.rows.filter((r) => r.src === id).map((r) => [r.target, r.n]), (v) => `${num(v)}×`, "/raids");
  top("raid-von", "Wer hat dich am häufigsten geraidet?", raids.rows.filter((r) => r.target === id).map((r) => [r.src, r.n]), (v) => `${num(v)}×`, "/raids");
  if (yt) {
    const mine = yt.videos.filter((v) => v.player === id);
    const now = Math.max(...yt.videos.map((v) => v.at));
    guess("yt", "Wie oft wurden deine CraftAttack-Videos auf YouTube insgesamt angesehen?", mine.reduce((t, v) => t + Number(v.views), 0), "Aufrufe", "/youtube/videos");
    const item = (v: (typeof mine)[number]) => ({ title: v.title, views: Number(v.views), img: `/api/yt-thumb/${encodeURIComponent(v.id)}`, age: (now - v.at) / 86_400_000, href: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}` });
    views("video", "s deiner CraftAttack-Videos", mine.filter((v) => v.format !== "short").map(item), "/youtube/videos");
    views("short", "r deiner CraftAttack-Shorts", mine.filter((v) => v.format === "short").map(item), "/youtube/videos");
    const withAt = (v: (typeof mine)[number]) => ({ ...item(v), at: v.at });
    pics("video", "Video", mine.filter((v) => v.format !== "short").map(withAt), "/youtube/videos");
    pics("short", "Short", mine.filter((v) => v.format === "short").map(withAt), "/youtube/videos");
  }

  // Präfixe im Ingame-Chat (aus den Streams gelesen)
  {
    const h = await getPrefixHistory().catch(() => null);
    const mine = h?.players[id]?.filter((x) => x.prefix && h.styles[x.prefix]) ?? [];
    if (h && mine.length) {
      const tag = (k: string) => `[${h.styles[k].text}]`;
      const days = new Map<string, number>();
      for (const x of mine) days.set(x.prefix!, (days.get(x.prefix!) ?? 0) + periodDays(x));
      const others = shuffle(Object.keys(h.styles).filter((k) => !days.has(k)));
      const r = [...days].sort((a, b) => b[1] - a[1]);
      if (r.length >= 2 && r[0][1] > r[1][1]) {
        const opts = [...r.slice(0, 4).map(([k, d]) => ({ label: tag(k), value: `${num(d)} Tage` })), ...others.slice(0, Math.max(0, 4 - r.length)).map((k) => ({ label: tag(k), value: "nie" }))];
        pick.push({ kind: "praefix-laengste", q: "Welches Präfix hattest du am längsten?", opts, more: "/praefixe" });
      }
      if (r.length >= 2) {
        const first = mine[0].prefix!;
        const rest = [...new Set(mine.map((x) => x.prefix!).filter((k) => k !== first))];
        pick.push({ kind: "praefix-erstes", q: "Welches Präfix hattest du zuerst?", opts: [first, ...rest, ...others].slice(0, 4).map((k) => ({ label: tag(k), value: k === first ? dateLabel(dayStart(mine[0].from) + 12 * 3600_000) : undefined })), more: "/praefixe" });
      }
      // Wer trägt dasselbe Präfix wie du (zuletzt)?
      const now = mine.at(-1)!.prefix!;
      const cur = (x: string) => h.players[x]?.at(-1)?.prefix ?? null;
      const mates = shuffle(Object.keys(h.players).filter((x) => x !== id && P(x) && cur(x) === now));
      const not = shuffle(Object.keys(h.players).filter((x) => x !== id && P(x) && cur(x) && cur(x) !== now));
      if (mates.length && not.length >= 3)
        pick.push({ kind: "praefix-mit", q: `Wer trägt wie du ${tag(now)}?`, opts: [who(mates[0], tag(now)), ...not.slice(0, 3).map((x) => who(x, tag(cur(x)!)))], more: `/praefixe#${now}` });
    }
  }

  // Höher oder tiefer: zwei eigene Zahlen, die sich deutlich unterscheiden
  {
    const fmtOwn = ([, v, unit]: [string, number, string, string]) => `${num(v)}${unit ? ` ${unit}` : ""}`;
    const pool = shuffle(own.filter((x) => !x[2]));
    let n = 0;
    for (let i = 0; i + 1 < pool.length && n < 2; i += 2) {
      const [a, b] = [pool[i], pool[i + 1]];
      if (Math.max(a[1], b[1]) / Math.min(a[1], b[1]) < 1.25) continue;
      const [hi, lo] = a[1] > b[1] ? [a, b] : [b, a];
      pick.push({ kind: `duell-${n}`, q: `Wovon hast du mehr: ${a[0]} oder ${b[0]}?`, opts: [hi, lo].map((x) => ({ label: x[0], value: fmtOwn(x) })), facts: [a[3], b[3]] });
      n++;
    }
    // Zuordnen: vier Zahlen mit klar verschiedenen Größen
    const four: [string, number, string, string][] = [];
    for (const x of shuffle(own)) if (four.length < 4 && four.every((y) => Math.max(x[1], y[1]) / Math.min(x[1], y[1]) >= 1.5)) four.push(x);
    if (four.length === 4) pick.push({ kind: "zuordnen", q: "Ordne deine Zahlen zu", pairs: four.map((x) => ({ left: x[0], right: fmtOwn(x) })), facts: four.map((x) => x[3]) });
  }

  // Mischung: höchstens zwei Fragen je Gruppe (video-…, clip-…, duell-…), mit Schätzfragen aufgefüllt, dann gemischt
  const per = new Map<string, number>();
  const picks = shuffle(pick).filter((q) => {
    const g = q.kind.split("-")[0];
    per.set(g, (per.get(g) ?? 0) + 1);
    return per.get(g)! <= 2;
  });
  // kein Fakt doppelt: keine Frage verrät die Antwort einer anderen (z. B. Duell „Tode oder Sprünge“ und „Wie oft bist du gestorben?“)
  const facts = new Set<string>();
  const fresh = (q: PQ) => {
    const f = q.facts ?? [q.kind];
    if (f.some((x) => facts.has(x))) return false;
    for (const x of f) facts.add(x);
    return true;
  };
  const chosen: PQ[] = [];
  for (const q of picks) if (chosen.length < MAX_PICK && fresh(q)) chosen.push(q);
  for (const q of shuffle(est)) if (chosen.length < MAX && fresh(q)) chosen.push(q);
  return shuffle(chosen);
}

/** Beginn des nächsten Berlin-Tags nach `day` (ms) */
function nextMidnight(day: string): number {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return dayStart(d.toISOString().slice(0, 10));
}
