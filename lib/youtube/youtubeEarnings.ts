/**
 * Geschätzte YouTube-Werbeeinnahmen (Anteil des Creators) je Upload, als Spanne. Gleiche Rechnung wie
 * ~/craftattack-stats/scripts/youtube/revenue-estimate.mjs; Änderungen dort und hier nachziehen.
 *
 * Videos und Livestreams: Umsatz folgt der Wiedergabezeit. Geeicht an den YouTube-Studio-Zahlen, die Trymacs im Video
 * „Ich LEAKE alle YT EINNAHMEN“ (x7rSVUSdzCo) zeigt, 365 Tage bis 12.11.2026:
 *   Trymacs 162,4 Mio. Aufrufe, 31,6 Mio. Std., 721.737 € · SecondTry 47,8 Mio., 15,3 Mio. Std., 300.254 €
 *   · TryReact 100,1 Mio., 21,7 Mio. Std., 461.268 € → 19,6 bis 22,8 € je 1.000 Wiedergabestunden
 * Geschaute Minuten je Aufruf ≈ 3 + 0,27 × Länge (aus denselben drei Kanälen), höchstens 30, Livestreams 25.
 * Das Jahresmittel enthält schon Saison (≈ 1,07), die Sätze hier sind ohne. Niedrig liegt tiefer, weil kleinere Kanäle
 * oft jüngeres Publikum haben. Shorts: Richtwerte je 1.000 Aufrufe, nicht geeicht.
 *
 * Nicht enthalten: Sponsoren, Kanalmitglieder, Super Chats, Merchandise.
 */
const PER_1000H = [15, 19.8, 21.8] as const;
const SHORT_PER_1000 = [0.03, 0.06, 0.12] as const;
/** Darunter gibt es von YouTube keine Werbeeinnahmen (Partnerprogramm) */
export const YT_MIN_SUBS = 1000;
const DAY_MS = 86_400_000;

export interface YtEarnings {
  low: number;
  mid: number;
  high: number;
}
interface Upload {
  format: "video" | "vod" | "short" | "livestream";
  /** Veröffentlichung (ms) */
  at: number;
  /** Länge in Sekunden */
  dur: number | null;
  views: number;
}

const watchMin = (format: Upload["format"], sec: number) => Math.min(sec / 60, 3 + 0.27 * (sec / 60), format === "livestream" ? 25 : 30);

/** Werbepreise relativ zum Jahresmittel: viertes Quartal teurer, Spitze vor Weihnachten, danach Einbruch */
function season(ms: number) {
  const d = new Date(ms);
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  if (m === 10) return 1.15;
  if (m === 11) return day >= 20 ? 1.4 : 1.25;
  if (m === 12) return day <= 23 ? 1.55 : 0.9;
  if (m === 1) return 0.75;
  return 1;
}

/** Anteil der Aufrufe bis t Tage nach dem Upload (Shorts verteilen sich langsamer) */
const decay = (t: number, short: boolean) => (short ? 1 - 0.5 * Math.exp(-t / 4) - 0.5 * Math.exp(-t / 30) : 1 - 0.6 * Math.exp(-t / 2) - 0.4 * Math.exp(-t / 20));

/** Saisonfaktor, gewichtet über die Tage, an denen die Aufrufe vermutlich kamen */
function seasonWeighted(at: number, short: boolean, now: number) {
  const age = Math.max(0.5, (now - at) / DAY_MS);
  const total = decay(age, short);
  let acc = 0;
  for (let t = 0; t < age; t++) acc += ((decay(Math.min(age, t + 1), short) - decay(t, short)) / total) * season(at + t * DAY_MS);
  return acc;
}

/** Ein Upload; `subs` = Abos des Kanals (verborgen oder unbekannt zählt mit) */
export function uploadEarnings(v: Upload, subs: number | null | undefined, now: number): YtEarnings {
  if ((subs ?? YT_MIN_SUBS) < YT_MIN_SUBS) return { low: 0, mid: 0, high: 0 };
  const short = v.format === "short";
  const units = (short ? v.views / 1000 : (v.views * watchMin(v.format, v.dur ?? 0)) / 60_000) * seasonWeighted(v.at, short, now);
  const [low, mid, high] = short ? SHORT_PER_1000 : PER_1000H;
  return { low: units * low, mid: units * mid, high: units * high };
}

export function sumEarnings(list: YtEarnings[]): YtEarnings {
  return list.reduce((a, e) => ({ low: a.low + e.low, mid: a.mid + e.mid, high: a.high + e.high }), { low: 0, mid: 0, high: 0 });
}
