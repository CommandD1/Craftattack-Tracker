"use client";

import { useState, type ReactNode } from "react";

/**
 * Lange Listen kurz beginnen: erst `n` Einträge, darunter „Alle 23 zeigen“ und danach „Weniger zeigen“. `label` nennt
 * die Einträge („Alle 15 Gruppen zeigen“), `reset` klappt wieder zu (z. B. nach einem Filterwechsel). Für Tabellen
 * gibt es `first` an der DataTable, zum bloßen Kürzen nach Höhe ShowMore.
 */
export function useFirstN<T>(list: T[], n: number, label?: string): { shown: T[]; more: ReactNode; reset: () => void } {
  const [all, setAll] = useState(false);
  return {
    shown: all ? list : list.slice(0, n),
    more:
      list.length > n ? (
        <button type="button" className="linkbtn first-n" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Weniger zeigen" : `Alle ${list.length} ${label ? `${label} ` : ""}zeigen`}
        </button>
      ) : null,
    reset: () => setAll(false),
  };
}
