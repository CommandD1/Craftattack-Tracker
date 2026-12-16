import "server-only";
import { getDb } from "../core/db";
import { ensureLoaded, getState } from "../core/store";
import type { StoredSession } from "./sessions";
import { AFK_MS, AFK_FARM_WINDOW_MS, POLL_INTERVAL_MS, farmKindOf } from "../tracker/tracker";
import type { TrackerState, AfkKind } from "../core/types";
import { extraStatSql } from "./playerStats";
import { keep, keptKey, loadKept, snapshot } from "../core/snapshots";
import { cached } from "../stats/analyticsCache";
import { firstDataAt } from "./liveSessions";
import { processShared } from "@/lib/core/processShared";

/** Einzelheiten eines AFK-Farm-Abschnitts innerhalb einer AFK-Phase (für den rückwirkenden Nachtrag der Farm-Ereignisse) */
export interface AfkFarmInfo {
  /** Beginn der Farm (ms) = Beginn des ersten Abschnitts mit ausreichender Rate */
  at: number;
  /** Gefarmte Menge der Art im ersten Abschnitt und dessen Länge (Sekunden) */
  atValue: number;
  windowSeconds: number;
  /** Gefarmte Menge der Art über die ganze Farm */
  value: number;
  mobs: number;
  blocks: number;
  /** Beginn der umgebenden AFK-Phase (ms) */
  afkSince: number;
  /** Farm endete mit dem Leave (oder dem letzten Gesehen-Zeitpunkt) statt mit Bewegung */
  byLeave: boolean;
  /** Farm endete, aber die AFK-Phase lief weiter (Rate unter AFK_FARM_MIN pro Minute) */
  stillAfk: boolean;
}

/** Zeitspanne [von, bis] in ms; AFK-Phasen tragen optional die Art (AFK-Farm) und deren Einzelheiten */
export type Span = [a: number, b: number, kind?: AfkKind, farm?: AfkFarmInfo];

export function clip(sessions: StoredSession[], from: number, to: number, now: number): Map<string, Span[]> {
  const out = new Map<string, Span[]>();
  for (const s of sessions) {
    const a = Math.max(from, Date.parse(s.start));
    const b = Math.min(to, s.end ? Date.parse(s.end) : now);
    if (b <= a) continue;
    const l = out.get(s.player) ?? [];
    l.push([a, b]);
    out.set(s.player, l);
  }
  for (const l of out.values()) l.sort((x, y) => x[0] - y[0]);
  return out;
}

/* ============================================================ AFK-Phasen */

type AfkRow = {
  player: string;
  /** Millisekunden seit 1970 (als Zahl abgefragt: Datumswerte zu parsen kostete beim Profil den Großteil der Zeit) */
  at: number;
  online: boolean;
  distance: number | string | null;
  mobs: number | string | null;
  blocks: number | string | null;
  /** AFK-Zähler der Quelle (Sekunden), nur in Punkten mit Zusatzwerten */
  src: number | null;
};
const AFK_COLS = `player, (extract(epoch FROM at) * 1000)::float8 AS at, online, distance, mobs_killed AS mobs, blocks_broken AS blocks, ${extraStatSql("afkSeconds")} AS src`;

/**
 * Liegen zwei Verlaufspunkte weiter auseinander, hat der Tracker nichts aufgezeichnet: Online-Spieler bekommen
 * spätestens alle 5 Min einen Punkt (plus Poll-Jitter). Knapp darüber, weil AFK schon nach 5 Min beginnt und eine
 * Lücke sonst als Stillstand zählen würde.
 */
const AFK_GAP_MS = 8 * 60_000;

/** Sekunden aller Phasen, optional nur einer Art („none“ = AFK ohne Farm) */
export function spanSeconds(spans: Span[], kind?: AfkKind | "none"): number {
  let sum = 0;
  for (const [a, b, k] of spans) {
    if (kind === undefined || (kind === "none" ? !k : k === kind)) sum += (b - a) / 1000;
  }
  return sum;
}

