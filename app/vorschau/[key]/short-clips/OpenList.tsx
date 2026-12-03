"use client";

import { useMemo, useState } from "react";
import type { ShortClipOpen } from "@/lib/shortClips";
import type { ShortReview, ShortReviewStatus } from "@/lib/shortClipReview";

const dateFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const n = (v: number) => v.toLocaleString("de-DE");
const videoUrl = (id: string, format: string) => (format === "short" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`);
const dur = (s: number | null) => (s == null ? "" : s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min`);

type Saved = { status: ShortReviewStatus; clips: string[] } | null;
type View = "offen" | ShortReviewStatus;
const VIEW_LABEL: Record<View, string> = { offen: "Offen", clip: "Clip eingetragen", mehrere: "Mehrere Clips", keiner: "Nicht zuordenbar" };

/** Uploads ohne sicheres Paar, meistgesehene zuerst; Entscheidungen speichern sofort */
export function OpenList({ items, review, names, endpoint }: { items: ShortClipOpen[]; review: Record<string, ShortReview>; names: Record<string, string>; endpoint: string }) {
  const [state, setState] = useState<Record<string, Saved>>(() =>
    Object.fromEntries(items.map((o) => [o.s.id, review[o.s.id] ? { status: review[o.s.id].status, clips: review[o.s.id].clips } : null])),
  );
  const [input, setInput] = useState<Record<string, string>>({});
  const [view, setView] = useState<View>("offen");
  const [limit, setLimit] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<View, number> = { offen: 0, clip: 0, mehrere: 0, keiner: 0 };
    for (const v of Object.values(state)) c[v?.status ?? "offen"]++;
    return c;
  }, [state]);
  const shown = items.filter((o) => (state[o.s.id]?.status ?? "offen") === view);

  async function save(id: string, value: Saved) {
    setBusy(id);
    setError(null);
    const before = state[id];
    setState((s) => ({ ...s, [id]: value }));
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, status: value?.status ?? null, clips: value?.clips ?? [] }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; clips?: string[] };
      if (!r.ok) throw new Error(j.error ?? `Fehler ${r.status}`);
      if (value) setState((s) => ({ ...s, [id]: { ...value, clips: j.clips ?? value.clips } }));
      setInput((x) => ({ ...x, [id]: "" }));
    } catch (e) {
      setState((s) => ({ ...s, [id]: before }));
      setError(`Nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }
  const links = (id: string) => (input[id] ?? "").split(/[\s,]+/).filter(Boolean);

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
      </div>
      {error && (
        <p className="box" data-tone="gold" role="alert">
          {error}
        </p>
      )}
      {shown.length === 0 ? (
        <p className="muted">Nichts in dieser Ansicht.</p>
      ) : (
        <ol className="sc-list">
          {shown.slice(0, limit).map((o) => {
            const st = state[o.s.id];
            const multi = st?.status === "mehrere";
            return (
              <li key={o.s.id} className="box sc-open" data-tone="white">
                <a className="sc-frames" href={videoUrl(o.s.id, o.s.format)} target="_blank" rel="noopener noreferrer" title="Upload auf YouTube öffnen">
                  {[1, 2, 3].map((k) => (
                    <img key={k} src={`/api/yt-thumb/${o.s.id}?f=sd${k}`} alt="" width={90} height={160} loading="lazy" decoding="async" />
                  ))}
                </a>
                <div className="sc-text">
                  <p>
                    <a href={videoUrl(o.s.id, o.s.format)} target="_blank" rel="noopener noreferrer">
                      <b>{o.s.title}</b>
                    </a>
                  </p>
                  <small className="muted">
                    {o.s.ch} · {o.s.format === "short" ? "Short" : "Video"} {dur(o.s.dur)} · {dateFmt.format(new Date(o.s.at))} · {n(o.s.views)} Aufrufe
                    {o.s.players.length ? ` · nennt ${o.s.players.map((p) => names[p] ?? p).join(", ")}` : ""}
                  </small>
                  <small>
                    {o.why}
                    {o.tested ? ` · ${n(o.tested)} Clips geprüft` : ""}
                    {o.gone ? `, ${n(o.gone)} ohne VOD` : ""}
                  </small>
                  {o.sugg.length > 0 && !st && (
                    <ul className="sc-sugg">
                      {o.sugg.map((g) => (
                        <li key={g.clip}>
                          <a href={`https://clips.twitch.tv/${g.clip}`} target="_blank" rel="noopener noreferrer">
                            „{g.title}“
                          </a>{" "}
                          <small className="muted">
                            {names[g.player] ?? g.player} · {dateFmt.format(new Date(g.at))} · Ton {g.score} Punkte
                          </small>{" "}
                          <button type="button" className="btn btn--small" data-tone="white" disabled={busy === o.s.id} onClick={() => save(o.s.id, { status: "clip", clips: [g.clip] })}>
                            Passt
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {st?.clips.length ? (
                    <small>
                      Eingetragen:{" "}
                      {st.clips.map((c, i) => (
                        <span key={c}>
                          {i ? ", " : ""}
                          <a href={`https://clips.twitch.tv/${c}`} target="_blank" rel="noopener noreferrer">
                            {c.length > 32 ? `${c.slice(0, 32)}…` : c}
                          </a>
                        </span>
                      ))}
                    </small>
                  ) : null}
                  <div className="sc-act">
                    {(!st || multi) && (
                      <>
                        <input
                          type="text"
                          inputMode="url"
                          placeholder={multi ? "weitere Clip-Links (mehrere mit Leerzeichen)" : "Clip-Link einfügen (mehrere mit Leerzeichen)"}
                          value={input[o.s.id] ?? ""}
                          onChange={(e) => setInput((x) => ({ ...x, [o.s.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && links(o.s.id).length) save(o.s.id, { status: multi ? "mehrere" : "clip", clips: [...(st?.clips ?? []), ...links(o.s.id)] });
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn--small"
                          data-tone="grass"
                          disabled={busy === o.s.id || !links(o.s.id).length}
                          onClick={() => save(o.s.id, { status: multi ? "mehrere" : "clip", clips: [...(st?.clips ?? []), ...links(o.s.id)] })}
                        >
                          Speichern
                        </button>
                      </>
                    )}
                    {!st && (
                      <>
                        <button type="button" className="btn btn--small" data-tone="white" disabled={busy === o.s.id} onClick={() => save(o.s.id, { status: "mehrere", clips: links(o.s.id) })}>
                          Mehrere Clips
                        </button>
                        <button type="button" className="btn btn--small" data-tone="white" disabled={busy === o.s.id} onClick={() => save(o.s.id, { status: "keiner", clips: [] })}>
                          Nicht zuordenbar
                        </button>
                      </>
                    )}
                    {st && (
                      <button type="button" className="btn btn--small" data-tone="white" disabled={busy === o.s.id} onClick={() => save(o.s.id, null)}>
                        Zurücknehmen
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {shown.length > limit && (
        <button type="button" className="btn btn--small" data-tone="white" style={{ marginTop: 12 }} onClick={() => setLimit((l) => l + 30)}>
          30 weitere ({n(shown.length - limit)} übrig)
        </button>
      )}
    </div>
  );
}
