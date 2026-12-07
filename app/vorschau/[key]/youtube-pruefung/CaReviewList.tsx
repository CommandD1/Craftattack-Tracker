"use client";

import { dmFmt } from "@/lib/ui/dateFormats";
import { youtubeUrl } from "@/lib/ui/format";
import { Decide, ReviewList, useDecisions } from "../ReviewList";
import { useMemo, useState } from "react";
import type { CaCandidate } from "@/lib/youtube/youtubeCaReview";

const FORMAT: Record<string, string> = { video: "Video", short: "Short", livestream: "Livestream" };
const url = (c: CaCandidate) => youtubeUrl(c.id, c.format);

/** Liste der Kandidaten mit „CraftAttack“ / „Nicht“; speichert sofort, Fehler bleiben sichtbar */
export function CaReviewList({ items, endpoint }: { items: CaCandidate[]; endpoint: string }) {
  const { state, error, busy, decide } = useDecisions<boolean | null>(endpoint, () => Object.fromEntries(items.map((c) => [c.id, c.review])), (id, ca) => ({ id, ca }));
  const [player, setPlayer] = useState("");
  const players = useMemo(() => [...new Map(items.map((c) => [c.player, c.playerName])).entries()].sort((a, b) => a[1].localeCompare(b[1], "de")), [items]);
  const filter = (
    <label className="cr__pick">
      Kanal von{" "}
      <select value={player} onChange={(e) => setPlayer(e.target.value)}>
        <option value="">allen</option>
        {players.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <ReviewList
      views={{ offen: "Offen", ja: "CraftAttack", nein: "Nicht" }}
      viewOf={(c) => (state[c.id] === null ? "offen" : state[c.id] ? "ja" : "nein")}
      items={items}
      keep={(c) => !player || c.player === player}
      error={error}
      filter={filter}
    >
      {(c) => (
        <li key={c.id} className="box cr__item" data-tone="white">
          <a href={url(c)} target="_blank" rel="noopener noreferrer" className="cr__thumb" tabIndex={-1} aria-hidden="true">
            <img src={`/api/yt-thumb/${c.id}`} alt="" width={160} height={90} loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
          </a>
          <div className="cr__main">
            <a href={url(c)} target="_blank" rel="noopener noreferrer" className="cr__title">
              {c.title}
            </a>
            <small className="muted">
              {c.playerName} · {c.channel} · {FORMAT[c.format] ?? c.format} · {dmFmt.format(new Date(c.at))} · {c.views.toLocaleString("de-DE")} Aufrufe
              {c.names.length > 0 && <> · nennt {c.names.map(([, n]) => n).join(", ")}</>}
            </small>
          </div>
          <div className="cr__act">
            {state[c.id] === null ? (
              <>
                <Decide tone="grass" disabled={busy === c.id} onClick={() => decide(c.id, true)}>CraftAttack</Decide>
                <Decide disabled={busy === c.id} onClick={() => decide(c.id, false)}>Nicht</Decide>
              </>
            ) : (
              <Decide disabled={busy === c.id} onClick={() => decide(c.id, null)}>Zurücknehmen</Decide>
            )}
          </div>
        </li>
      )}
    </ReviewList>
  );
}
