/**
 * Zuletzt gewählter Spieler, seitenübergreifend (Zeitstrahl, Verbindungen, Zuschauer → Streamer): localStorage
 * `ac.spieler` (cookie.md). Nur im Browser verwenden; ohne Speicher (privates Fenster, gesperrt) passiert nichts.
 * Regel für die Adresse: `?spieler=<id>` merkt ihn, `?spieler=` (leer) heißt bewusst „alle“ und vergisst ihn,
 * ohne `spieler` wird der gemerkte übernommen (components/PlayerMemory.tsx).
 */
const KEY = "ac.spieler";
const ID = /^[\w-]{1,64}$/;

export function readSelectedPlayer(): string | null {
  try {
    const v = localStorage.getItem(KEY);
    return v && ID.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function writeSelectedPlayer(id: string | null): void {
  try {
    if (id && ID.test(id)) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    /* kein Speicher – dann eben nicht merken */
  }
}
