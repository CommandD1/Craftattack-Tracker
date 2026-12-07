import Link from "next/link";
import type { ReactNode } from "react";
import { FigValue } from "./FigValue";

/** Kachel mit einer Kennzahl (in `<dl className="grid st-figs">`); mit `href` anklickbar */
export function Fig({ label, hint, tone, href, unit, children }: { label: ReactNode; hint?: string; tone?: string; href?: string; unit?: string | null; children: string }) {
  const body = (
    <>
      <dt title={hint}>{label}</dt>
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
