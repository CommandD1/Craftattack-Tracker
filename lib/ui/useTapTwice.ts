import { useRef, type PointerEvent } from "react";

/**
 * Für Diagramme, in denen ein Klick weiterführt: Mit dem Finger zeigt das erste Antippen den Wert, erst das zweite
 * öffnet. Mit der Maus steht der Wert schon beim Überfahren da, dort öffnet der erste Klick.
 */
export function useTapTwice<K>(show: (k: K) => void, open: (k: K) => void) {
  const touch = useRef(false);
  const shown = useRef<K | null>(null);
  return {
    onPointerDown: (e: PointerEvent) => {
      touch.current = e.pointerType !== "mouse";
    },
    tap: (k: K) => {
      if (touch.current && shown.current !== k) {
        shown.current = k;
        show(k);
      } else open(k);
    },
  };
}
