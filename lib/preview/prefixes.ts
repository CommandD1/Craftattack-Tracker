import "server-only";
/**
 * Daten der versteckten Seite /vorschau/<key>/praefixe:
 *  - FACE_REVIEW_DIR/chat-prefixes.json   gelesene Tags je Spieler und Tag (~/craftattack-stats/scripts/chat/export-chat-prefixes.mjs)
 *  - FACE_REVIEW_DIR/chat-prefix-labels.json   Standards, Zuordnungen und Zeiträume von Hand (schreibt nur diese Seite)
 * Logik und Typen: lib/preview/prefixModel.ts.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { asRecord, jsonStore, StoreError } from "../core/jsonStore";
import { REVIEW_DIR } from "../core/reviewDir";
import { EMPTY_LABELS, isColor, type PrefixData, type PrefixDef, type PrefixLabels, type PrefixSpan } from "./prefixModel";

const DATA = join(REVIEW_DIR, "chat-prefixes.json");
const LABELS = join(REVIEW_DIR, "chat-prefix-labels.json");

export async function loadPrefixData(): Promise<PrefixData | null> {
  try {
    return JSON.parse(await readFile(DATA, "utf8")) as PrefixData;
  } catch {
    return null;
  }
}

const labelStore = jsonStore<PrefixLabels>(
  LABELS,
  (raw) => {
    const l = asRecord(raw) as Partial<PrefixLabels>;
    return { at: l.at ?? null, prefixes: l.prefixes ?? [], ignore: l.ignore ?? [], players: l.players ?? {} };
  },
  () => ({ ...EMPTY_LABELS }),
);
export const loadPrefixLabels = labelStore.read;

const TAG_RE = /^[A-Za-z0-9+\-~]{1,16}$/;
const TEXT_RE = /^[A-Za-z0-9+\-!?&ÄÖÜäöü ]{1,16}$/;
const ID_RE = /^[a-z0-9]{1,24}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const strList = (v: unknown, max: number, re: RegExp) =>
  Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && re.test(x)) ? [...new Set(v as string[])] : null;

/** Eingabe der Seite prüfen; liefert den bereinigten Stand oder eine Fehlermeldung */
export function checkLabels(body: unknown, players: Set<string>): PrefixLabels | string {
  if (!body || typeof body !== "object") return "Ungültige Daten";
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.prefixes) || b.prefixes.length > 120) return "Präfix-Liste ungültig";
  const prefixes: PrefixDef[] = [];
  const ids = new Set<string>();
  const owner = new Map<string, string>();
  for (const raw of b.prefixes as unknown[]) {
    const p = raw as Record<string, unknown>;
    if (!p || typeof p !== "object") return "Präfix ungültig";
    const text = typeof p.text === "string" ? p.text.trim() : "";
    if (typeof p.id !== "string" || !ID_RE.test(p.id) || ids.has(p.id)) return "Präfix-ID ungültig";
    if (!TEXT_RE.test(text)) return `Präfix-Text „${text}“ ungültig (1–16 Buchstaben/Ziffern)`;
    if (!isColor(p.color) || (p.bracket !== undefined && !isColor(p.bracket))) return `Farbe von ${text} ungültig`;
    const aliases = strList(p.aliases ?? [], 600, TAG_RE);
    if (!aliases) return `Schreibweisen von ${text} ungültig`;
    for (const a of aliases) {
      if (owner.has(a)) return `„${a}“ gehört schon zu ${owner.get(a)}`;
      owner.set(a, text);
    }
    ids.add(p.id);
    prefixes.push({ id: p.id, text, color: p.color, ...(p.bracket ? { bracket: p.bracket as string } : {}), ...(p.bold ? { bold: true } : {}), aliases });
  }
  const ignore = strList(b.ignore ?? [], 4000, TAG_RE);
  if (!ignore) return "Rauschen-Liste ungültig";
  if (!b.players || typeof b.players !== "object") return "Zeiträume ungültig";
  const out: Record<string, PrefixSpan[]> = {};
  for (const [id, list] of Object.entries(b.players as Record<string, unknown>)) {
    if (!players.has(id)) return `Unbekannter Spieler ${id}`;
    if (!Array.isArray(list) || list.length > 60) return `Zeiträume von ${id} ungültig`;
    const spans: PrefixSpan[] = [];
    for (const s of list as Record<string, unknown>[]) {
      if (!s || typeof s.from !== "string" || !DAY_RE.test(s.from)) return `Datum bei ${id} ungültig`;
      if (s.prefix !== null && (typeof s.prefix !== "string" || !ids.has(s.prefix))) return `Präfix bei ${id} unbekannt`;
      spans.push({ from: s.from, prefix: s.prefix as string | null });
    }
    if (spans.length) out[id] = spans.sort((x, y) => x.from.localeCompare(y.from));
  }
  return { at: new Date().toISOString(), prefixes, ignore: ignore.filter((t) => !owner.has(t)), players: out };
}

/** Ganzen Stand ersetzen. `basedOn` = `at` des Stands, den die Seite bearbeitet hat: Ein zweiter Tab überschreibt so nichts */
export const savePrefixLabels = (labels: PrefixLabels, basedOn: string | null) =>
  labelStore.update((current) => {
    if (current.at !== basedOn) throw new StoreError("Der Stand wurde inzwischen woanders geändert, bitte die Seite neu laden");
    return labels;
  });
