"use client";

import { notSaved, postJson } from "@/lib/ui/postJson";
import { percent } from "@/lib/ui/format";
import { useMemo, useState, type ReactNode } from "react";
import type { ReadName } from "@/lib/preview/chatNames";

type Player = { id: string; name: string };
export type NameRow = { owner: string; n: ReadName };
const SUSPICIOUS = 0.6;

/** Gelesene Namen (eine Seite) mit Ähnlichkeit; Regel je gelesenem Namen setzen */
export function NameList({ rows, withOwner, players, endpoint, children }: { rows: NameRow[]; withOwner: boolean; players: Player[]; endpoint: string; children?: ReactNode }) {
  const [rules, setRules] = useState<Record<string, string | null>>(() => Object.fromEntries(rows.map(({ n }) => [n.nk, n.rule])));
  const [msg, setMsg] = useState<string | null>(null);
  // Auswahlfeld nur für die gerade bearbeitete Zeile (je Zeile ein Feld mit allen Spielern machte die Seite 7,5 MB groß)
  const [editing, setEditing] = useState<string | null>(null);
  const nameOf = useMemo(() => new Map(players.map((p) => [p.id, p.name])), [players]);
  const label = (id: string) => (id === "?" ? "fremd" : id === "x" ? "Unsinn" : (nameOf.get(id) ?? id));

  async function setRule(nk: string, choice: string | null) {
    const before = rules[nk];
    setRules((r) => ({ ...r, [nk]: choice }));
    setMsg(null);
    try {
      await postJson(endpoint, { nk, choice });
      setMsg("Gespeichert. Wirkt nach der nächsten Chat-Auswertung (chat-review.mjs --apply).");
    } catch (e) {
      setRules((r) => ({ ...r, [nk]: before }));
      setMsg(notSaved(e));
    }
  }

  const row = (owner: string, n: ReadName) => (
    <tr key={`${owner}|${n.nk}`} data-sus={n.sim < SUSPICIOUS ? "" : undefined}>
      {withOwner && <td>{label(owner)}</td>}
      <td>
        {n.raws.map(([r, c], i) => (
          <span key={r}>
            {i > 0 && <span className="muted">, </span>}
            <b>{r}</b>
            <small className="muted"> {c}×</small>
          </span>
        ))}
      </td>
      <td className="yt-num">{n.n}</td>
      <td className="yt-num" title="Ähnlichkeit zum Namen des Spielers">
        <span className="cn-sim" style={{ "--s": n.sim } as React.CSSProperties}>
          {percent(n.sim)}
        </span>
      </td>
      <td>
        <small>
          {Object.entries(n.status)
            .map(([s, c]) => `${s === "auto" ? "automatisch" : s === "rule" ? "Regel" : "von Hand"} ${c}`)
            .join(", ")}
        </small>
      </td>
      <td>
        <small>{n.also.length ? n.also.map(([p, c]) => `${label(p)} ${c}×`).join(", ") : <span className="muted">–</span>}</small>
      </td>
      <td>
        {editing === `${owner}|${n.nk}` ? (
          <select
            autoFocus
            aria-label={`Regel für ${n.raws[0]?.[0] ?? n.nk}`}
            value={rules[n.nk] ?? ""}
            onChange={(e) => {
              setEditing(null);
              void setRule(n.nk, e.target.value || null);
            }}
            onBlur={() => setEditing(null)}
          >
            <option value="">– automatisch –</option>
            <option value="?">fremder Spieler</option>
            <option value="x">Unsinn</option>
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          <button type="button" className="cn-rule" onClick={() => setEditing(`${owner}|${n.nk}`)} title="Regel ändern">
            {rules[n.nk] ? label(rules[n.nk]!) : <span className="muted">automatisch</span>} ✎
          </button>
        )}
      </td>
    </tr>
  );

  const head = (
    <thead>
      <tr>
        {withOwner && <th>Zugeordnet zu</th>}
        <th>Gelesen als</th>
        <th className="yt-num">Lesungen</th>
        <th className="yt-num">Ähnlich</th>
        <th>Wie</th>
        <th>Auch bei</th>
        <th>Regel</th>
      </tr>
    </thead>
  );

  return (
    <>
      {msg && (
        <p className="box" data-tone="gold" role="status">
          {msg}
        </p>
      )}
      {children}
      <div className="yt-scroll">
        <table className="yt-table cn-table">
          {head}
          <tbody>{rows.map(({ owner, n }) => row(owner, n))}</tbody>
        </table>
      </div>
    </>
  );
}
