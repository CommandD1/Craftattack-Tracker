"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BASE_PATH } from "@/lib/core/estimateMode";

const SCROLL_KEY = "ac.scroll.v1";
const VERSION = process.env.NEXT_PUBLIC_DEPLOY_ID ?? "";
/** So lange ohne Eingabe gilt die Seite als unbenutzt und darf von selbst neu laden */
const IDLE_MS = 5 * 60_000;

function reloadKeepingScroll() {
  try {
    sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ path: location.pathname + location.search, y: scrollY }));
  } catch {}
  location.reload();
}

/**
 * Lädt die Server-Daten einmal pro Minute neu, solange der Tab sichtbar ist.
 *
 * Läuft inzwischen eine neue Version der Website, passen die neuen Daten nicht zum Code im Browser; Next.js lädt dann
 * hart neu, die Seite sprang nach oben und Abschnitte erschienen erst nach und nach wieder. Deshalb wird vorher die
 * Version verglichen: gleiche Version → sanft aktualisieren; neue Version → einmal neu laden und danach an dieselbe
 * Stelle zurückscrollen. Neu geladen wird aber nur, wenn seit IDLE_MS niemand mit der Seite gearbeitet hat; sonst gingen
 * Zoom, Abspielstelle, Hervorhebungen usw. verloren. Dann erscheint ein Hinweis mit „Neu laden“, und das Aktualisieren
 * pausiert (die neuen Daten passen nicht mehr zum Code im Browser).
 */
export function AutoRefresh({ intervalMs = 60_000 }: { intervalMs?: number }) {
  const router = useRouter();
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let lastInput = Date.now();
    const touched = () => {
      lastInput = Date.now();
    };
    const inputs = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const t of inputs) addEventListener(t, touched, { passive: true, capture: true });
    // Nach einem Neuladen wegen neuer Version: an die alte Stelle, sobald die Seite hoch genug ist
    let restore: ReturnType<typeof setInterval> | undefined;
    try {
      const saved = sessionStorage.getItem(SCROLL_KEY);
      if (saved) {
        sessionStorage.removeItem(SCROLL_KEY);
        const { path, y } = JSON.parse(saved) as { path: string; y: number };
        if (path === location.pathname + location.search) {
          const until = Date.now() + 15_000;
          restore = setInterval(() => {
            if (document.documentElement.scrollHeight >= y + innerHeight || Date.now() > until) {
              scrollTo({ top: y });
              clearInterval(restore);
            }
          }, 200);
        }
      }
    } catch {}

    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        const server = await fetch(`${BASE_PATH}/api/version`, { cache: "no-store" })
          .then((r) => (r.ok ? (r.json() as Promise<{ id: string }>) : null))
          .catch(() => null);
        if (server?.id && VERSION && server.id !== VERSION) {
          if (Date.now() - lastInput >= IDLE_MS) return reloadKeepingScroll();
          // in Benutzung: nicht stören, nur Bescheid geben; weiter prüfen, ob die Seite inzwischen ruht
          setStale(true);
          timer = setTimeout(tick, intervalMs);
          return;
        }
        router.refresh();
      }
      timer = setTimeout(tick, intervalMs);
    };
    timer = setTimeout(tick, intervalMs);
    return () => {
      clearTimeout(timer);
      clearInterval(restore);
      for (const t of inputs) removeEventListener(t, touched, { capture: true });
    };
  }, [router, intervalMs]);
  if (!stale) return null;
  return (
    <div className="newver" role="status">
      <span>Neue Version der Seite verfügbar. Die Zahlen hier werden bis zum Neuladen nicht mehr aktualisiert.</span>
      <button type="button" onClick={reloadKeepingScroll}>
        Neu laden
      </button>
      <button type="button" className="newver__x" aria-label="Hinweis schließen" onClick={() => setStale(false)}>
        ✕
      </button>
    </div>
  );
}
