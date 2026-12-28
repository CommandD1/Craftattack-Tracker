import "server-only";
import { getDb } from "../core/db";
import { getState } from "../core/store";
import { createSwrCache } from "../core/swrCache";
import { dayKey } from "../core/days";
import { SEASON_START_MS } from "../core/season";
import { getAllSessions } from "../players/sessions";
import { playtimeOf } from "../players/playtime";
import { getNetwork } from "../community/connections";
import { DEFAULT_WEIGHTS, weigh } from "../community/connectionWeights";
import { getYoutubePage } from "../youtube/youtubePage";
import { REVIEW_DIR } from "../core/reviewDir";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Teilnahme-Analyse für /vorschau/<key>/teilnahme (versteckt): Wer hat sich in CraftAttack 14 – gemessen an Daten –
 * am wenigsten eingebracht? Jedes Kriterium ist ein gemessener Wert je Spieler; daraus wird je Kriterium das
 * Perzentil unter allen Spielern mit Wert (0 = schwächster, 100 = stärkster). „Auffällig“ = unterstes Fünftel.
 * Keine Bewertung von Inhalten oder Personen, nur Beteiligung. Spieler, die später eingestiegen sind, werden über
 * Werte je Woche bzw. Anteil der Tage seit Einstieg verglichen.
 */

export type Area = "aktivitaet" | "verhalten" | "content" | "gemeinschaft" | "erfahrung";
export const AREAS: { key: Area; label: string }[] = [
  { key: "aktivitaet", label: "Aktivität" },
  { key: "verhalten", label: "Verhalten" },
  { key: "content", label: "Content" },
  { key: "gemeinschaft", label: "Gemeinschaft" },
  { key: "erfahrung", label: "Erfahrung" },
];

export type CriterionKey = "stundenWoche" | "aktiveTage" | "zuletzt" | "afk" | "streamAnteil" | "uploads" | "partner" | "voice" | "staffeln";

export interface Criterion {
  key: CriterionKey;
  area: Area;
  label: string;
  /** Kurzbeschreibung für den Tooltip */
  hint: string;
  /** Kleiner ist besser (AFK, Tage seit zuletzt online) */
  lowerBetter?: boolean;
  unit: "std" | "prozent" | "tage" | "anzahl";
}

export const CRITERIA: Criterion[] = [
  { key: "stundenWoche", area: "aktivitaet", label: "Spielzeit je Woche", hint: "Spielzeit (API, sonst Tracker) geteilt durch Wochen seit Einstieg", unit: "std" },
  { key: "aktiveTage", area: "aktivitaet", label: "Aktive Tage", hint: "Anteil der Tage seit Einstieg mit mindestens einer Sitzung auf dem Server", unit: "prozent" },
  { key: "zuletzt", area: "aktivitaet", label: "Zuletzt online", hint: "Tage seit dem letzten Besuch auf dem Server", lowerBetter: true, unit: "tage" },
  { key: "afk", area: "verhalten", label: "AFK-Anteil", hint: "AFK-Zeit (inkl. Farmen) an der vom Tracker gemessenen Online-Zeit; erst seit 20.10. erfasst", lowerBetter: true, unit: "prozent" },
  { key: "streamAnteil", area: "content", label: "Stream-Anteil CraftAttack", hint: "Anteil der Twitch-Live-Zeit, die auf dem Server verbracht wurde (nur wer streamt)", unit: "prozent" },
  { key: "uploads", area: "content", label: "CraftAttack-Uploads", hint: "YouTube-Videos zu CraftAttack 14 (nur wer einen erfassten YouTube-Kanal hat)", unit: "anzahl" },
  { key: "partner", area: "gemeinschaft", label: "Verbindungen", hint: "Anzahl verschiedener Spieler mit Raid, geteiltem Chat, Chat-Nachricht, Voicechat, Titel-Nennung oder Twitch-Regal", unit: "anzahl" },
  { key: "voice", area: "gemeinschaft", label: "Voicechat", hint: "Stunden in Voicechat-Gruppen laut VOD-Scan; nur für Streams mit Aufnahme erfasst", unit: "std" },
  { key: "staffeln", area: "erfahrung", label: "Staffeln dabei", hint: "Frühere Staffeln (CA 1–13) laut craft-attack.info; unsichere Teilnahmen zählen nicht, Gäste ohne Eintrag ohne Wert", unit: "anzahl" },
];

export interface ParticipationRow {
  id: string;
  name: string;
  uuid: string;
  /** Einstieg (erster Tracker-Kontakt, frühestens Staffelstart) */
  since: number;
  late: boolean;
  values: Partial<Record<CriterionKey, number>>;
  /** Perzentil je Kriterium (0 = schwächster, 100 = stärkster) */
  pct: Partial<Record<CriterionKey, number>>;
}

export interface ParticipationData {
  rows: ParticipationRow[];
  at: number;
}

const swr = createSwrCache("preview/participation", { maxEntries: 1 });
const DAY = 86_400_000;
/** Später Einstieg: mehr als eine Woche nach Staffelstart */
const LATE_MS = 7 * DAY;

export function getParticipation(): Promise<ParticipationData> {
  return swr("alle", 30 * 60_000, compute);
}

