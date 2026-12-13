import "server-only";
import { getState } from "@/lib/core/store";
import { getAllSessions } from "@/lib/players/sessions";
import { readVoicePublicDay, type VoicePublicDay } from "@/lib/voice/voiceSummary";
import { getLiveSessions } from "@/lib/players/liveSessions";
import { clip, getAfkSpans } from "@/lib/players/afk";
import { findVodAt } from "@/lib/twitch/twitch";
import { getYoutubeLives } from "@/lib/youtube/youtubeLive";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "@/lib/core/reviewDir";
import { getDb } from "@/lib/core/db";
import type { TreffpunktData } from "./Treffpunkt";

/** Lücken bis zu so vielen Minuten in derselben Gruppe werden geschlossen (Lesepausen der Texterkennung) */
const GAP = 5;
/** Online-Zeiten reichen so weit in den nächsten Tag, damit der Plan Abgänge kurz nach 6 Uhr vorbereiten kann */
export const AFTER = 60;

type P2P = [number, string, string, string];
let p2pCache: { mtime: number; msgs: P2P[] } | null = null;
/** Nachrichten von Spielern im Twitch-Chat anderer Spieler (~/craftattack-stats/scripts/chat/export-twitch-p2p.mjs) */
async function loadP2P(): Promise<P2P[]> {
  const file = join(REVIEW_DIR, "twitch-p2p.json");
  try {
    const { mtimeMs } = await stat(file);
    if (p2pCache?.mtime !== mtimeMs) p2pCache = { mtime: mtimeMs, msgs: (JSON.parse(await readFile(file, "utf8")) as { msgs: P2P[] }).msgs };
    return p2pCache.msgs;
  } catch {
    return [];
  }
}

/** Ingame-Chat (öffentlich wie /ingame-chat, ~/craftattack-stats/scripts/chat/export-ingame-chat.mjs; Dateien je Kalendertag) */
async function loadIngame(day: string, t0: number, keep: Set<string>): Promise<TreffpunktData["ingame"]> {
  const nextDay = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const files = await Promise.all(
    [day, nextDay].map((d) =>
      readFile(join(REVIEW_DIR, "ingame-chat", `${d}.json`), "utf8").then(
        (s) => JSON.parse(s) as { t: number; p: string; k: string; x: string }[],
        () => [],
      ),
    ),
  );
  const out: TreffpunktData["ingame"] = [];
  for (const e of files.flat())
    if (e.k === "c" && e.t >= t0 && e.t < t0 + 1440 * 60_000 && keep.has(e.p)) out.push([Math.round(((e.t - t0) / 60_000) * 100) / 100, e.p, e.x.slice(0, 140)]);
  return out.sort((a, b) => a[0] - b[0]);
}

/** Raids des Tages, bei denen das Ziel an diesem Tag online war (der Raidende muss nicht auf dem Server sein) */
async function loadRaids(t0: number, keep: Set<string>, names: Record<string, { name: string }>): Promise<TreffpunktData["raids"]> {
  const r = await (await getDb()).query<{ at: Date; player: string | null; value: number | null; target: string | null; login: string | null }>(
    `SELECT at, player, value, meta->>'raidTargetPlayerId' AS target, meta->>'raidLogin' AS login FROM events
      WHERE type = 'raid' AND at >= $1 AND at < $2 ORDER BY at`,
    [new Date(t0), new Date(t0 + 1440 * 60_000)],
  );
  return r.rows.flatMap((e) =>
    e.target && keep.has(e.target)
      ? [[Math.round(((e.at.getTime() - t0) / 60_000) * 100) / 100, e.player && keep.has(e.player) ? e.player : null, (e.player && names[e.player]?.name) || e.login || "?", e.target, e.value ?? 0] as TreffpunktData["raids"][number]]
      : [],
  );
}

/** Daten eines Spieltags (06:00–06:00) für den Treffpunkt; `next` = folgender Tag mit Voicechat-Daten */
export async function loadTreffpunktDay(day: string, next: string | null): Promise<TreffpunktData | null> {
  const [raw, sessions] = await Promise.all([readVoicePublicDay(day), getAllSessions()]);
  const file = raw ? (JSON.parse(raw) as VoicePublicDay) : null;
  if (!file) return null;
  const { players } = await getState();
  const t0 = file.start * 1000;
  const t1 = t0 + (24 * 60 + AFTER) * 60_000;
  const now = Date.now();
  const online: TreffpunktData["online"] = {};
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
  const voice: TreffpunktData["voice"] = {};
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

  // Live (Twitch, sonst YouTube) und AFK wie im Zeitstrahl; Aufzeichnung je Live-Abschnitt mit Position am Anfang
  const end = Math.min(t0 + 24 * 3_600_000, now);
  const [lives, afkAll, yt, p2p] = await Promise.all([getLiveSessions(), getAfkSpans(t0, end, now), getYoutubeLives(), loadP2P()]);
  const liveAll = clip(lives, t0, end, now);
  const keep = new Set(ids);
  const min = (t: number) => Math.round(((t - t0) / 60_000) * 10) / 10;
  const live: TreffpunktData["live"] = {};
  const afk: TreffpunktData["afk"] = {};
  await Promise.all(
    ids.map(async (id) => {
      const login = players[id]?.twitchLogin ?? players[id]?.live?.login;
      const out: TreffpunktData["live"][string] = [];
      for (const [a, b] of liveAll.get(id) ?? []) {
        const tw = login ? await findVodAt(login, a).catch(() => null) : null;
        const y = tw ? null : yt.find((x) => x.player === id && x.start < b && x.end > a);
        out.push({
          a: min(a),
          b: min(b),
          vod: tw ? { kind: "twitch", id: tw.vodId, offset: tw.offset } : y ? { kind: "youtube", id: y.id, offset: Math.max(0, (a - y.start) / 1000) } : null,
        });
      }
      // nur auf YouTube gestreamt
      for (const x of yt) {
        if (x.player !== id || x.start >= end || x.end <= t0) continue;
        const a = Math.max(x.start, t0);
        const b = Math.min(x.end, end);
        if (b > a && !out.some((o) => o.a < min(b) && o.b > min(a))) out.push({ a: min(a), b: min(b), vod: { kind: "youtube", id: x.id, offset: (a - x.start) / 1000 }, youtube: true });
      }
      if (out.length) live[id] = out.sort((x, y) => x.a - y.a);
      const sp = afkAll.get(id);
      if (sp?.length) afk[id] = sp.map(([a, b, kind]) => [min(a), min(b), kind ?? null]);
    }),
  );
  for (const id of Object.keys(live)) if (!keep.has(id)) delete live[id];

  // Twitch-Chat zwischen Spielern des Tages
  const chat: TreffpunktData["chat"] = [];
  for (const [ms, from, to, text] of p2p)
    if (ms >= t0 && ms < t0 + 1440 * 60_000 && keep.has(from) && keep.has(to)) chat.push([Math.round(((ms - t0) / 60_000) * 100) / 100, from, to, text]);

  const [ingame, raids] = await Promise.all([loadIngame(file.day, t0, keep), loadRaids(t0, keep, players)]);

  return {
    chat,
    ingame,
    raids,
    live,
    afk,
    day: file.day,
    next,
    start: t0,
    players: ids.map((id) => ({ id, name: players[id]!.name, uuid: players[id]!.uuid ?? null })),
    online: Object.fromEntries(ids.filter((id) => online[id]).map((id) => [id, online[id]!])),
    voice: Object.fromEntries(ids.filter((id) => voice[id]).map((id) => [id, voice[id]!])),
    colors: file.colors,
  };
}
