"use client";

import { dmTimeFmt } from "@/lib/ui/dateFormats";
import { youtubeUrl } from "@/lib/ui/format";
import { Decide, ReviewList, useDecisions } from "../ReviewList";
import { useState, type ReactNode } from "react";
import type { ShortClipOpen } from "@/lib/preview/shortClips";
import type { ShortReview, ShortReviewStatus } from "@/lib/preview/shortClipReview";

const n = (v: number) => v.toLocaleString("de-DE");
const dur = (s: number | null) => (s == null ? "" : s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min`);

type Saved = { status: ShortReviewStatus; clips: string[] } | null;
type View = "offen" | ShortReviewStatus;
const VIEW_LABEL: Record<View, string> = { offen: "Offen", clip: "Clip eingetragen", mehrere: "Mehrere Clips", keiner: "Nicht zuordenbar" };

/** Uploads ohne sicheres Paar (eine Seite, meistgesehene zuerst); Entscheidungen speichern sofort, der Eintrag bleibt bis zum Neuladen stehen */
export function OpenList({ items, review, names, endpoint, tabs }: { tabs: ReactNode; items: ShortClipOpen[]; review: Record<string, ShortReview>; names: Record<string, string>; endpoint: string }) {
  const { state, error, busy, decide } = useDecisions<Saved, { clips?: string[] }>(
    endpoint,
    () => Object.fromEntries(items.map((o) => [o.s.id, review[o.s.id] ? { status: review[o.s.id].status, clips: review[o.s.id].clips } : null])),
    (id, value) => ({ id, status: value?.status ?? null, clips: value?.clips ?? [] }),
    (value, reply) => value && { ...value, clips: reply.clips ?? value.clips },
  );
  const [input, setInput] = useState<Record<string, string>>({});
  const save = async (id: string, value: Saved) => {
    if (await decide(id, value)) setInput((x) => ({ ...x, [id]: "" }));
  };
  const links = (id: string) => (input[id] ?? "").split(/[\s,]+/).filter(Boolean);

  return (
    <ReviewList views={VIEW_LABEL} viewOf={(o) => state[o.s.id]?.status ?? "offen"} items={items} error={error} className="sc-list" tabs={tabs}>
      {(o) => {
        const st = state[o.s.id];
        const multi = st?.status === "mehrere";
        return (
          <li key={o.s.id} className="box sc-open" data-tone="white">
            <a className="sc-frames" href={youtubeUrl(o.s.id, o.s.format)} target="_blank" rel="noopener noreferrer" title="Upload auf YouTube öffnen">
              {[1, 2, 3].map((k) => (
                <img key={k} src={`/api/yt-thumb/${o.s.id}?f=sd${k}`} alt="" width={90} height={160} loading="lazy" decoding="async" />
              ))}
            </a>
            <div className="sc-text">
              <p>
                <a href={youtubeUrl(o.s.id, o.s.format)} target="_blank" rel="noopener noreferrer">
                  <b>{o.s.title}</b>
                </a>
              </p>
              <small className="muted">
                {o.s.ch} · {o.s.format === "short" ? "Short" : "Video"} {dur(o.s.dur)} · {dmTimeFmt.format(new Date(o.s.at))} · {n(o.s.views)} Aufrufe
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
                        {names[g.player] ?? g.player} · {dmTimeFmt.format(new Date(g.at))} · Ton {g.score} Punkte
                      </small>{" "}
                      <Decide disabled={busy === o.s.id} onClick={() => save(o.s.id, { status: "clip", clips: [g.clip] })}>Passt</Decide>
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
                    <Decide disabled={busy === o.s.id} onClick={() => save(o.s.id, { status: "mehrere", clips: links(o.s.id) })}>Mehrere Clips</Decide>
                    <Decide disabled={busy === o.s.id} onClick={() => save(o.s.id, { status: "keiner", clips: [] })}>Nicht zuordenbar</Decide>
                  </>
                )}
                {st && (
                  <Decide disabled={busy === o.s.id} onClick={() => save(o.s.id, null)}>Zurücknehmen</Decide>
                )}
              </div>
            </div>
          </li>
        );
      }}
    </ReviewList>
  );
}
