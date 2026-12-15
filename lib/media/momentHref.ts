/**
 * Links auf eine Stelle in einer Stream-Aufzeichnung gehen über /moment (app/moment/route.ts): Dort wird erst beim Klick
 * entschieden, was es noch gibt – Twitch-VOD, YouTube-Livestream, YouTube-Upload des VODs oder ein Clip ±5 Minuten.
 * Client-sicher (keine Datenbank).
 */
export function momentHref(vodId: string, offsetSec: number, leadSec = 0): string {
  return `/moment?v=${encodeURIComponent(vodId)}&t=${Math.max(0, Math.floor(offsetSec))}${leadSec ? `&vor=${leadSec}` : ""}`;
}

/** Für Aufzeichnungen ohne Twitch-VOD (Live-Mitschnitt): Spieler + Zeitpunkt */
export function momentHrefAt(player: string, atMs: number, leadSec = 0): string {
  return `/moment?p=${encodeURIComponent(player)}&at=${Math.round(atMs)}${leadSec ? `&vor=${leadSec}` : ""}`;
}

/** Vorlauf der gespeicherten Ereignis-Links (lib/twitch/twitch.ts LEAD_SECONDS) */
export const EVENT_LEAD_S = 45;

const TWITCH_VOD = /^https:\/\/(?:www\.)?twitch\.tv\/videos\/(\d+)(?:\?t=(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?)?$/;

/** Twitch-VOD-Link → /moment-Link; alles andere unverändert */
export function viaMoment(url: string, leadSec = 0): string {
  const m = TWITCH_VOD.exec(url);
  return m ? momentHref(m[1], Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0), m[2] || m[3] || m[4] ? leadSec : 0) : url;
}
