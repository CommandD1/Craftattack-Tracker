import Link from "next/link";
import type { ReactNode } from "react";
import { FigValue } from "./FigValue";

/** Kachel mit einer Kennzahl (in `<dl className="grid st-figs">`); mit `href` anklickbar; `note` = kleine Zusatzzeile */
export function Fig({ label, hint, tone, href, unit, note, noteHint, children }: { label: ReactNode; hint?: string; tone?: string; href?: string; unit?: string | null; note?: string; noteHint?: string; children: string }) {
  const body = (
    <>
      <dt title={hint}>{label}</dt>
      {/* Kachel stapelt umgekehrt (column-reverse): sichtbar Wert, Zusatzzeile, Beschriftung */}
      {note && (
        <span className="st-fig__note" title={noteHint}>
          {note}
        </span>
      )}
      <FigValue unit={unit}>{children}</FigValue>
    </>
  );
  return href ? (
    <Link href={href} className="box st-fig" data-tone={tone}>
      {body}
    </Link>
  ) : (
    <div className="box st-fig" data-tone={tone}>
      {body}
    </div>
  );
}
