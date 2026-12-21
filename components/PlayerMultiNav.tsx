"use client";

import { useRouter } from "next/navigation";
import { PlayerMulti, type PickPlayer } from "./PlayerSearch";
import { writeSelectedPlayer } from "@/lib/ui/selectedPlayer";

/**
 * Mehrere Spieler, Auswahl als `spieler=a,b` in der Adresse (Gegenstück zu PlayerPickNav für einen). `query` = übrige
 * Parameter der Seite. Der zuerst gewählte wird seitenübergreifend gemerkt (PlayerMemory), keiner → vergessen.
 */
export function PlayerMultiNav({ players, selected, path, query = {} }: { players: PickPlayer[]; selected: string[]; path: string; query?: Record<string, string | undefined> }) {
  const router = useRouter();
  const href = (ids: string[]) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v) p.set(k, v);
    // leer statt weglassen, damit PlayerMemory den gemerkten Spieler nicht wieder einsetzt
    p.set("spieler", ids.join(","));
    return `${path}?${p.toString()}`;
  };
  return (
    <PlayerMulti
      players={players}
      selected={selected}
      allLabel="Alle Spieler"
      onAdd={(id) => {
        writeSelectedPlayer(selected[0] ?? id);
        router.push(href([...selected, id]), { scroll: false });
      }}
      hrefRemove={(id) => href(selected.filter((x) => x !== id))}
      hrefClear={href([])}
    />
  );
}
