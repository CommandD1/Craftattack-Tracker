import "server-only";
import { getState } from "@/lib/core/store";
import { getAllSessions } from "@/lib/players/sessions";
import { readVoicePublicDay, type VoicePublicDay } from "@/lib/voice/voiceSummary";
import type { WabernData } from "./Wabern";

/** Lücken bis zu so vielen Minuten in derselben Gruppe werden geschlossen (Lesepausen der Texterkennung) */
const GAP = 5;
/** Online-Zeiten reichen so weit in den nächsten Tag, damit der Plan Abgänge kurz nach 6 Uhr vorbereiten kann */
export const AFTER = 60;

/** Daten eines Spieltags (06:00–06:00) für Wabern; `next` = folgender Tag mit Voicechat-Daten */
export async function loadWabernDay(day: string, next: string | null): Promise<WabernData | null> {
  const [raw, sessions] = await Promise.all([readVoicePublicDay(day), getAllSessions()]);
  const file = raw ? (JSON.parse(raw) as VoicePublicDay) : null;
  if (!file) return null;
  const { players } = await getState();
  const t0 = file.start * 1000;
  const t1 = t0 + (24 * 60 + AFTER) * 60_000;
  const now = Date.now();
  const online: WabernData["online"] = {};
  for (const s of sessions) {
    const a = Date.parse(s.start);
    const b = s.end ? Date.parse(s.end) : now;
    if (b <= t0 || a >= t1) continue;
    (online[s.player] ??= []).push([Math.max(0, Math.floor((a - t0) / 60_000)), Math.min(1440 + AFTER, Math.ceil((b - t0) / 60_000))]);
  }
  // Kurze Lücken zwischen zwei Sitzungen schließen, sonst blinken Köpfe bei schnellem Abspielen
  for (const list of Object.values(online)) {
    list.sort((x, y) => x[0] - y[0]);
    for (let k = list.length - 1; k > 0; k--)
      if (list[k][0] - list[k - 1][1] <= GAP) {
        list[k - 1][1] = Math.max(list[k - 1][1], list[k][1]);
        list.splice(k, 1);
      }
  }
  const voice: WabernData["voice"] = {};
  for (const [p, list] of Object.entries(file.rows)) {
    const out: [number, number, number][] = [];
    for (const [a, b, g] of [...list].sort((x, y) => x[0] - y[0])) {
      const last = out.at(-1);
      if (last && last[2] === g && a - last[1] <= GAP) last[1] = Math.max(last[1], b + 1);
      else out.push([a, b + 1, g]);
    }
    voice[p] = out;
  }
  // Nur wer am Tag selbst online war; die Stunde danach dient nur der Vorausschau
  const ids = [...new Set([...Object.keys(online).filter((id) => online[id]!.some(([a]) => a < 1440)), ...Object.keys(voice)])].filter(
    (id) => players[id],
  );
  ids.sort((a, b) => players[a]!.name.localeCompare(players[b]!.name, "de"));
  return {
    day: file.day,
    next,
    start: t0,
    players: ids.map((id) => ({ id, name: players[id]!.name, uuid: players[id]!.uuid ?? null })),
    online: Object.fromEntries(ids.filter((id) => online[id]).map((id) => [id, online[id]!])),
    voice: Object.fromEntries(ids.filter((id) => voice[id]).map((id) => [id, voice[id]!])),
    colors: file.colors,
  };
}
