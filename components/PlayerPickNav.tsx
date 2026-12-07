"use client";

import { useRouter } from "next/navigation";
import { PlayerSearch, type PickPlayer } from "./PlayerSearch";
import { writeSelectedPlayer } from "@/lib/ui/selectedPlayer";

/**
 * Spielerauswahl, die die Adresse ändert: Auswahl → `?spieler=<id>`, „Alle Spieler“ → `?spieler=` (leer, damit
 * PlayerMemory den zuletzt gewählten nicht wieder einsetzt). `base` = Adresse ohne `spieler`.
 */
export function PlayerPickNav({ players, value, base, label = "Spieler" }: { players: PickPlayer[]; value: string | null; base: string; label?: string }) {
  const router = useRouter();
  return (
    <PlayerSearch
      players={players}
      value={value ?? ""}
      label={label}
      placeholder="Spieler suchen …"
      empty={{ label: "Alle Spieler" }}
      onChange={(id) => {
        writeSelectedPlayer(id || null);
        router.push(`${base}${base.includes("?") ? "&" : "?"}spieler=${encodeURIComponent(id)}`, { scroll: false });
      }}
    />
  );
}
