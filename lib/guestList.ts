import "server-only";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Gästeliste (lib/guests.ts): von Hand in FACE_REVIEW_DIR/guests.json, ohne Datei nur JJCrash */
const FILE = join(process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review"), "guests.json");
const DEFAULT_GUESTS: Guest[] = [{ login: "jjcrash", name: "JJCrash", note: "Tötete am 22.10. mehrere Spieler, streamt „Craft Attack 14“" }];

export interface Guest {
  login: string;
  /** Anzeigename (sonst der Login) */
  name?: string;
  note?: string;
}

let cache: { mtime: number; list: Guest[] } | null = null;

/** Gästeliste aus der Datei (bei jedem Aufruf nur ein stat, gelesen nur nach Änderung) */
export async function loadGuests(): Promise<Guest[]> {
  const m = await stat(FILE).catch(() => null);
  if (!m) return DEFAULT_GUESTS;
  if (cache?.mtime === m.mtimeMs) return cache.list;
  try {
    const j = JSON.parse(await readFile(FILE, "utf8")) as { guests?: Guest[] };
    const list = (j.guests ?? [])
      .map((g) => ({ login: String(g.login ?? "").toLowerCase().trim(), name: g.name, note: g.note }))
      .filter((g) => /^[a-z0-9_]{3,25}$/.test(g.login))
      .slice(0, 50);
    cache = { mtime: m.mtimeMs, list };
    return list;
  } catch (e) {
    console.warn("[gaeste] guests.json unlesbar:", e instanceof Error ? e.message : e);
    return cache?.list ?? DEFAULT_GUESTS;
  }
}

