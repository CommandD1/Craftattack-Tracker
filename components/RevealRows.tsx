"use client";

import { useState, type ReactNode } from "react";

/** Weitere Tabellenzeilen erst auf Klick aufbauen (lange Tabellen oben auf der Seite, z. B. Statistik „Tag für Tag“) */
export function RevealRows({ count, label, cols, children }: { count: number; label: string; cols: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (open) return <>{children}</>;
  return (
    <tr>
      <td colSpan={cols}>
        <button type="button" className="more__all" onClick={() => setOpen(true)}>
          {count} weitere {label} zeigen
        </button>
      </td>
    </tr>
  );
}
