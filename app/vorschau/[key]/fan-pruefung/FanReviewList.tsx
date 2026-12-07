"use client";

import { dmFmt } from "@/lib/ui/dateFormats";
import { youtubeUrl } from "@/lib/ui/format";
import { Decide, ReviewList, useDecisions } from "../ReviewList";
import { useState } from "react";
import type { FanChannel, FanStatus } from "@/lib/youtube/youtubeFanReview";

const n = (v: number) => v.toLocaleString("de-DE");
const channelUrl = (c: FanChannel) => (c.handle ? `https://www.youtube.com/${c.handle}` : `https://www.youtube.com/channel/${c.id}`);

type View = "offen" | FanStatus;
const VIEW_LABEL: Record<View, string> = { offen: "Offen", fan: "Fan", nein: "Kein Fan", spieler: "Teilnehmer" };

/** Kanäle mit Beispiel-Uploads; „Fan“ / „Kein Fan“ / „Teilnehmer“ speichert sofort */
export function FanReviewList({ items, endpoint }: { items: FanChannel[]; endpoint: string }) {
  const { state, error, busy, decide } = useDecisions<FanStatus | null>(endpoint, () => Object.fromEntries(items.map((c) => [c.id, c.review])), (id, status) => ({ id, status }));
  const [min, setMin] = useState(1);
  const filter = (
    <label className="cr__pick">
      mindestens{" "}
      <select value={min} onChange={(e) => setMin(Number(e.target.value))}>
        {[1, 2, 3, 5, 10].map((m) => (
          <option key={m} value={m}>
            {m} {m === 1 ? "Upload" : "Uploads"}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <ReviewList views={VIEW_LABEL} viewOf={(c) => state[c.id] ?? "offen"} items={items} keep={(c) => c.count >= min} error={error} filter={filter} step={60}>
      {(c) => (
        <li key={c.id} className="box fr__item" data-tone="white">
          <div className="fr__head">
            <div>
              <a href={channelUrl(c)} target="_blank" rel="noopener noreferrer" className="cr__title">
                {c.title}
              </a>
              <small className="muted">
                {" "}
                {c.subs !== null ? `${n(c.subs)} Abos · ` : ""}
                {n(c.count)} CraftAttack-Uploads{c.shorts ? ` (${n(c.shorts)} Shorts)` : ""}, {c.inTitle === c.count ? "alle" : n(c.inTitle)} mit CraftAttack im Titel · {n(c.views)} Aufrufe · zuletzt {dmFmt.format(new Date(c.last))}
              </small>
              {c.inTitle === 0 && <small className="fr__players">CraftAttack nur in der Beschreibung – oft eine Hashtag-Vorlage, Titel prüfen</small>}
              {c.players.length > 0 && <small className="fr__players">Titel nennen {c.players.map(([, name, k]) => `${name} ${k}×`).join(", ")}</small>}
            </div>
            <div className="cr__act">
              {state[c.id] === null ? (
                <>
                  <Decide tone="grass" disabled={busy === c.id} onClick={() => decide(c.id, "fan")}>Fan</Decide>
                  <Decide disabled={busy === c.id} onClick={() => decide(c.id, "nein")}>Kein Fan</Decide>
                  <Decide disabled={busy === c.id} onClick={() => decide(c.id, "spieler")}>Teilnehmer</Decide>
                </>
              ) : (
                <Decide disabled={busy === c.id} onClick={() => decide(c.id, null)}>Zurücknehmen</Decide>
              )}
            </div>
          </div>
          <ul className="fr__videos">
            {c.top.map((v) => (
              <li key={v.id}>
                <a href={youtubeUrl(v.id, v.format)} target="_blank" rel="noopener noreferrer">
                  <img src={`/api/yt-thumb/${v.id}`} alt="" width={160} height={90} loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
                  <span>{v.title}</span>
                </a>
                <small className="muted">
                  {v.format === "short" ? "Short · " : ""}
                  {dmFmt.format(new Date(v.at))} · {n(v.views)} Aufrufe
                </small>
              </li>
            ))}
          </ul>
        </li>
      )}
    </ReviewList>
  );
}