/**
 * Zählerstand zu einem beliebigen Zeitpunkt aus den Verlaufspunkten einer Stillstandsphase. Der Verlauf schreibt
 * einen Punkt bei jeder Abfrage mit Änderung (sonst spätestens alle 5 Min). Zwischen zwei Punkten stand der Zähler
 * also bis kurz vor dem späteren Punkt still; der Zuwachs fällt in die letzte Abfrage davor und wird dort linear verteilt.
 * Unbekannte Werte (null) gelten als unverändert.
 */
function counterAt(list: { t: number; mobs: number | null; blocks: number | null }[], key: "mobs" | "blocks"): (x: number) => number {
  const vals: number[] = [];
  let prev = list.find((p) => p[key] !== null)?.[key] ?? 0;
  for (const p of list) {
    const v = p[key];
    prev = v === null ? prev : Math.max(prev, v);
    vals.push(prev);
  }
  let i = 0;
  return (x: number) => {
    // Aufrufe kommen in aufsteigender Zeit: Zeiger nur vorwärts bewegen
    while (i < list.length - 1 && list[i + 1].t <= x) i++;
    if (i >= list.length - 1 || x <= list[i].t) return vals[i];
    const p = list[i];
    const q = list[i + 1];
    const ramp = Math.max(p.t, q.t - POLL_INTERVAL_MS);
    if (x <= ramp) return vals[i];
    return vals[i] + ((vals[i + 1] - vals[i]) * (x - ramp)) / (q.t - ramp);
  };
}

type CounterPoint = { t: number; mobs: number | null; blocks: number | null };

/**
 * Eine AFK-Phase [a, b] ab ihrem Beginn in einzelne Minuten zerlegen: Steigen Mobs bzw. Blöcke in einer Minute um
 * mindestens AFK_FARM_MIN, ist diese Minute AFK-Farm („mobs“ bzw. „blocks“), sonst normales AFK. Nichts wird über
 * die ganze Phase aufsummiert. Aufeinanderfolgende Minuten gleicher Art werden zu einer Spanne zusammengefasst.
 * `list` sind die Zählerstände während der Phase (der erste am oder vor `a`).
 */
function farmSpans(a: number, b: number, list: CounterPoint[], byLeave: boolean): Span[] {
  const mobsAt = counterAt(list, "mobs");
  const blocksAt = counterAt(list, "blocks");
  type Seg = { a: number; b: number; kind: AfkKind | undefined; m: number; bl: number; first: number; firstMs: number };
  const segs: Seg[] = [];
  let m0 = mobsAt(a);
  let b0 = blocksAt(a);
  for (let x = a; x < b; x += AFK_FARM_WINDOW_MS) {
    const y = Math.min(b, x + AFK_FARM_WINDOW_MS);
    const ms = y - x;
    const m1 = mobsAt(y);
    const b1 = blocksAt(y);
    const m = Math.max(0, m1 - m0);
    const bl = Math.max(0, b1 - b0);
    m0 = m1;
    b0 = b1;
    const last = segs[segs.length - 1];
    // Angebrochene Schlussminute (z. B. das Stück bis „jetzt“) sagt über die Rate kaum etwas: Art vom Vorgänger
    const kind = ms < AFK_FARM_WINDOW_MS && last ? last.kind : (farmKindOf(m, bl, ms) ?? undefined);
    if (last && last.kind === kind) {
      last.b = y;
      last.m += m;
      last.bl += bl;
    } else {
      segs.push({ a: x, b: y, kind, m, bl, first: kind === "mobs" ? m : bl, firstMs: ms });
    }
  }
  if (segs.length === 0) return [[a, b]];
  return segs.map((s, i): Span => {
    if (!s.kind) return [s.a, s.b];
    const lastSeg = i === segs.length - 1;
    return [
      s.a,
      s.b,
      s.kind,
      {
        at: s.a,
        atValue: s.first,
        windowSeconds: Math.round(s.firstMs / 1000),
        value: s.kind === "mobs" ? s.m : s.bl,
        mobs: s.m,
        blocks: s.bl,
        afkSince: a,
        byLeave: byLeave && lastSeg,
        stillAfk: !lastSeg,
      },
    ];
  });
}

