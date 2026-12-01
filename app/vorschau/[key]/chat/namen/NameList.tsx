"use client";

import { useMemo, useState } from "react";
import type { ChatNames, ReadName } from "@/lib/chatNames";

type Player = { id: string; name: string };
type View = "auffaellig" | "alle";

const SUSPICIOUS = 0.6;
const pct = (v: number) => `${Math.round(v * 100)} %`;

/** Gelesene Namen je Spieler mit Ähnlichkeit; Regel je gelesenem Namen setzen */
export function NameList({ data, players, endpoint }: { data: ChatNames; players: Player[]; endpoint: string }) {
  const [view, setView] = useState<View>("auffaellig");
  const [q, setQ] = useState("");
  const [rules, setRules] = useState<Record<string, string | null>>(() => {
    const r: Record<string, string | null> = {};
    for (const p of data.players) for (const n of p.names) r[n.nk] = n.rule;
    return r;
  });
  const [msg, setMsg] = useState<string | null>(null);
  // Auswahlfeld nur für die gerade bearbeitete Zeile (je Zeile ein Feld mit allen Spielern machte die Seite 7,5 MB groß)
  const [editing, setEditing] = useState<string | null>(null);
  const [limit, setLimit] = useState(200);
  // Tabellen der Spieler erst beim Aufklappen rendern
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const nameOf = useMemo(() => new Map(players.map((p) => [p.id, p.name])), [players]);
  const label = (id: string) => (id === "?" ? "fremd" : id === "x" ? "Unsinn" : (nameOf.get(id) ?? id));

  const flat = useMemo(
    () =>
      data.players
        .flatMap((p) => p.names.map((n) => ({ p, n })))
        // von Hand bestätigt (Regel zeigt auf denselben Spieler) = nicht auffällig
        .filter(({ p, n }) => n.sim < SUSPICIOUS && n.rule !== p.id)
        .sort((a, b) => b.n.n - a.n.n),
    [data],
  );
  const match = (p: { id: string; name: string; mc: string | null }) => !q || `${p.id} ${p.name} ${p.mc ?? ""}`.toLowerCase().includes(q.toLowerCase());

  async function setRule(nk: string, choice: string | null) {
    const before = rules[nk];
    setRules((r) => ({ ...r, [nk]: choice }));
    setMsg(null);
    try {
      const r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nk, choice }) });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `Fehler ${r.status}`);
      setMsg("Gespeichert. Wirkt nach der nächsten Chat-Auswertung (chat-review.mjs --apply).");
    } catch (e) {
      setRules((r) => ({ ...r, [nk]: before }));
      setMsg(`Nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const row = (owner: string, n: ReadName) => (
    <tr key={`${owner}|${n.nk}`} data-sus={n.sim < SUSPICIOUS ? "" : undefined}>
      {view === "auffaellig" && <td>{label(owner)}</td>}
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
          {pct(n.sim)}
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

  const head = (withOwner: boolean) => (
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
    <div className="cn">
      <div className="cr__bar">
        <ul className="filters" aria-label="Ansicht">
          <li>
            <button type="button" className="tag" data-tone={view === "auffaellig" ? undefined : "white"} aria-pressed={view === "auffaellig"} onClick={() => setView("auffaellig")}>
              Auffällig ({flat.length})
            </button>
          </li>
          <li>
            <button type="button" className="tag" data-tone={view === "alle" ? undefined : "white"} aria-pressed={view === "alle"} onClick={() => setView("alle")}>
              Alle Spieler ({data.players.length})
            </button>
          </li>
        </ul>
        <label className="cr__pick">
          Spieler{" "}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name …" />
        </label>
      </div>
      {msg && (
        <p className="box" data-tone="gold" role="status">
          {msg}
        </p>
      )}
      {view === "auffaellig" ? (
        <>
          <p className="muted">Gelesene Namen, die dem zugeordneten Spieler wenig ähneln (unter {pct(SUSPICIOUS)}) und nicht schon per Regel bestätigt sind, häufigste zuerst.</p>
          <div className="yt-scroll">
            <table className="yt-table cn-table">
              {head(true)}
              <tbody>{flat.filter(({ p }) => match(p)).slice(0, limit).map(({ p, n }) => row(p.id, n))}</tbody>
            </table>
          </div>
          {flat.filter(({ p }) => match(p)).length > limit && (
            <button type="button" className="btn btn--small" data-tone="white" style={{ marginTop: 12 }} onClick={() => setLimit((l) => l + 200)}>
              200 weitere ({flat.filter(({ p }) => match(p)).length - limit} übrig)
            </button>
          )}
        </>
      ) : (
        data.players.filter(match).map((p) => (
          <details
            key={p.id}
            className="cn-player"
            onToggle={(e) => {
              const isOpen = (e.currentTarget as HTMLDetailsElement).open;
              setOpen((o) => {
                const next = new Set(o);
                if (isOpen) next.add(p.id);
                else next.delete(p.id);
                return next;
              });
            }}
          >
            <summary>
              <b>{p.name}</b> <span className="muted">Minecraft: {p.mc ?? "?"}</span> · {p.total} Lesungen, {p.names.length} Schreibweisen
              {p.names.some((n) => n.sim < SUSPICIOUS) && <span className="tag" data-tone="gold"> {p.names.filter((n) => n.sim < SUSPICIOUS).length} auffällig</span>}
            </summary>
            {open.has(p.id) && (
              <div className="yt-scroll">
                <table className="yt-table cn-table">
                  {head(false)}
                  <tbody>{p.names.map((n) => row(p.id, n))}</tbody>
                </table>
              </div>
            )}
          </details>
        ))
      )}
    </div>
  );
}
