import "server-only";
import { getDb } from "./db";
import { runsTracker, servesWeb } from "./mode";
import { processShared } from "@/lib/core/processShared";

/**
 * Vorberechnete Auswertungen: Der Tracker rechnet teure Dinge (Zuschauerwanderung, Netz, Gruppen über die Zeit) alle
 * paar Minuten im Hintergrund und legt das Ergebnis in `snapshots` ab. Die Website liest nur noch das fertige
 * Ergebnis, statt bei einem Seitenaufruf sekundenlang zu rechnen (das blockierte währenddessen alle anderen Anfragen).
 * Nach einem Neustart ist das letzte Ergebnis sofort da.
 *
 * Gibt es noch kein Ergebnis (erster Start), rechnet die Website einmal selbst.
 */

export interface Snapshot<T> {
  value: T;
  /** ms: wann berechnet */
  at: number;
}

/** So oft fragt die Website nach, ob es ein neueres Ergebnis gibt */
const CHECK_MS = 60_000;

const mem = processShared("core/snapshots:mem", () => new Map<string, { at: number; checked: number; value: unknown }>());
const pending = processShared("core/snapshots:pending", () => new Map<string, Promise<Snapshot<unknown>>>());

/** JSON mit Maps (als {"__map": [[k, v], …]}) */
const replacer = (_k: string, v: unknown) => (v instanceof Map ? { __map: [...v] } : v);
const reviver = (_k: string, v: unknown) => (v && typeof v === "object" && "__map" in v ? new Map((v as { __map: [unknown, unknown][] }).__map) : v);

async function read<T>(key: string, knownAt: number | null): Promise<Snapshot<T> | "same" | null> {
  const db = await getDb();
  const r = await db.query<{ at: Date }>(`SELECT at FROM snapshots WHERE key = $1`, [key]);
  const at = r.rows[0]?.at.getTime();
  if (at === undefined) return null;
  if (knownAt === at) return "same";
  const d = await db.query<{ data: string }>(`SELECT data FROM snapshots WHERE key = $1`, [key]);
  if (!d.rows[0]) return null;
  return { value: JSON.parse(d.rows[0].data, reviver) as T, at };
}

export async function writeSnapshot(key: string, value: unknown, at = Date.now()) {
  const db = await getDb();
  await db.query(
    `INSERT INTO snapshots (key, at, data) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET at = EXCLUDED.at, data = EXCLUDED.data`,
    [key, new Date(at), JSON.stringify(value, replacer)],
  );
  mem.set(key, { at, checked: Date.now(), value });
}

/**
 * Fest stehende Zwischenergebnisse (abgeschlossene Tage) über Neustarts retten: Der Tracker startet bei jedem Deploy
 * neu und müsste sonst z. B. die AFK-Phasen der ganzen Staffel (~30 s) neu rechnen. `code` sind die rechnenden
 * Funktionen: Ihr Quelltext fließt in einen Fingerabdruck, ändert sich die Rechnung, gilt das Gespeicherte nicht mehr.
 */
export function keptKey(name: string, code: unknown[]): string {
  let h = 2166136261;
  for (const c of code) {
    const s = typeof c === "function" ? c.toString() : JSON.stringify(c);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return `fest:${name}:${(h >>> 0).toString(36)}`;
}

export async function loadKept<T>(key: string): Promise<T | null> {
  const r = await read<T>(key, null).catch(() => null);
  return r && r !== "same" ? r.value : null;
}

/**
 * Auswertung, die nur von einem Datenstand abhängt (z. B. vom Kartenexport): Der Tracker rechnet neu, sobald sich
 * `version` ändert, und hält das Ergebnis nicht im Speicher. Die Website liest mit `loadStored` und bekommt bis
 * dahin das vorige Ergebnis. `compute` ohne Ergebnis (null) lässt das alte stehen.
 */
export async function refreshStored(key: string, version: string, compute: () => Promise<unknown>): Promise<void> {
  const db = await getDb();
  const head = `{"version":${JSON.stringify(version)},`;
  const known = await db.query(`SELECT 1 FROM snapshots WHERE key = $1 AND left(data, $2) = $3`, [key, head.length, head]);
  if (known.rows.length) return;
  const value = await compute();
  if (value === null) return;
  await db.query(
    `INSERT INTO snapshots (key, at, data) VALUES ($1, now(), $2) ON CONFLICT (key) DO UPDATE SET at = EXCLUDED.at, data = EXCLUDED.data`,
    [key, JSON.stringify({ version, value }, replacer)],
  );
}

export async function loadStored<T>(key: string): Promise<T | null> {
  const r = await read<{ version: string; value: T }>(key, null);
  return r && r !== "same" ? r.value.value : null;
}

/** Nur der Tracker legt ab; alte Fingerabdrücke desselben Namens werden entfernt */
export async function keep(key: string, value: unknown): Promise<void> {
  if (!runsTracker()) return;
  try {
    const db = await getDb();
    await db.query(`DELETE FROM snapshots WHERE key LIKE $1 AND key <> $2`, [`${key.slice(0, key.lastIndexOf(":") + 1)}%`, key]);
    await db.query(
      `INSERT INTO snapshots (key, at, data) VALUES ($1, now(), $2) ON CONFLICT (key) DO UPDATE SET at = EXCLUDED.at, data = EXCLUDED.data`,
      [key, JSON.stringify(value, replacer)],
    );
  } catch (e) {
    console.warn(`[snapshot] ${key} nicht abgelegt:`, e instanceof Error ? e.message : e);
  }
}

/**
 * Ergebnis für `key`: aus dem Speicher, sonst aus der Datenbank, sonst einmal selbst gerechnet.
 * Im reinen Tracker (und lokal ohne Trennung) rechnet `compute` selbst und legt das Ergebnis ab, wenn es älter als
 * `maxAgeMs` ist.
 */
export async function snapshot<T>(key: string, compute: () => Promise<T>, maxAgeMs: number): Promise<Snapshot<T>> {
  const now = Date.now();
  const m = mem.get(key);
  const producer = runsTracker();
  if (m && (producer ? now - m.at < maxAgeMs : now - m.checked < CHECK_MS)) return { value: m.value as T, at: m.at };
  let p = pending.get(key) as Promise<Snapshot<T>> | undefined;
  if (!p) {
    p = (async (): Promise<Snapshot<T>> => {
      if (!producer || servesWeb()) {
        const got = await read<T>(key, m?.at ?? null).catch(() => null);
        if (got === "same" && m) {
          m.checked = Date.now();
          if (!producer || Date.now() - m.at < maxAgeMs) return { value: m.value as T, at: m.at };
        } else if (got && got !== "same") {
          mem.set(key, { at: got.at, checked: Date.now(), value: got.value });
          if (!producer || Date.now() - got.at < maxAgeMs) return got;
        }
        // Website mit altem Ergebnis: das alte nehmen, der Tracker rechnet bald neu
        if (!producer && m) return { value: m.value as T, at: m.at };
      }
      const value = await compute();
      const at = Date.now();
      await writeSnapshot(key, value, at).catch((e: unknown) => {
        mem.set(key, { at, checked: Date.now(), value });
        console.error(`[snapshot] ${key} nicht gespeichert:`, e instanceof Error ? e.message : e);
      });
      return { value, at };
    })().finally(() => pending.delete(key));
    pending.set(key, p as Promise<Snapshot<unknown>>);
  }
  return p;
}
