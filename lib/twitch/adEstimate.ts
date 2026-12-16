import "server-only";
import { getTwitchPage } from "./twitchPage";

/**
 * Twitch-Werbung, grob geschätzt (nicht gemessen): Der Tracker sieht weder Werbepausen noch Auszahlungen. Gerechnet
 * wird aus den Zuschauerstunden auf dem Server (wie /twitch und die Bestenliste „Publikumsmagnet“, Lücken aus dem
 * Schnitt des Streamers ergänzt) mit drei Annahmen, jeweils als Spanne:
 *
 * - Werbezeit: 3 Minuten je Stunde (üblich, um Werbung vor dem Stream abzuschalten) = 6 Spots à 30 s je Zuschauerstunde
 * - Anteil, der Werbung sieht: 50 bis 75 % (Abonnenten, Turbo und ein Teil der Werbeblocker sehen keine)
 * - Auszahlung an den Streamer: 1,50 bis 4 € je 1.000 gesehene Spots (Land, Jahreszeit, Vertrag; Sonderverträge unbekannt)
 *
 * Ergebnis: 0,45 bis 1,80 Cent je Zuschauerstunde. Sponsoren und Werbung im Stream selbst fehlen.
 */
export const AD_SPOTS_PER_HOUR = 6;
export const AD_SEEN = [0.5, 0.75] as const;
export const AD_EUR_PER_1000 = [1.5, 4] as const;

/** [niedrig, hoch] in Euro für so viele Zuschauerstunden */
export function adRange(viewerHours: number): [number, number] {
  const spots = viewerHours * AD_SPOTS_PER_HOUR;
  return [(spots * AD_SEEN[0] * AD_EUR_PER_1000[0]) / 1000, (spots * AD_SEEN[1] * AD_EUR_PER_1000[1]) / 1000];
}

/** Zuschauerstunden auf dem Server je Spieler (gemessen + in Tracker-Lücken geschätzt) */
export async function viewerHoursByPlayer(): Promise<Map<string, number>> {
  const tw = await getTwitchPage();
  const sums = new Map<string, number>();
  for (const h of tw.hours) sums.set(h.player, (sums.get(h.player) ?? 0) + h.vhOn);
  for (const f of tw.fill) sums.set(f.player, (sums.get(f.player) ?? 0) + f.vhEst);
  return sums;
}
