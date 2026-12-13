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
import { dayStart, shiftDay } from "@/lib/core/days";
import type { TreffpunktData } from "./Treffpunkt";

/** Lücken bis zu so vielen Minuten in derselben Gruppe werden geschlossen (Lesepausen der Texterkennung) */
const GAP = 5;
/** Online-Zeiten reichen so weit in den nächsten Tag, damit der Plan Abgänge kurz nach Mitternacht vorbereiten kann */
export const AFTER = 60;
/** Kürzere Live-Stücke außerhalb des Servers (meist nur Lücken beim Ein- und Ausloggen) zeigt der Außenring nicht */
const MIN_RING = 4;
/** Raid höchstens so viele Minuten nach dem Ausloggen: „dieselbe Minute“, Punkte vom letzten Platz im Kreis (wie RAID_RECENT in Treffpunkt.tsx) */
const RAID_RECENT = 1;

/** Abschnitte [von, bis, Art] ohne die Zeiten in `holes` */
function minus(spans: [number, number, number][], holes: [number, number][]): [number, number, number][] {
  let out = spans;
  for (const [h0, h1] of holes)
    out = out.flatMap(([a, b, k]): [number, number, number][] =>
      h1 <= a || h0 >= b ? [[a, b, k]] : [...(h0 > a ? [[a, h0, k] as [number, number, number]] : []), ...(h1 < b ? [[h1, b, k] as [number, number, number]] : [])],
    );
  return out;
}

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
  const list = await readFile(join(REVIEW_DIR, "ingame-chat", `${day}.json`), "utf8").then(
    (s) => JSON.parse(s) as { t: number; p: string; k: string; x: string }[],
    () => [],
  );
  const out: TreffpunktData["ingame"] = [];
  for (const e of list)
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
      ? [[Math.round(((e.at.getTime() - t0) / 60_000) * 100) / 100, e.player && names[e.player] ? e.player : null, (e.player && names[e.player]?.name) || e.login || "?", e.target, e.value ?? 0] as TreffpunktData["raids"][number]]
      : [],
  );
}

/** Rohdaten eines Voicechat-Spieltags (06:00–06:00) */
async function readVoice(day: string): Promise<VoicePublicDay | null> {
  const raw = await readVoicePublicDay(day);
  try {
    return raw ? (JSON.parse(raw) as VoicePublicDay) : null;
  } catch {
    return null;
  }
}

/**
 * Voicechat eines Kalendertags (00–24 Uhr Berlin): die Dateien gelten je Spieltag 06:00–06:00, also 0–6 Uhr aus dem
 * Vortag und 6–24 Uhr aus dem eigenen. Gruppennummern werden neu vergeben; eine Gruppe, die um 6 Uhr mit denselben
 * Leuten weiterläuft, behält ihre Nummer, damit ihre Blase stehen bleibt.
 */
function mergeVoice(t0: number, files: (VoicePublicDay | null)[]): { rows: Record<string, [number, number, number][]>; colors: number[] } {
  const rows: Record<string, [number, number, number][]> = {};
  const colors: number[] = [];
  // Mitglieder je (neuer) Gruppe am Ende der ersten Datei
  let endOf = new Map<number, Set<string>>();
  for (const [fi, f] of files.entries()) {
    if (!f) continue;
    const off = Math.round((f.start * 1000 - t0) / 60_000);
    const used = new Map<number, number>();
    const startOf = new Map<number, Set<string>>();
    if (fi > 0)
      for (const [p, list] of Object.entries(f.rows))
        for (const [a, , g] of list) if (a <= 1) (startOf.get(g) ?? startOf.set(g, new Set()).get(g)!).add(p);
    // Gruppen der zweiten Datei, die eine der ersten fortsetzen (mehr als die Hälfte gemeinsam)
    const alias = new Map<number, number>();
    const taken = new Set<number>();
    for (const [g, ms] of startOf) {
      let best: [number, number] | null = null;
      for (const [h, ps] of endOf) {
        const both = [...ms].filter((p) => ps.has(p)).length;
        if (both * 2 > Math.max(ms.size, ps.size) && !taken.has(h) && (!best || both > best[1])) best = [h, both];
      }
      if (best) {
        alias.set(g, best[0]);
        taken.add(best[0]);
      }
    }
    const id = (g: number) => {
      const a = alias.get(g);
      if (a !== undefined) return a;
      let k = used.get(g);
      if (k === undefined) {
        k = colors.length;
        colors.push(f.colors[g] ?? g);
        used.set(g, k);
      }
      return k;
    };
    const ends = new Map<number, Set<string>>();
    for (const [p, list] of Object.entries(f.rows))
      for (const [a, b, g] of list) {
        const a1 = Math.max(0, a + off);
        const b1 = Math.min(1439, b + off);
        if (b1 < a1) continue;
        const k = id(g);
        (rows[p] ??= []).push([a1, b1, k]);
        if (fi === 0 && b >= 1438) (ends.get(k) ?? ends.set(k, new Set()).get(k)!).add(p);
      }
    if (fi === 0) endOf = ends;
  }
  return { rows, colors };
}

