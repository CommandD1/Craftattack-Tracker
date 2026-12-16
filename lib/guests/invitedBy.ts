import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { REVIEW_DIR } from "../core/reviewDir";
import { processShared } from "../core/processShared";

/**
 * Wer welchen Gast (später dazugekommene Spieler) vorgeschlagen hat: Spieler-ID des Gastes → Spieler-ID(s) der
 * Vorschlagenden. Von Hand gepflegt (Angaben des Seitenbetreibers) in FACE_REVIEW_DIR/invited-by.json, damit neue
 * Einträge ohne Build live sind: `{"valle": "bastighg", "cezzy": ["rumathra", "trymacs"], …}`. Schlüssel mit „_“
 * am Anfang sind Kommentare. Fehlende Einträge sind unbekannt.
 */
export type InvitedBy = Record<string, string[]>;

const FILE = join(REVIEW_DIR, "invited-by.json");
const ID = /^[a-z0-9_-]{1,40}$/;
const M = processShared("guests/invitedBy", () => ({ cache: null as { mtime: number; data: InvitedBy } | null }));

/** Ganze Zuordnung (je Aufruf ein stat, gelesen nur nach Änderung) */
export async function loadInvitedBy(): Promise<InvitedBy> {
  const m = await stat(FILE).catch(() => null);
  if (!m) return {};
  if (M.cache?.mtime === m.mtimeMs) return M.cache.data;
  try {
    const j = JSON.parse(await readFile(FILE, "utf8")) as Record<string, unknown>;
    const data: InvitedBy = {};
    for (const [guest, v] of Object.entries(j)) {
      if (guest.startsWith("_") || !ID.test(guest)) continue;
      const hosts = [v].flat().map((x) => String(x).toLowerCase().trim()).filter((x) => ID.test(x));
      if (hosts.length) data[guest] = hosts;
    }
    M.cache = { mtime: m.mtimeMs, data };
    return data;
  } catch (e) {
    console.warn("[gaeste] invited-by.json unlesbar:", e instanceof Error ? e.message : e);
    return M.cache?.data ?? {};
  }
}

/** Vorschlagende eines Gastes (leer = unbekannt) */
export const hostsOf = (map: InvitedBy, id: string): string[] => map[id] ?? [];

/** Gäste, die dieser Spieler vorgeschlagen hat */
export const guestsOf = (map: InvitedBy, id: string): string[] => Object.keys(map).filter((g) => map[g].includes(id));
