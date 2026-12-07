import type { ReactNode } from "react";

/** Spalte: nur Text, oder mit Erklärung (`hint`) und rechtsbündig für Zahlen (`num`) */
type Column = ReactNode | { label?: ReactNode; num?: boolean; hint?: string };
const isPlain = (c: Column): c is ReactNode => typeof c !== "object" || c === null || "props" in c || Symbol.iterator in c || c instanceof Promise;

/** Tabelle mit Kopfzeile, seitlich scrollbar auf schmalen Bildschirmen; `false` lässt eine Spalte weg, "" bleibt leer */
export function DataTable({ head, children }: { head: Column[]; children: ReactNode }) {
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
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
