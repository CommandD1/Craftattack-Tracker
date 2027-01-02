/** Systemeinstellung „Bewegung reduzieren“ (nur im Browser, auf dem Server false) */
export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Für scrollTo/scrollIntoView: sanft, außer das System will weniger Bewegung */
export const smoothScroll = (): ScrollBehavior => (reducedMotion() ? "auto" : "smooth");

/** Meldet Änderungen der Einstellung (für useSyncExternalStore) */
export function onMotionChange(changed: () => void) {
  const m = window.matchMedia("(prefers-reduced-motion: reduce)");
  m.addEventListener("change", changed);
  return () => m.removeEventListener("change", changed);
}
