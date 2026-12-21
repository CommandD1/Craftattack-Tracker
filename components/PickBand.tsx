import type { ReactNode } from "react";
import { Section } from "./Section";

/**
 * Spielerauswahl einer Seite: dunkler Streifen direkt unter dem Seitenkopf, überall an derselben Stelle. Folgt ein
 * dunkler Abschnitt (Kennzahlen), schließt er ohne Lücke an (app/styles/bausteine.css .pick-band).
 */
export function PickBand({ children }: { children: ReactNode }) {
  return (
    <Section tone="ink" tight className="pick-band">
      <div className="pick-row">{children}</div>
    </Section>
  );
}
