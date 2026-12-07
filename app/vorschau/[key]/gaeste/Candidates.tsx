"use client";

import { notSaved, postJson } from "@/lib/ui/postJson";
import { dmTimeFmt } from "@/lib/ui/dateFormats";
import { useState } from "react";
import type { GuestCandidate } from "@/lib/guests/guestsView";


/** Vorschläge der stündlichen Suche: „Gast“ übernimmt in guests.json, „Kein Gast“ blendet dauerhaft aus */
export function Candidates({ items, endpoint }: { items: GuestCandidate[]; endpoint: string }) {
  const [done, setDone] = useState<Record<string, "gast" | "nein">>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(c: GuestCandidate, action: "gast" | "nein" | null) {
    setBusy(c.login);
    setError(null);
    try {
      const note = action === "gast" ? `Über die Suche gefunden, zuerst ${dmTimeFmt.format(new Date(c.firstSeen))}: „${c.title}“` : undefined;
      await postJson(endpoint, { login: c.login, action, name: c.display, note });
      setDone((d) => {
        const n = { ...d };
        if (action) n[c.login] = action;
        else delete n[c.login];
        return n;
      });
    } catch (e) {
      setError(notSaved(e));
    } finally {
      setBusy(null);
    }
  }

  if (!items.length) return <p className="muted">Keine offenen Vorschläge.</p>;
  return (
    <>
      {error && <p className="adv-warn">{error}</p>}
      <div className="yt-scroll">
        <table className="yt-table">
          <thead>
            <tr>
              <th>Kanal</th>
              <th>Titel (zuletzt)</th>
              <th className="num">Zuschauer max.</th>
              <th className="num">gesehen</th>
              <th>zuerst / zuletzt</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.login}>
                <td>
                  <a href={`https://www.twitch.tv/${c.login}`} target="_blank" rel="noopener noreferrer">
                    {c.display}
                  </a>
                </td>
                <td>
                  {c.title}
                  {c.copycat && <small className="adv-warn"> · klingt nach anderem Server</small>}
                </td>
                <td className="num">{c.maxViewers.toLocaleString("de-DE")}</td>
                <td className="num">{c.seen}×</td>
                <td>
                  {dmTimeFmt.format(new Date(c.firstSeen))} / {dmTimeFmt.format(new Date(c.lastSeen))}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {done[c.login] ? (
                    <>
                      {done[c.login] === "gast" ? "als Gast übernommen " : "verworfen "}
                      <button type="button" className="btn btn--small" data-tone="white" disabled={busy === c.login} onClick={() => decide(c, null)}>
                        Zurück
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn btn--small" data-tone="grass" disabled={busy === c.login} onClick={() => decide(c, "gast")}>
                        Gast
                      </button>{" "}
                      <button type="button" className="btn btn--small" data-tone="white" disabled={busy === c.login} onClick={() => decide(c, "nein")}>
                        Kein Gast
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
