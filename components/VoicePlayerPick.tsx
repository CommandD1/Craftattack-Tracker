"use client";

import { useRouter } from "next/navigation";
import { PlayerSearch, type PickPlayer } from "./PlayerSearch";

/** Spielerfilter des Voicechat-Zeitstrahls: Auswahl ändert die Adresse (?spieler=), leer = alle */
export function VoicePlayerPick({ players, value, base }: { players: PickPlayer[]; value: string | null; base: string }) {
  const router = useRouter();
  return (
    <PlayerSearch
      players={players}
      value={value ?? ""}
      label="Spieler"
      placeholder="Spieler suchen …"
      empty={{ label: "Alle Spieler" }}
      onChange={(id) => router.push(id ? `${base}${base.includes("?") ? "&" : "?"}spieler=${encodeURIComponent(id)}` : base)}
    />
  );
}
