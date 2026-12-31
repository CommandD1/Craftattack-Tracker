"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Umschalter-Zustand in der Adresse (?key=wert), damit ein geteilter Link genau dieselbe Ansicht zeigt. Schreibt per
 * history.replaceState (kein Neuladen, kein Verlaufseintrag); der Standardwert steht nicht in der Adresse.
 * Unbekannte Werte aus der Adresse gelten als Standard.
 */
const EVT = "ac:urlstate";
const subscribe = (l: () => void) => {
  window.addEventListener(EVT, l);
  window.addEventListener("popstate", l);
  return () => {
    window.removeEventListener(EVT, l);
    window.removeEventListener("popstate", l);
  };
};

export function useUrlState<T extends string>(key: string, def: T, allowed: readonly T[]): [T, (v: T) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(location.search).get(key),
    () => null,
  );
  const value = raw !== null && (allowed as readonly string[]).includes(raw) ? (raw as T) : def;
  const set = useCallback(
    (v: T) => {
      const u = new URL(location.href);
      if (v === def) u.searchParams.delete(key);
      else u.searchParams.set(key, v);
      // Next.js-Zustand im History-Eintrag behalten
      history.replaceState(history.state, "", u.pathname + u.search + u.hash);
      window.dispatchEvent(new Event(EVT));
    },
    [key, def],
  );
  return [value, set];
}