/** Spannen [a, b] sortieren und überlappende bzw. aneinanderstoßende zusammenfassen */
function mergeRanges(list: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of [...list].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Teile einer Phase außerhalb der (sortierten, zusammengefassten) Bereiche `cut`; Art und Farm-Angaben bleiben */
function subtractRanges(span: Span, cut: [number, number][]): Span[] {
  const [a, b, ...rest] = span;
  const out: Span[] = [];
  let x = a;
  for (const [c, d] of cut) {
    if (d <= x) continue;
    if (c >= b) break;
    if (c > x) out.push([x, c, ...rest] as Span);
    x = Math.max(x, d);
  }
  if (x < b) out.push([x, b, ...rest] as Span);
  return out;
}

/** Steigt der AFK-Zähler der Quelle in einem Intervall um so viel weniger als dessen Länge, gilt es trotzdem als ganz AFK (Zähler in 30-s-Schritten) */
const SOURCE_AFK_SLACK_MS = 45_000;
/** Der Server rechnet beim AFK-Beginn die 5 Min Stillstand rückwirkend dazu: so weit darf ein Zuwachs vor das Intervall reichen */
const SOURCE_AFK_RETRO_MS = 10 * 60_000;

/**
 * AFK laut Quelle: Der Server zählt `afkSeconds` (/api/player) hoch, solange ein Spieler AFK ist, und hält dafür die
 * Spielzeit an. AFK beginnt nach 5 Min ohne Bewegung; diese 5 Min bucht er rückwirkend von der Spielzeit auf AFK um
 * (der Zähler springt um ~300 s). Zwischen zwei Verlaufspunkten mit Zählerstand ist der Zuwachs also die AFK-Zeit bis
 * zum späteren Punkt; ein voller Zuwachs reicht dabei so weit zurück, wie er groß ist. Ein Teil-Zuwachs liegt am Rand
 * zum benachbarten AFK-Intervall (Phase endet) bzw. am Intervallende (Phase beginnt). `covered` sind die Zeiträume, für die die Quelle eine Aussage macht – dort gilt nur sie.
 */
function sourceAfkFromRows(rows: AfkRow[], now: number, state: TrackerState): Map<string, { spans: Span[]; covered: [number, number][] }> {
  const out = new Map<string, { spans: Span[]; covered: [number, number][] }>();
  let i = 0;
  while (i < rows.length) {
    const id = rows[i].player;
    const covered: [number, number][] = [];
    const afk: { a: number; b: number; byLeave: boolean }[] = [];
    const pts: CounterPoint[] = [];
    // Letzter Punkt mit Zählerstand seit ununterbrochener Online-Zeit
    let prev = null as { t: number; v: number } | null;
    let lastAt = 0;
    const step = (t: number, v: number) => {
      if (prev && t > prev.t) {
        const dt = t - prev.t;
        const gain = Math.min(dt + SOURCE_AFK_RETRO_MS, Math.max(0, (v - prev.v) * 1000));
        covered.push([prev.t, t]);
        if (gain > 0) {
          const run = afk[afk.length - 1];
          const touches = run && run.b >= prev.t;
          // Ganzes Intervall, sonst am Rand zur laufenden Phase (sie endet hier) bzw. am Ende (Phase beginnt)
          const [a, b] = gain >= dt - SOURCE_AFK_SLACK_MS ? [Math.min(prev.t, t - gain), t] : touches ? [prev.t, prev.t + gain] : [t - gain, t];
          if (run && a <= run.b) run.b = Math.max(run.b, b);
          else afk.push({ a, b, byLeave: false });
        }
      }
      prev = { t, v };
    };
    for (; i < rows.length && rows[i].player === id; i++) {
      const r = rows[i];
      const t = Number(r.at);
      if (t - lastAt > AFK_GAP_MS) prev = null;
      lastAt = t;
      if (!r.online) {
        const run = afk[afk.length - 1];
        if (prev && run && run.b >= prev.t) run.byLeave = true;
        prev = null;
        continue;
      }
      pts.push({ t, mobs: r.mobs === null ? null : Number(r.mobs), blocks: r.blocks === null ? null : Number(r.blocks) });
      if (r.src !== null) step(t, Number(r.src));
    }
    // Laufende Sitzung: jüngster Zählerstand aus dem Zustand (jede Minute frisch), läuft die Phase noch, bis jetzt
    const p = state.players[id];
    const live = p?.online ? p.detail?.stats.afkSeconds : undefined;
    const fetched = p?.detail ? Date.parse(p.detail.fetchedAt) : NaN;
    if (typeof live === "number" && fetched - lastAt <= AFK_GAP_MS) {
      step(fetched, live);
      const run = afk[afk.length - 1];
      if (run && run.b >= fetched - SOURCE_AFK_SLACK_MS && now - fetched <= 3 * POLL_INTERVAL_MS) {
        run.b = now;
        covered.push([fetched, now]);
      }
    }
    if (covered.length === 0) continue;
    const spans: Span[] = [];
    for (const run of afk) {
      const before = pts.filter((q) => q.t <= run.a).at(-1);
      const list = [...(before ? [before] : []), ...pts.filter((q) => q.t > run.a && q.t < run.b)];
      const end = pts.find((q) => q.t >= run.b);
      list.push({ t: run.b, mobs: end?.mobs ?? null, blocks: end?.blocks ?? null });
      spans.push(...farmSpans(run.a, run.b, list, run.byLeave));
    }
    out.set(id, { spans, covered: mergeRanges(covered) });
  }
  return out;
}

/**
 * AFK-Phasen aus nach Spieler und Zeit sortierten Verlaufspunkten (siehe `getAfkSpans`). Vorrang hat die Quelle
 * (`sourceAfkFromRows`); nur wo sie keine Aussage macht (vor ihrer Aufzeichnung, Datenlücken, Abfrage fehlgeschlagen),
 * gilt die eigene Erkennung (`ownAfkFromRows`). Ausnahme: stillstehend farmen (eigene Erkennung mit Farm-Art) zählt
 * immer, denn die Quelle wertet Blöcke abbauen als Aktivität (bei ≥ 10 Blöcken pro Minute 0 % AFK laut Server).
 */
function afkFromRows(rows: AfkRow[], from: number, to: number, now: number, state: TrackerState): Map<string, Span[]> {
  const own = ownAfkFromRows(rows, from, to, now, state);
  const source = sourceAfkFromRows(rows, now, state);
  const out = new Map<string, Span[]>();
  for (const id of new Set([...own.keys(), ...source.keys()])) {
    const src = source.get(id);
    const ownList = own.get(id) ?? [];
    const farms = mergeRanges(ownList.filter((s) => s[2]).map((s): [number, number] => [s[0], s[1]]));
    const list: Span[] = [];
    for (const s of src?.spans ?? []) {
      const a = Math.max(from, s[0]);
      const b = Math.min(to, s[1]);
      if (b > a) list.push(...subtractRanges([a, b, ...s.slice(2)] as Span, farms));
    }
    for (const s of ownList) list.push(...(s[2] || !src ? [s] : subtractRanges(s, src.covered)));
    if (list.length) out.set(id, list.sort((x, y) => x[0] - y[0]));
  }
  return out;
}

/**
 * Eigene AFK-Erkennung (Ersatz, wenn die Quelle keinen AFK-Zähler liefert): online, aber seit AFK_MS keine Bewegung,
 * rückwirkend ab der letzten Bewegung – so zählt auch der Server (gegen dessen Zähler abgeglichen: 5 Min, nur Strecke).
 */
function ownAfkFromRows(rows: AfkRow[], from: number, to: number, now: number, state: TrackerState): Map<string, Span[]> {
  const out = new Map<string, Span[]>();
  const add = (id: string, a: number, b: number, kind: AfkKind | undefined, farm?: AfkFarmInfo) => {
    const x = Math.max(from, a);
    const y = Math.min(to, b);
    if (y - x <= 0) return;
    const l = out.get(id) ?? [];
    l.push(kind && farm ? [x, y, kind, farm] : kind ? [x, y, kind] : [x, y]);
    out.set(id, l);
  };
  let cur: string | null = null;
  let lastMove = 0;
  let lastDist: number | null = null;
  let wasOnline = false;
  // Zähler zuletzt gesehen
  let lastMobs: number | null = null;
  let lastBlocks: number | null = null;
  // Zählerstände der laufenden Stillstandsphase (ab der letzten Bewegung), Grundlage der Farm-Abschnitte
  let pts: CounterPoint[] = [];
  const close = (id: string, t: number, byLeave = false, mobs = lastMobs, blocks = lastBlocks) => {
    if (!(wasOnline && lastDist !== null && t - lastMove >= AFK_MS)) return;
    const list = pts.filter((p) => p.t < t);
    list.push({ t, mobs, blocks });
    for (const s of farmSpans(lastMove, t, list, byLeave)) add(id, ...s);
  };
  const finish = (id: string) => {
    const p = state.players[id];
    const mobs = p?.stats.mobsKilled ?? lastMobs;
    const blocks = p?.stats.blocksBroken ?? lastBlocks;
    if (p?.online) close(id, Math.min(now, to), false, mobs, blocks);
    else if (wasOnline) close(id, Date.parse(p?.lastSeen ?? new Date(now).toISOString()), true, mobs, blocks);
  };
  const restart = (t: number, d: number | null) => {
    lastMove = t;
    lastDist = d;
    pts = [{ t, mobs: lastMobs, blocks: lastBlocks }];
  };
  let lastAt = 0;
  for (const r of rows) {
    const t = Number(r.at);
    const d = r.distance === null ? null : Number(r.distance);
    if (r.player !== cur) {
      if (cur) finish(cur);
      cur = r.player;
      lastMobs = r.mobs === null ? null : Number(r.mobs);
      lastBlocks = r.blocks === null ? null : Number(r.blocks);
      restart(t, d);
      wasOnline = r.online;
      lastAt = t;
      continue;
    }
    // Zähler des vorigen Punkts (Stand, als der Spieler zuletzt nachweislich stillstand)
    const prevMobs = lastMobs;
    const prevBlocks = lastBlocks;
    if (r.mobs !== null) lastMobs = Number(r.mobs);
    if (r.blocks !== null) lastBlocks = Number(r.blocks);
    const prevAt = lastAt;
    lastAt = t;
    // Datenlücke (Tracker stand still) oder keine Strecke bekannt: nichts über Bewegung aussagbar, also kein AFK.
    // Eine bis dahin laufende Phase endet mit dem letzten belegten Punkt; die Bewegungsuhr startet erst mit dem
    // nächsten frischen Streckenwert neu.
    if (t - prevAt > AFK_GAP_MS || (r.online && d === null)) {
      close(cur, prevAt, false, prevMobs, prevBlocks);
      wasOnline = r.online;
      restart(t, d);
      continue;
    }
    if (!r.online) {
      if (wasOnline) close(cur, t, true);
      wasOnline = false;
      restart(t, d);
      continue;
    }
    if (!wasOnline) {
      // Join: Bewegungsuhr neu starten
      wasOnline = true;
      restart(t, d);
      continue;
    }
    if (d !== null && (lastDist === null || d > lastDist)) {
      // Bewegung irgendwann zwischen dem vorigen Punkt und jetzt: Stillstand ist nur bis zum vorigen Punkt belegt.
      // (Sonst würde jede Tracker-Pause ≥ AFK_MS, z. B. ein Deploy, bei laufenden Spielern eine AFK-Phase erzeugen.)
      close(cur, prevAt, false, prevMobs, prevBlocks);
      restart(t, d);
    } else if (r.mobs !== null && r.blocks !== null) {
      // Steht weiter still: Zählerstand für die Farm-Abschnitte merken (Punkte ohne Zähler verlängern nur den Abschnitt)
      pts.push({ t, mobs: lastMobs, blocks: lastBlocks });
    }
    if (d !== null) lastDist = d;
  }
  if (cur) finish(cur);
  for (const l of out.values()) l.sort((x, y) => x[0] - y[0]);
  return out;
}

/**
 * AFK-Phasen aller Spieler aus dem Spielerverlauf: online, aber die Strecke steigt mindestens AFK_MS lang nicht.
 * Funktioniert damit auch rückwirkend für Tage vor Einführung der AFK-Erkennung. Die Phase beginnt mit der
 * letzten Bewegung und endet mit dem letzten Punkt vor der nächsten Bewegung bzw. mit dem Leave; läuft sie noch,
 * endet sie bei `now`.
 */
export async function getAfkSpans(from: number, to: number, now: number): Promise<Map<string, Span[]>> {
  return cached(`afk:${from}:${to}`, 60_000, () => loadAfkSpans(from, to, now));
}

/** Wie `getAfkSpans`, aber ohne Cache und ohne Request-Kontext (auch beim Prozessstart nutzbar). */
export async function loadAfkSpans(from: number, to: number, now: number): Promise<Map<string, Span[]>> {
  await ensureLoaded();
  const db = await getDb();
  const state = await getState();
  // Vorlauf, damit die letzte Bewegung vor `from` bekannt ist
  const range = [new Date(from - 12 * 3600_000), new Date(to)];
  // Spielerweise laden: der gesamte Verlauf (über eine Million Zeilen) passt nicht auf einmal in den Speicher,
  // und die Erkennung arbeitet ohnehin je Spieler.
  const players = (await db.query<{ player: string }>(`SELECT p.id AS player FROM players p WHERE EXISTS (SELECT 1 FROM player_history h WHERE h.player = p.id AND h.at >= $1 AND h.at < $2)`, range)).rows;
  const out = new Map<string, Span[]>();
  for (const { player } of players) {
    const rows = (await db.query<AfkRow>(`SELECT ${AFK_COLS} FROM player_history WHERE player = $1 AND at >= $2 AND at < $3 ORDER BY at`, [player, ...range])).rows;
    for (const [id, spans] of afkFromRows(rows, from, to, now, state)) out.set(id, spans);
  }
  return out;
}

/**
 * AFK-Phasen aller Spieler über die gesamte Laufzeit (für Bestenliste und Graph). Liest den ganzen Spieler-Verlauf
 * (über eine Million Zeilen), deshalb rechnet das der Tracker alle 10 Min vor (lib/core/snapshotJobs.ts); die Website liest
 * nur das Ergebnis. Ob jemand gerade AFK ist, kommt aus dem Live-Zustand, nicht aus der Vorberechnung.
 */
export const AFK_SNAPSHOT = "afk-spans";
export const AFK_SNAPSHOT_MS = 10 * 60_000;

/**
 * Fest stehender Teil: alles vor `cut` (Beginn des vorletzten Tages, UTC). Einmal je Tag und nach einem Neustart neu
 * gerechnet; sonst nur die letzten ein bis zwei Tage (vorher ~30 s für den ganzen Verlauf, alle 10 Minuten).
 * Nachträglich geänderter Verlauf älterer Tage (Nachtragen) zeigt sich so erst mit dem nächsten Tageswechsel.
 */
const AFK_TAIL_MS = 2 * 86_400_000;
const M = processShared("players/afk", () => ({
  afkBase: null as { cut: number; spans: Map<string, Span[]> } | null,
}));

/** Zwei an `cut` zerschnittene Teile derselben Phase wieder zusammensetzen (Farm-Abschnitte bleiben getrennt) */
function joinAt(cut: number, a: Span[], b: Span[]): Span[] {
  const last = a.at(-1);
  const first = b[0];
  if (last && first && last[1] === cut && first[0] === cut && last[2] === first[2] && !last[3] && !first[3]) return [...a.slice(0, -1), (last[2] ? [last[0], first[1], last[2]] : [last[0], first[1]]) as Span, ...b.slice(1)];
  return [...a, ...b];
}

/** Ohne Request-Kontext (auch im Tracker nutzbar) */
export async function computeAllAfkSpans(): Promise<Map<string, Span[]>> {
  const now = Date.now();
  const cut = Math.floor((now - AFK_TAIL_MS) / 86_400_000) * 86_400_000;
  if (M.afkBase?.cut !== cut) {
    const key = keptKey("afk", [loadAfkSpans, afkFromRows, ownAfkFromRows, sourceAfkFromRows, farmSpans, AFK_MS, AFK_FARM_WINDOW_MS, POLL_INTERVAL_MS, AFK_GAP_MS]);
    const kept = await loadKept<{ cut: number; spans: Map<string, Span[]> }>(key);
    if (kept?.cut === cut) M.afkBase = kept;
    else {
      M.afkBase = { cut, spans: await loadAfkSpans(0, cut, now) };
      await keep(key, M.afkBase);
    }
  }
  const tail = await loadAfkSpans(cut, now, now);
  const out = new Map<string, Span[]>();
  for (const id of new Set([...M.afkBase.spans.keys(), ...tail.keys()])) out.set(id, joinAt(cut, M.afkBase.spans.get(id) ?? [], tail.get(id) ?? []));
  return out;
}

export async function getAllAfkSpans(): Promise<Map<string, Span[]>> {
  return cached("afk:all", 60_000, async () => (await snapshot(AFK_SNAPSHOT, computeAllAfkSpans, AFK_SNAPSHOT_MS)).value);
}

/** AFK-Bestenliste: Summe der AFK-Phasen je Spieler (optional nur einer Art), optional nur bis zu einem Zeitpunkt (für ▲/▼). */
export async function getAfkBoard(kind?: AfkKind, untilMsAgo = 0): Promise<{ id: string; name: string; uuid: string; value: number; online: boolean; afkNow: boolean }[]> {
  const [spans, state] = await Promise.all([getAllAfkSpans(), getState()]);
  const until = Date.now() - untilMsAgo;
  const rows: { id: string; name: string; uuid: string; value: number; online: boolean; afkNow: boolean }[] = [];
  for (const [id, all] of spans) {
    const list = kind ? all.filter((s) => s[2] === kind) : all;
    let sum = 0;
    let afkNow = false;
    for (const [a, b] of list) {
      sum += Math.max(0, Math.min(b, until) - a) / 1000;
      if (untilMsAgo === 0 && b >= until - AFK_SNAPSHOT_MS - 90_000 && state.players[id]?.online && state.players[id]?.afkSince) afkNow = true;
    }
    if (sum <= 0) continue;
    const p = state.players[id];
    rows.push({ id, name: p?.name ?? id, uuid: p?.uuid ?? "", value: Math.round(sum), online: p?.online ?? false, afkNow });
  }
  return rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "de"));
}