async function compute(): Promise<ParticipationData> {
  const [state, sessions, network, yt, voice, seasons] = await Promise.all([getState(), getAllSessions(), getNetwork(null), getYoutubePage(), voiceHours(), pastSeasons()]);
  const now = Date.now();

  // Sitzungen: aktive Tage (eine eigene Zeile „letzte 4 Wochen“ trennte niemanden: seit November spielen nur
  // noch 20 bis 45 Spieler je Woche, fast alle anderen hätten 0 – „Zuletzt online“ zeigt das schon)
  const days = new Map<string, Set<string>>();
  for (const s of sessions) {
    const a = Date.parse(s.start);
    const b = s.end ? Date.parse(s.end) : now;
    if (!(b > a)) continue;
    const set = days.get(s.player) ?? days.set(s.player, new Set()).get(s.player)!;
    for (let t = a; t < b; t += DAY) set.add(dayKey(t));
    set.add(dayKey(b - 1));
  }

  // Verbindungen: verschiedene Partner mit irgendeinem Gewicht
  const partners = new Map<string, Set<string>>();
  for (const e of network.edges) {
    // Nur derselbe Clantag ist kein Kontakt
    if (weigh(e, { ...DEFAULT_WEIGHTS, clan: 0 }).weight <= 0) continue;
    const any = Object.entries(e).some(([k, v]) => k !== "a" && k !== "b" && typeof v === "number" && v > 0);
    if (!any) continue;
    (partners.get(e.a) ?? partners.set(e.a, new Set()).get(e.a)!).add(e.b);
    (partners.get(e.b) ?? partners.set(e.b, new Set()).get(e.b)!).add(e.a);
  }

  const uploads = new Map<string, number>();
  for (const v of yt.videos) uploads.set(v.player, (uploads.get(v.player) ?? 0) + 1);
  const hasChannel = new Set(yt.channels.map((c) => c.player));

  const rows: ParticipationRow[] = Object.values(state.players).map((p) => {
    const since = Math.max(SEASON_START_MS, Date.parse(p.firstSeen));
    const spanDays = Math.max(1, (now - since) / DAY);
    const values: ParticipationRow["values"] = {
      stundenWoche: playtimeOf(p, now).seconds / 3600 / (spanDays / 7),
      aktiveTage: Math.min(100, ((days.get(p.id)?.size ?? 0) / Math.ceil(spanDays)) * 100),
      zuletzt: p.online ? 0 : Math.max(0, (now - Date.parse(p.lastSeen)) / DAY),
      partner: partners.get(p.id)?.size ?? 0,
    };
    // AFK erst seit 20.10. gezählt: nur mit nennenswerter gemessener Zeit
    if (p.trackedSeconds >= 3600) values.afk = Math.min(100, (p.afkSeconds / p.trackedSeconds) * 100);
    const streamed = p.streamOnServerSeconds + p.streamOffServerSeconds;
    if (streamed >= 3600) values.streamAnteil = (p.streamOnServerSeconds / streamed) * 100;
    if (hasChannel.has(p.id)) values.uploads = uploads.get(p.id) ?? 0;
    if (p.twitchLogin) values.voice = voice.get(p.id) ?? 0;
    const past = seasons.get(p.id);
    if (past !== undefined) values.staffeln = past;
    return { id: p.id, name: p.name, uuid: p.uuid, since, late: since - SEASON_START_MS > LATE_MS, values, pct: {} };
  });

  // Perzentil je Kriterium: Anteil der Spieler mit schlechterem Wert (Gleichstand zählt halb)
  for (const c of CRITERIA) {
    const have = rows.filter((r) => r.values[c.key] !== undefined);
    const vals = have.map((r) => (c.lowerBetter ? -r.values[c.key]! : r.values[c.key]!));
    for (const r of have) {
      const v = c.lowerBetter ? -r.values[c.key]! : r.values[c.key]!;
      const below = vals.filter((x) => x < v).length;
      const same = vals.filter((x) => x === v).length - 1;
      r.pct[c.key] = have.length > 1 ? Math.round(((below + same / 2) / (have.length - 1)) * 100) : 50;
    }
  }
  return { rows, at: now };
}

/** Voicechat-Stunden je Spieler aus den Sitzungen des VOD-Scans */
async function voiceHours(): Promise<Map<string, number>> {
  const db = await getDb();
  const { rows } = await db.query<{ player: string; s: string }>(
    `SELECT player, sum(coalesce((meta->>'seconds')::numeric, (meta->>'minutes')::numeric * 60, 0)) AS s
       FROM events WHERE type = 'voice_session' AND player IS NOT NULL GROUP BY player`,
  );
  return new Map(rows.map((r) => [r.player, Number(r.s) / 3600]));
}

/**
 * Frühere Staffeln je Spieler aus REVIEW_DIR/staffeln.json (craft-attack.info, Fan-Seite – nur intern; erzeugt von
 * ~/craftattack-stats/data/craft-attack-info/<Abzug>/export-staffeln.py). Fehlt die Datei: leer.
 */
async function pastSeasons(): Promise<Map<string, number>> {
  try {
    const d = JSON.parse(await readFile(join(REVIEW_DIR, "staffeln.json"), "utf8")) as { players: Record<string, { seasons: number[] }> };
    return new Map(Object.entries(d.players).map(([id, v]) => [id, v.seasons.filter((s) => s < 14).length]));
  } catch {
    return new Map();
  }
}

/** Gesamtwert eines Spielers: Mittel der Perzentile der gewählten Kriterien (nur vorhandene) */
export function scoreOf(r: ParticipationRow, keys: CriterionKey[]): number | null {
  const v = keys.map((k) => r.pct[k]).filter((x): x is number => x !== undefined);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
