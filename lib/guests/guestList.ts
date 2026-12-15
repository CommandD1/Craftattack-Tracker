import { REVIEW_DIR } from "../core/reviewDir";
import "server-only";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { processShared } from "@/lib/core/processShared";

/**
 * Gästeliste (lib/guests/guests.ts) in FACE_REVIEW_DIR/guests.json, ohne Datei nur JJCrash:
 * `{"guests":[{"login","name","note","youtube"}], "dismissed":["login", …]}`. `dismissed` = Vorschläge der stündlichen Suche,
 * die keine Gäste sind (z. B. Nachahmer-Server); die Suche schlägt sie nicht wieder vor.
 */
const FILE = join(REVIEW_DIR, "guests.json");
const DEFAULT_GUESTS: Guest[] = [{ login: "jjcrash", name: "JJCrash", note: "Tötete am 22.10. mehrere Spieler, streamt „Craft Attack 14“" }];
const LOGIN = /^[a-z0-9_]{3,25}$/;

export interface Guest {
  login: string;
  /** Anzeigename (sonst der Login) */
  name?: string;
  note?: string;
  /** YouTube-Kanal-ID (UC…), falls der Gast auch dort hochlädt oder streamt */
  youtube?: string;
  /** Für den VOD-Scan (~/craftattack-stats/scripts/chat/guests.mjs), hier nur durchgereicht: Ingame-Name, Zeiten auf dem Server, weitere VOD-IDs */
  mc?: string;
  seen?: [string, string | null][];
  vods?: string[];
  /** Spieler-ID, sobald craftattack.one den Gast offiziell führt: dann erfasst ihn der normale Tracker */
  player?: string;
}

interface GuestFile {
  guests: Guest[];
  dismissed: string[];
}

const M = processShared("guests/guestList", () => ({
  cache: null as { mtime: number; data: GuestFile } | null,
}));

/** Ganze Datei (bei jedem Aufruf nur ein stat, gelesen nur nach Änderung) */
export async function loadGuestFile(): Promise<GuestFile> {
  const m = await stat(FILE).catch(() => null);
  if (!m) return { guests: DEFAULT_GUESTS, dismissed: [] };
  if (M.cache?.mtime === m.mtimeMs) return M.cache.data;
  try {
    const j = JSON.parse(await readFile(FILE, "utf8")) as Partial<GuestFile>;
    const guests = (j.guests ?? [])
      .map((g) => ({ login: String(g.login ?? "").toLowerCase().trim(), name: g.name, note: g.note, youtube: typeof g.youtube === "string" && /^UC[\w-]{22}$/.test(g.youtube) ? g.youtube : undefined, mc: g.mc, seen: g.seen, vods: g.vods, player: g.player }))
      .filter((g) => LOGIN.test(g.login))
      .slice(0, 50);
    const dismissed = (j.dismissed ?? []).map((l) => String(l).toLowerCase()).filter((l) => LOGIN.test(l)).slice(0, 2000);
    M.cache = { mtime: m.mtimeMs, data: { guests, dismissed } };
    return M.cache.data;
  } catch (e) {
    console.warn("[gaeste] guests.json unlesbar:", e instanceof Error ? e.message : e);
    return M.cache?.data ?? { guests: DEFAULT_GUESTS, dismissed: [] };
  }
}

export async function loadGuests(): Promise<Guest[]> {
  return (await loadGuestFile()).guests;
}

let chain: Promise<unknown> = Promise.resolve();
/** Vorschlag übernehmen („gast“, mit Anzeigename und Notiz) oder verwerfen („nein“); null = Entscheidung zurücknehmen */
export function saveGuestDecision(login: string, action: "gast" | "nein" | null, info?: { name?: string; note?: string }): Promise<void> {
  const run = chain.then(async () => {
    if (!LOGIN.test(login)) throw new Error("Ungültiger Login");
    const cur = await loadGuestFile();
    const data: GuestFile = { guests: cur.guests.filter((g) => g.login !== login), dismissed: cur.dismissed.filter((l) => l !== login) };
    if (action === "gast") data.guests.push({ ...cur.guests.find((g) => g.login === login), login, name: info?.name || login, note: info?.note });
    if (action === "nein") data.dismissed.push(login);
    const tmp = `${FILE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2));
    await rename(tmp, FILE);
  });
  chain = run.catch(() => {});
  return run;
}
