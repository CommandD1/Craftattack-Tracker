"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { readSelectedPlayer, writeSelectedPlayer } from "@/lib/ui/selectedPlayer";

/**
 * Hält den gewählten Spieler seitenübergreifend (lib/ui/selectedPlayer.ts). Gehört auf Seiten, die einen Spieler über
 * `?spieler=` auswählen: gewählter (vom Server geprüfter) Spieler → merken; `?spieler=` leer → vergessen; Adresse ohne
 * `spieler` → den gemerkten übernehmen, wenn ihn diese Seite kennt (`known`). Rendert nichts.
 */
export function PlayerMemory({ value, known }: { value: string | null; known: string[] }) {
  const router = useRouter();
  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.has("spieler")) {
      writeSelectedPlayer(value);
      return;
    }
    const stored = readSelectedPlayer();
    if (!stored || !known.includes(stored)) return;
    u.searchParams.set("spieler", stored);
    router.replace(`${u.pathname}${u.search}${u.hash}`, { scroll: false });
    // nur beim Aufruf der Seite; known ist je Seite fest
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
