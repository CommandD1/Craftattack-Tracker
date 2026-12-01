"use client";

import { useMemo, useState } from "react";
import type { CaCandidate } from "@/lib/youtubeCaReview";

const FORMAT: Record<string, string> = { video: "Video", short: "Short", livestream: "Livestream" };
const dateFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
const url = (c: CaCandidate) => (c.format === "short" ? `https://www.youtube.com/shorts/${c.id}` : `https://www.youtube.com/watch?v=${c.id}`);

type View = "offen" | "ja" | "nein";

/** Liste der Kandidaten mit „CraftAttack“ / „Nicht“; speichert sofort, Fehler bleiben sichtbar */
export function CaReviewList({ items, endpoint }: { items: CaCandidate[]; endpoint: string }) {
  const [state, setState] = useState<Record<string, boolean | null>>(() => Object.fromEntries(items.map((c) => [c.id, c.review])));
  const [view, setView] = useState<View>("offen");
  const [player, setPlayer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const counts = useMemo(() => {
    const v = Object.values(state);
    return { offen: v.filter((x) => x === null).length, ja: v.filter((x) => x === true).length, nein: v.filter((x) => x === false).length };
  }, [state]);
  const players = useMemo(() => [...new Map(items.map((c) => [c.player, c.playerName])).entries()].sort((a, b) => a[1].localeCompare(b[1], "de")), [items]);
  const shown = items.filter((c) => (view === "offen" ? state[c.id] === null : state[c.id] === (view === "ja")) && (!player || c.player === player));

  async function decide(id: string, ca: boolean | null) {
    setBusy(id);
    setError(null);
    const before = state[id];
    setState((s) => ({ ...s, [id]: ca }));
    try {
      const r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, ca }) });
      if (!r.ok) throw new Error(`Fehler ${r.status}`);
    } catch (e) {
      setState((s) => ({ ...s, [id]: before }));
      setError(`Nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="cr">
      <div className="cr__bar">
        <ul className="filters" aria-label="Ansicht">
          {(["offen", "ja", "nein"] as View[]).map((v) => (
            <li key={v}>
              <button type="button" className="tag" data-tone={view === v ? undefined : "white"} aria-pressed={view === v} onClick={() => setView(v)}>
                {v === "offen" ? "Offen" : v === "ja" ? "CraftAttack" : "Nicht"} ({counts[v]})
              </button>
            </li>
          ))}
        </ul>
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
      </div>
      {error && (
        <p className="box" data-tone="gold" role="alert">
          {error}
        </p>
      )}
      {shown.length === 0 ? (
        <p className="muted">Nichts in dieser Ansicht.</p>
      ) : (
        <ol className="cr__list">
          {shown.map((c) => (
            <li key={c.id} className="box cr__item" data-tone="white">
              <a href={url(c)} target="_blank" rel="noopener noreferrer" className="cr__thumb" tabIndex={-1} aria-hidden="true">
                <img src={`/api/yt-thumb/${c.id}`} alt="" width={160} height={90} loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
              </a>
              <div className="cr__main">
                <a href={url(c)} target="_blank" rel="noopener noreferrer" className="cr__title">
                  {c.title}
                </a>
                <small className="muted">
                  {c.playerName} · {c.channel} · {FORMAT[c.format] ?? c.format} · {dateFmt.format(new Date(c.at))} · {c.views.toLocaleString("de-DE")} Aufrufe
                  {c.names.length > 0 && <> · nennt {c.names.map(([, n]) => n).join(", ")}</>}
                </small>
              </div>
              <div className="cr__act">
                {state[c.id] === null ? (
                  <>
                    <button type="button" className="btn btn--small" data-tone="grass" disabled={busy === c.id} onClick={() => decide(c.id, true)}>
                      CraftAttack
                    </button>
                    <button type="button" className="btn btn--small" data-tone="white" disabled={busy === c.id} onClick={() => decide(c.id, false)}>
                      Nicht
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn--small" data-tone="white" disabled={busy === c.id} onClick={() => decide(c.id, null)}>
                    Zurücknehmen
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
