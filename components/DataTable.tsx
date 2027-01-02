import { Children, type ReactNode } from "react";
import { RevealRows } from "@/components/RevealRows";

/** Spalte: nur Text, oder mit Erklärung (`hint`) und rechtsbündig für Zahlen (`num`) */
type Column = ReactNode | { label?: ReactNode; num?: boolean; hint?: string };
const isPlain = (c: Column): c is ReactNode => typeof c !== "object" || c === null || "props" in c || Symbol.iterator in c || c instanceof Promise;

/**
 * Tabelle mit Kopfzeile, seitlich scrollbar auf schmalen Bildschirmen; `false` lässt eine Spalte weg, "" bleibt leer.
 * `first`: nur so viele Zeilen gleich aufbauen, der Rest („12 weitere {label} zeigen“) kommt auf Klick.
 */
export function DataTable({ head, first, label = "Zeilen", children }: { head: Column[]; first?: number; label?: string; children: ReactNode }) {
  const rows = first ? Children.toArray(children) : [];
  // erst ab ein paar Zeilen mehr, sonst lohnt der Klick nicht
  const cut = first !== undefined && rows.length > first + 3;
  return (
    <div className="yt-scroll">
      <table className="yt-table">
        <thead>
          <tr>
            {head.map((c, i) => {
              if (c === false || c === null || c === undefined) return null;
              if (c === "") return <th key={i} aria-hidden="true" />;
              if (isPlain(c)) return <th key={i}>{c}</th>;
              return (
                <th key={i} className={c.num ? "yt-num" : undefined} title={c.hint}>
                  {c.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {cut ? rows.slice(0, first) : children}
          {cut && (
            <RevealRows count={rows.length - first} label={label} cols={head.filter((c) => c !== false && c !== null && c !== undefined).length}>
              {rows.slice(first)}
            </RevealRows>
          )}
        </tbody>
      </table>
    </div>
  );
}
