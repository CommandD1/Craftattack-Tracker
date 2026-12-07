import { type CompareData } from "@/lib/players/playerCompare";

/** Gemeinsames der Vergleichs-Abschnitte */

export const dec = (v: number) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: v < 10 ? 1 : 0 }).format(v);
export const pctFine = (v: number) => `${new Intl.NumberFormat("de-DE", { maximumFractionDigits: v < 0.1 ? 1 : 0 }).format(v * 100)} %`;
export const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.round(Math.abs(v) * 100)} %`;
export const dayLabel = (d: string) => new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

/** Namen und Köpfe für alle Abschnitte */
export interface Names {
  nameOf: (id: string) => string;
  uuidOf: (id: string) => string | undefined;
  /** Vergleich zweier Spieler auf dieser Seite */
  pair: (a: string, b: string) => string;
}

/** Tabelle a | b mit Kopfzeile in den Spielerfarben */
export function SideTable({ d, rows, head }: { d: CompareData; rows: { label: React.ReactNode; a: React.ReactNode; b: React.ReactNode; hint?: string }[]; head?: [React.ReactNode, React.ReactNode] }) {
  return (
    <table className="cmp-table">
      <thead>
        <tr>
          <th />
          <th data-side="a">{head?.[0] ?? d.a.name}</th>
          <th data-side="b">{head?.[1] ?? d.b.name}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} title={r.hint}>
            <th scope="row">{r.label}</th>
            <td className="num">{r.a}</td>
            <td className="num">{r.b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
