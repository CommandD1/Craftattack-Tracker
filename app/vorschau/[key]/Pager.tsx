import Link from "next/link";

/** Seite aus der Adresse (ab 1), begrenzt auf die vorhandenen */
export function pageOf(raw: unknown, total: number, size: number) {
  const pages = Math.max(1, Math.ceil(total / size));
  const n = typeof raw === "string" ? Math.floor(Number(raw)) : 1;
  const page = Number.isFinite(n) ? Math.max(1, Math.min(pages, n)) : 1;
  return { page, pages, from: (page - 1) * size, to: page * size };
}

/** Adresse mit Suchparametern; leere fallen weg */
export function withQuery(base: string, query: Record<string, string | number | null | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== null && v !== undefined && v !== "") q.set(k, String(v));
  return q.size ? `${base}?${q}` : base;
}

/**
 * Blättern auf versteckten Seiten mit großen Datenmengen. Alles auf einmal zu rendern kostete so viel Speicher, dass
 * die ganze Website abstürzen konnte (11.12.2026). Ohne Vorausladen, sonst rendert jeder Link seine Seite mit.
 */
export function Pager({ page, pages, href, label }: { page: number; pages: number; href: (page: number) => string; label: string }) {
  if (pages < 2) return null;
  const link = (to: number, text: string) =>
    to >= 1 && to <= pages ? (
      <Link className="btn btn--small" data-tone="white" href={href(to)} prefetch={false}>
        {text}
      </Link>
    ) : null;
  return (
    <nav className="pager" aria-label={label}>
      {link(page - 1, "Zurück")}
      <span>
        Seite {page} von {pages}
      </span>
      {link(page + 1, "Weiter")}
      {page < pages - 1 && link(pages, "Letzte")}
    </nav>
  );
}

/** Ansichten als Links mit Anzahl */
export function ViewLinks<V extends string>({ views, counts, view, href }: { views: Record<V, string>; counts?: Record<V, number>; view: V; href: (v: V) => string }) {
  return (
    <ul className="filters" aria-label="Ansicht">
      {(Object.keys(views) as V[]).map((v) => (
        <li key={v}>
          <Link className="tag" data-tone={view === v ? undefined : "white"} aria-current={view === v ? "true" : undefined} href={href(v)} prefetch={false} scroll={false}>
            {views[v]}
            {counts ? ` (${counts[v].toLocaleString("de-DE")})` : ""}
          </Link>
        </li>
      ))}
    </ul>
  );
}
