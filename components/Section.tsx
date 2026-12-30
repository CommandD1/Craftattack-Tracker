import type { CSSProperties, ReactNode } from "react";
import { Fold } from "./Fold";

/**
 * Abschnitt einer Seite in voller Breite. `title` setzt die Überschrift; mit `id` ist sie Sprungziel und benennt den
 * Abschnitt. Ohne `title` benennt `labelledBy` ein eigenes Element im Inhalt (z. B. bei `Fold`).
 */
export function Section({
  title,
  id,
  labelledBy = id,
  anchor,
  tone,
  tight,
  className,
  wrap,
  style,
  fold,
  children,
}: {
  title?: ReactNode;
  id?: string;
  labelledBy?: string;
  /** id des Abschnitts selbst */
  anchor?: string;
  tone?: string;
  /** Weniger Abstand oben und unten */
  tight?: boolean;
  className?: string;
  /** Zusatzklasse des inneren Rahmens, z. B. „stack“ */
  wrap?: string;
  style?: CSSProperties;
  /** Überschrift einklappbar (mit `title`); `closed`: anfangs zu */
  fold?: { id: string; closed?: boolean };
  children?: ReactNode;
}) {
  return (
    <section className={["block", tight && "block--tight", className].filter(Boolean).join(" ")} data-tone={tone} aria-labelledby={labelledBy} id={anchor} style={style}>
      <div className={wrap ? `wrap ${wrap}` : "wrap"}>
        {title && fold ? (
          <Fold id={fold.id} title={title} titleId={id} startClosed={fold.closed}>
            {children}
          </Fold>
        ) : (
          <>
            {title && (
              <h2 className="t-2" id={id}>
                {title}
              </h2>
            )}
            {children}
          </>
        )}
      </div>
    </section>
  );
}