/** Daten eines Kalendertags (00–24 Uhr Berlin) für den Treffpunkt; `next` = folgender Tag mit Voicechat-Daten */
export async function loadTreffpunktDay(day: string, next: string | null): Promise<TreffpunktData | null> {
  const [prevFile, ownFile, sessions] = await Promise.all([readVoice(shiftDay(day, -1)), readVoice(day), getAllSessions()]);
  if (!ownFile && !prevFile) return null;
  const { players } = await getState();
  const t0 = dayStart(day);
  const t1 = t0 + (24 * 60 + AFTER) * 60_000;
  const merged = mergeVoice(t0, [prevFile, ownFile]);
  const file = { day, rows: merged.rows, colors: merged.colors };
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

  // Live, aber nicht auf dem Server: äußerer Ring (auch Spieler, die an dem Tag gar nicht online waren)
  const ring: TreffpunktData["ring"] = [];
  const offIds = new Set([...liveAll.keys(), ...yt.filter((x) => x.start < end && x.end > t0).map((x) => x.player)]);
  for (const id of offIds) {
    const pl = players[id];
    if (!pl) continue;
    const spans: [number, number, number][] = (liveAll.get(id) ?? []).map(([a, b]) => [min(a), min(b), 0]);
    for (const x of yt)
      if (x.player === id && x.start < end && x.end > t0 && !spans.some(([a, b]) => a < min(x.end) && b > min(x.start)))
        spans.push([min(Math.max(x.start, t0)), min(Math.min(x.end, end)), 1]);
    const out = minus(spans, online[id] ?? []).filter(([a, b]) => b - a >= MIN_RING);
    if (out.length) ring.push({ id, name: pl.name, uuid: pl.uuid ?? null, spans: out.sort((x, y) => x[0] - y[0]) });
  }
  const [ingame, raids] = await Promise.all([loadIngame(file.day, t0, keep), loadRaids(t0, keep, players)]);
  // Wer raidet und dabei nicht auf dem Server ist, steht rund um den Raid auf dem Außenring (der Stream endet oft
  // schon vor dem Raid-Ereignis), damit die Punkte von ihm ausgehen. Hat er in derselben Minute ausgeloggt, gehen
  // die Punkte von seinem letzten Platz im Kreis aus (Treffpunkt.tsx), dann braucht es den Außenring nicht.
  for (const [m, from] of raids) {
    if (!from || (online[from] ?? []).some(([a, b]) => a <= m && m < b + RAID_RECENT)) continue;
    let r = ring.find((x) => x.id === from);
    if (!r) ring.push((r = { id: from, name: players[from]!.name, uuid: players[from]!.uuid ?? null, spans: [] }));
    const all = [...r.spans, ...minus([[Math.max(0, m - 8), Math.min(1440, m + 6), 0]], online[from] ?? [])].sort((x, y) => x[0] - y[0]);
    r.spans = [];
    for (const sp of all) {
      const last = r.spans.at(-1);
      if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
      else r.spans.push([...sp]);
    }
  }
  ring.sort((x, y) => x.name.localeCompare(y.name, "de"));

  return {
    chat,
    ingame,
    raids,
    ring,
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
