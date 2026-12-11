"use client";

import { useState, type ReactNode } from "react";
import { num } from "@/lib/ui/format";
import { notSaved, postJson } from "@/lib/ui/postJson";

/**
 * Entscheidungen einer Prüfseite: sofort anzeigen, speichern, bei Fehler zurücknehmen. `body` baut die Anfrage,
 * `after` übernimmt, was der Server daraus gemacht hat.
 */
export function useDecisions<T, R = unknown>(endpoint: string, start: () => Record<string, T>, body: (id: string, value: T) => unknown, after?: (value: T, reply: R) => T) {
  const [state, setState] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** true = gespeichert */
  async function decide(id: string, value: T) {
    setBusy(id);
    setError(null);
    const before = state[id];
    setState((s) => ({ ...s, [id]: value }));
    try {
      const reply = await postJson<R>(endpoint, body(id, value));
      if (after) setState((s) => ({ ...s, [id]: after(value, reply) }));
      return true;
    } catch (e) {
      setState((s) => ({ ...s, [id]: before }));
      setError(notSaved(e));
      return false;
    } finally {
      setBusy(null);
    }
  }
  return { state, error, busy, decide };
}

/** Prüfliste: Ansichten mit Anzahl, weitere Filter, Fehler, Einträge und „weitere“ (je `step`) */
export function ReviewList<V extends string, I>({ views, viewOf, items, keep, error, filter, className = "cr__list", step, tabs, children }: {
  /** Ansicht → Beschriftung, erste zuerst offen */
  views: Record<V, string>;
  viewOf: (item: I) => V;
  items: I[];
  keep?: (item: I) => boolean;
  error: string | null;
  filter?: ReactNode;
  className?: string;
  step?: number;
  /** Ansichten als Links: der Server hat schon gefiltert, `items` wird ganz gezeigt */
  tabs?: ReactNode;
  children: (item: I) => ReactNode;
}) {
  const keys = Object.keys(views) as V[];
  const [view, setView] = useState<V>(keys[0]);
  const [limit, setLimit] = useState(step ?? Infinity);
  const shown = items.filter((i) => (tabs || viewOf(i) === view) && (!keep || keep(i)));
  return (
    <div className="cr">
      <div className="cr__bar">
        {tabs ?? <ul className="filters" aria-label="Ansicht">
          {keys.map((v) => (
            <li key={v}>
              <button type="button" className="tag" data-tone={view === v ? undefined : "white"} aria-pressed={view === v} onClick={() => setView(v)}>
                {views[v]} ({items.filter((i) => viewOf(i) === v).length})
              </button>
            </li>
          ))}
        </ul>}
        {filter}
      </div>
      {error && (
        <p className="box" data-tone="gold" role="alert">
          {error}
        </p>
      )}
      {shown.length === 0 ? <p className="muted">Nichts in dieser Ansicht.</p> : <ol className={className}>{shown.slice(0, limit).map(children)}</ol>}
      {step && shown.length > limit && (
        <button type="button" className="btn btn--small" data-tone="white" style={{ marginTop: 12 }} onClick={() => setLimit((l) => l + step)}>
          {step} weitere ({num(shown.length - limit)} übrig)
        </button>
      )}
    </div>
  );
}

/** Knopf einer Entscheidung */
export function Decide({ tone = "white", disabled, onClick, children }: { tone?: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="btn btn--small" data-tone={tone} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}
