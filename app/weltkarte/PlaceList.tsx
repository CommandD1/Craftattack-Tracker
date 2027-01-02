"use client";

import { useMemo, useState } from "react";
import { MapPin, Search } from "lucide-react";
import { num } from "@/lib/ui/format";

export type Place = { key: string; kind: string; name: string; x: number; z: number; go: () => void };

/** So viele Treffer stehen höchstens da, mit der Suche kommt man an den Rest */
const MAX = 200;

/**
 * Alle Orte der eingeschalteten Ebenen als Liste mit Suche: der Weg zu Bauwerken, Basen, Markern und Clips ohne Maus.
 * Die Zeilen entstehen erst beim Aufklappen.
 */
export function PlaceList({ places }: { places: Place[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? places.filter((p) => `${p.kind} ${p.name}`.toLowerCase().includes(t)) : places;
  }, [places, q]);
  if (!places.length) return null;
  return (
    <details className="wm-places" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        <MapPin size={15} aria-hidden /> Orte als Liste <span className="num">{num(places.length)}</span>
      </summary>
      {open && (
        <>
          <label className="wm-places__q">
            <Search size={15} aria-hidden />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ort suchen …" aria-label="Ort suchen" />
          </label>
          <p className="sr-only" role="status">{q ? `${num(hits.length)} Treffer` : ""}</p>
          <ul>
            {hits.slice(0, MAX).map((p) => (
              <li key={p.key}>
                <button type="button" onClick={p.go} title="Auf der Karte zeigen">
                  <span className="wm-places__kind">{p.kind}</span> <b>{p.name}</b> <span className="num">{p.x}, {p.z}</span>
                </button>
              </li>
            ))}
          </ul>
          {hits.length > MAX && <p className="muted">Noch {num(hits.length - MAX)} weitere, bitte suchen.</p>}
          {!hits.length && <p className="muted">Nichts gefunden.</p>}
        </>
      )}
    </details>
  );
}
