"use client";

import Link from "next/link";
import { useState } from "react";
import { Head } from "@/components/Head";
import { playerHref } from "@/lib/ui/playerHref";
import { fuzzyFilter } from "@/lib/ui/fuzzy";

export type WallPlayer = { id: string; name: string; uuid?: string; online: boolean; alias?: string | null };

/** Alle Spieler als Köpfe, Suchfeld filtert; online zuerst */
export function HeadWall({ players }: { players: WallPlayer[] }) {
  const [q, setQ] = useState("");
  const list = q ? fuzzyFilter(players, q, (p) => [p.name, p.id, p.alias]) : players;
  return (
    <div className="st-wall">
      <input className="st-wall__q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Spieler suchen …" aria-label="Spieler suchen" />
      <ul className="st-wall__list">
        {list.map((p) => (
          <li key={p.id}>
            <Link href={playerHref(p.id)} className="st-wall__p" data-online={p.online || undefined} prefetch={false}>
              <Head id={p.id} uuid={p.uuid} name={p.name} size={40} />
              {q && <span>{p.name}</span>}
            </Link>
          </li>
        ))}
        {!list.length && <li className="muted">Keiner gefunden.</li>}
      </ul>
    </div>
  );
}
