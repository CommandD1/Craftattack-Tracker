import type { ReactNode } from "react";
import { CurrentPageIcon } from "@/components/CurrentPageIcon";

/** Kopf jeder Seite: kleine Zeile, Titel und darunter Einleitung, Auswahl oder Filter */
export function PageHead({ eyebrow, title, tone = "ender", children }: { eyebrow?: ReactNode; title: ReactNode; tone?: string; children?: ReactNode }) {
  return (
    <section className="block page-head" data-tone={tone}>
      <div className="wrap">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="t-1">
          <CurrentPageIcon />
          {title}
        </h1>
        {children}
      </div>
    </section>
  );
}
