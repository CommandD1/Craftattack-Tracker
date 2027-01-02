import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Versteckte Vorschau-Seiten (/vorschau/<Schlüssel>/…) zum Ausprobieren neuer Funktionen, bevor sie öffentlich
 * werden. Schlüssel aus VORSCHAU_KEY oder ~/.config/actracker/vorschau.key (einmal pro Minute gelesen, kein
 * Dienst-Neustart nötig). Nie im Repo. Wechseln ohne tote Links: neuer Schlüssel in Zeile 1, darunter „<alter> <JJJJ-MM-TT>“;
 * der alte gilt bis einschließlich dieses Tages (UTC). Kürzer als 16 Zeichen oder nicht vorhanden → die Seiten gibt es nicht.
 */
let cached: { text: string; at: number } | null = null;

/** Gültige Schlüssel aus dem Inhalt der Datei */
export function validKeys(text: string, now: number): string[] {
  const [first = "", ...old] = text.split("\n").map((l) => l.trim());
  const today = new Date(now).toISOString().slice(0, 10);
  const still = old.flatMap((l) => {
    const [key, until] = l.split(/\s+/);
    return /^\d{4}-\d{2}-\d{2}$/.test(until ?? "") && until >= today ? [key] : [];
  });
  return [first, ...still].filter((k) => k.length >= 16);
}

function keyText(): string {
  const env = process.env.VORSCHAU_KEY ?? "";
  if (env) return env;
  const now = Date.now();
  if (cached && now - cached.at < 60_000) return cached.text;
  let text = "";
  try {
    text = readFileSync(join(homedir(), ".config/actracker/vorschau.key"), "utf8").trim();
  } catch {
    text = "";
  }
  cached = { text, at: now };
  return text;
}

/** Vergleich ohne frühen Abbruch */
function same(key: string, given: string): boolean {
  if (given.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

/** Schlüssel so, wie er in der Adresse steht */
export function previewParamOk(raw: string): boolean {
  try {
    const given = decodeURIComponent(raw);
    return validKeys(keyText(), Date.now()).some((k) => same(k, given));
  } catch {
    return false;
  }
}

/** true = Pfad gehört zur Vorschau, aber der Schlüssel fehlt oder passt nicht */
export function previewDenied(path: string): boolean {
  if (path !== "/vorschau" && !path.startsWith("/vorschau/")) return false;
  return !previewParamOk(path.split("/")[2] ?? "");
}