/** Ränge der AFK-Bestenliste vor `hoursAgo` Stunden */
export async function getAfkRanksBefore(hoursAgo = 24, kind?: AfkKind): Promise<Record<string, number>> {
  return cached(`afkRanksBefore:${hoursAgo}:${kind ?? "alle"}`, 300_000, async () => {
    const rows = await getAfkBoard(kind, hoursAgo * 3600_000);
    return Object.fromEntries(rows.map((r, i) => [r.id, i + 1]));
  });
}

/**
 * AFK-Zeit als Zeitreihe für den Graph-Baukasten: kumulierte AFK-Sekunden je Spieler (oder aller zusammen)
 * zum Ende jedes Bündels.
 */
export async function getAfkSeries(q: { players: string[]; from: number | null; to: number | null; bucketMinutes: number | null; mode: "wert" | "zuwachs"; kind?: AfkKind }): Promise<{
  series: { id: string; name: string; points: { at: string; v: number }[] }[];
  bucketMinutes: number;
}> {
  const [spans, state, first] = await Promise.all([getAllAfkSpans(), getState(), firstDataAt()]);
  const now = Date.now();
  const from = q.from ?? first ?? now;
  const to = Math.min(q.to ?? now, now);
  const spanMin = Math.max(1, (to - from) / 60_000);
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];
  const minutes = q.bucketMinutes ?? (steps.find((s) => s >= 5 && spanMin / s <= 600) ?? 1440);
  const stepMs = minutes * 60_000;
  const t0 = Math.floor(from / stepMs) * stepMs;
  const ids = q.players.length ? q.players : [...spans.keys()];
  const pick = (id: string) => (spans.get(id) ?? []).filter((s) => !q.kind || s[2] === q.kind);
  const cumulative = (list: Span[]) => {
    const points: { at: string; v: number }[] = [];
    let acc = 0;
    let k = 0;
    for (let t = t0; t <= to; t += stepMs) {
      const end = t + stepMs;
      // Alle Phasen, die vor `end` liegen, aufaddieren (Phasen sind sortiert)
      while (k < list.length && list[k][1] <= end) {
        acc += (list[k][1] - list[k][0]) / 1000;
        k++;
      }
      let partial = 0;
      for (let j = k; j < list.length && list[j][0] < end; j++) partial += Math.max(0, end - list[j][0]) / 1000;
      points.push({ at: new Date(Math.min(end, now)).toISOString(), v: Math.round(acc + partial) });
    }
    return points;
  };
  let series: { id: string; name: string; points: { at: string; v: number }[] }[];
  if (q.players.length) {
    series = ids.map((id) => ({ id, name: state.players[id]?.name ?? id, points: cumulative(pick(id)) }));
  } else {
    const all = ids.map((id) => cumulative(pick(id)));
    const n = all[0]?.length ?? 0;
    const points = Array.from({ length: n }, (_, i) => ({ at: all[0][i].at, v: all.reduce((s, l) => s + (l[i]?.v ?? 0), 0) }));
    series = [{ id: "alle", name: "Alle Spieler", points }];
  }
  if (q.mode === "zuwachs") {
    series = series.map((s) => ({ ...s, points: s.points.slice(1).map((p, i) => ({ at: p.at, v: Math.max(0, p.v - s.points[i].v) })) }));
  }
  return { series, bucketMinutes: minutes };
}

/** AFK-Phasen eines Spielers über die gesamte Laufzeit. */
export async function getPlayerAfkSpans(id: string): Promise<Span[]> {
  return cached(`afk:player:${id}`, 60_000, async () => {
    await ensureLoaded();
    const db = await getDb();
    const now = Date.now();
    // Offline-Punkte mitten in einer Offline-Strecke tragen nichts bei: Der erste beendet die Sitzung, der letzte liefert
    // die Zählerstände vor dem Join. Die übrigen weglassen, das sind bei Streamern rund 40 % der Zeilen.
    const rows = (
      await db.query<AfkRow>(
        `SELECT ${AFK_COLS}
           FROM (SELECT *, lag(online) OVER w AS was, lead(online) OVER w AS nxt FROM player_history WHERE player = $1 WINDOW w AS (ORDER BY at)) h
          WHERE online OR was IS DISTINCT FROM false OR nxt IS DISTINCT FROM false ORDER BY h.at`,
        [id],
      )
    ).rows;
    return afkFromRows(rows, 0, now, now, await getState()).get(id) ?? [];
  });
}
