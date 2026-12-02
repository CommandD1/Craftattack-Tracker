"use client";

import { useMemo, useState } from "react";
import type { FanChannel, FanStatus } from "@/lib/youtubeFanReview";

const dateFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
const n = (v: number) => v.toLocaleString("de-DE");
const videoUrl = (id: string, format: string) => (format === "short" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`);
const channelUrl = (c: FanChannel) => (c.handle ? `https://www.youtube.com/${c.handle}` : `https://www.youtube.com/channel/${c.id}`);

type View = "offen" | FanStatus;
const VIEW_LABEL: Record<View, string> = { offen: "Offen", fan: "Fan", nein: "Kein Fan", spieler: "Teilnehmer" };

/** Kanäle mit Beispiel-Uploads; „Fan“ / „Kein Fan“ / „Teilnehmer“ speichert sofort */
export function FanReviewList({ items, endpoint }: { items: FanChannel[]; endpoint: string }) {
  const [state, setState] = useState<Record<string, FanStatus | null>>(() => Object.fromEntries(items.map((c) => [c.id, c.review])));
  const [view, setView] = useState<View>("offen");
  const [min, setMin] = useState(1);
  const [limit, setLimit] = useState(60);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<View, number> = { offen: 0, fan: 0, nein: 0, spieler: 0 };
    for (const v of Object.values(state)) c[v ?? "offen"]++;
    return c;
  }, [state]);
  const shown = items.filter((c) => (state[c.id] ?? "offen") === view && c.count >= min);

  async function decide(id: string, status: FanStatus | null) {
    setBusy(id);
    setError(null);
    const before = state[id];
    setState((s) => ({ ...s, [id]: status }));
    try {
      const r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, status }) });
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
          {(Object.keys(VIEW_LABEL) as View[]).map((v) => (
            <li key={v}>
              <button type="button" className="tag" data-tone={view === v ? undefined : "white"} aria-pressed={view === v} onClick={() => setView(v)}>
                {VIEW_LABEL[v]} ({counts[v]})
              </button>
            </li>
          ))}
        </ul>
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
          {shown.slice(0, limit).map((c) => (
            <li key={c.id} className="box fr__item" data-tone="white">
              <div className="fr__head">
                <div>
                  <a href={channelUrl(c)} target="_blank" rel="noopener noreferrer" className="cr__title">
                    {c.title}
                  </a>
                  <small className="muted">
                    {" "}
                    {c.subs !== null ? `${n(c.subs)} Abos · ` : ""}
                    {n(c.count)} CraftAttack-Uploads{c.shorts ? ` (${n(c.shorts)} Shorts)` : ""}, {c.inTitle === c.count ? "alle" : n(c.inTitle)} mit CraftAttack im Titel · {n(c.views)} Aufrufe · zuletzt {dateFmt.format(new Date(c.last))}
                  </small>
                  {c.inTitle === 0 && <small className="fr__players">CraftAttack nur in der Beschreibung – oft eine Hashtag-Vorlage, Titel prüfen</small>}
                  {c.players.length > 0 && <small className="fr__players">Titel nennen {c.players.map(([, name, k]) => `${name} ${k}×`).join(", ")}</small>}
                </div>
                <div className="cr__act">
                  {state[c.id] === null ? (
                    <>
                      <button type="button" className="btn btn--small" data-tone="grass" disabled={busy === c.id} onClick={() => decide(c.id, "fan")}>
                        Fan
                      </button>
                      <button type="button" className="btn btn--small" data-tone="white" disabled={busy === c.id} onClick={() => decide(c.id, "nein")}>
                        Kein Fan
                      </button>
                      <button type="button" className="btn btn--small" data-tone="white" disabled={busy === c.id} onClick={() => decide(c.id, "spieler")}>
                        Teilnehmer
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn--small" data-tone="white" disabled={busy === c.id} onClick={() => decide(c.id, null)}>
                      Zurücknehmen
                    </button>
                  )}
                </div>
              </div>
              <ul className="fr__videos">
                {c.top.map((v) => (
                  <li key={v.id}>
                    <a href={videoUrl(v.id, v.format)} target="_blank" rel="noopener noreferrer">
                      <img src={`/api/yt-thumb/${v.id}`} alt="" width={160} height={90} loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
                      <span>{v.title}</span>
                    </a>
                    <small className="muted">
                      {v.format === "short" ? "Short · " : ""}
                      {dateFmt.format(new Date(v.at))} · {n(v.views)} Aufrufe
                    </small>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {shown.length > limit && (
        <button type="button" className="btn btn--small" data-tone="white" style={{ marginTop: 12 }} onClick={() => setLimit((l) => l + 60)}>
          60 weitere ({n(shown.length - limit)} übrig)
        </button>
      )}
    </div>
  );
}
