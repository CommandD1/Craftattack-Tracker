"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import "./asTable.css";

export type TableRow = { key: string; cells: ReactNode[]; href?: string };

/**
 * „Als Tabelle“ unter einem Diagramm: dieselben Werte und Ziele ohne Maus (Tastatur, Screenreader, Handy). Die Zeilen
 * entstehen erst beim Aufklappen, sonst stünden sie bei jedem Besuch hundertfach im HTML. Die erste Spalte trägt den Link,
 * Zahlenspalten stehen in `nums`.
 */
export function AsTable({ label, head, rows, nums = [] }: { label: string; head: string[]; rows: () => TableRow[]; nums?: number[] }) {
  const [open, setOpen] = useState(false);
  const cls = (i: number) => (nums.includes(i) ? "as-table__num num" : undefined);
  return (
    <details className="as-table" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Als Tabelle</summary>
      {open && (
        <div className="as-table__box" tabIndex={0} role="region" aria-label={label}>
          <table>
            <thead>
              <tr>
                {head.map((h, i) => (
                  <th key={h} scope="col" className={cls(i)}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows().map((r) => (
                <tr key={r.key}>
                  {r.cells.map((c, i) => (
                    <td key={i} className={cls(i)}>
                      {i === 0 && r.href ? (
                        <Link href={r.href} prefetch={false}>
                          {c}
                        </Link>
                      ) : (
                        c
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
