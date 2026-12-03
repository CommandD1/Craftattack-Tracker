"use client";

import { useMemo, useRef, useState } from "react";
import { buildNameTable, cleanMc, countHits, matcherFrom, normName, type PlayerNameEntry, type PlayerNames } from "@/lib/playerNames";
import type { NamesPageData } from "@/lib/playerNamesPage";

const EMPTY: PlayerNameEntry = { nick: [], abbr: [], off: [], mc: [] };
const chUrl = (c: { id: string; handle: string | null }) => (c.handle ? `https://www.youtube.com/${c.handle}` : `https://www.youtube.com/channel/${c.id}`);
type Filter = "alle" | "konflikt" | "ohne";

/** Tabelle aller Teilnehmer mit Namen; jede Änderung speichert sofort und wirkt sofort auf Treffer, Konflikte und Testfeld */
export function NamesTable({ data, endpoint }: { data: NamesPageData; endpoint: string }) {
  const [names, setNames] = useState<PlayerNames>(data.names);
  const [input, setInput] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("alle");
  const [test, setTest] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editMc, setEditMc] = useState<string | null>(null);
  const cancelMc = useRef(false);

  const people = useMemo(() => data.people.map((p): [string, string, string | null, string | null] => [p.id, p.name, p.login, p.mc]), [data.people]);
  const nameOf = useMemo(() => new Map(data.people.map((p) => [p.id, p.name])), [data.people]);
  const table = useMemo(() => buildNameTable(people, names), [people, names]);
  const hits = useMemo(() => countHits(table, data.titles), [table, data.titles]);
  const testHits = useMemo(() => (test.trim() ? matcherFrom(table.words)(test, "") : []), [table, test]);

  async function save(id: string, next: PlayerNameEntry) {
    const before = names[id];
    setBusy(id);
    setError(null);
    setNames((s) => ({ ...s, [id]: next }));
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, ...next }),
      });
      const j = (await r.json().catch(() => ({}))) as {
        error?: string;
        entry?: PlayerNameEntry;
      };
      if (!r.ok || !j.entry) throw new Error(j.error ?? `Fehler ${r.status}`);
      setNames((s) => ({ ...s, [id]: j.entry! }));
    } catch (e) {
      setNames((s) => {
        const c = { ...s };
        if (before) c[id] = before;
        else delete c[id];
        return c;
      });
      setError(`Nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }
  /** Eingabe übernehmen (Enter, „Fertig“ auf dem Handy oder Feld verlassen); leeres Feld beim Verlassen = nichts tun */
  function addWords(id: string, kind: "nick" | "abbr", leaving = false) {
    const k = `${id}:${kind}`;
    if (leaving && !(input[k] ?? "").trim()) return;
    const words = (input[k] ?? "")
      .split(",")
      .map(normName)
      .filter((w): w is string => !!w);
    if (!words.length) {
      setError("Wörter brauchen mindestens 3 Zeichen; mehrere mit Komma trennen.");
      return;
    }
    const e = names[id] ?? EMPTY;
    setInput((x) => ({ ...x, [k]: "" }));
    save(id, { ...e, [kind]: [...new Set([...e[kind], ...words])] });
  }

  function saveMc(id: string, raw: string | null) {
    const e = names[id] ?? EMPTY;
    if (raw === null) {
      setEditMc(null);
      save(id, { ...e, mc: [] });
      return;
    }
    const parts = raw.split(/[\s,]+/).filter(Boolean);
    if (parts.join(",") === mcOf({ id, mc: data.people.find((p) => p.id === id)?.mc ?? null }).join(",")) {
      setEditMc(null); // unverändert
      return;
    }
    const list = parts.map(cleanMc).filter((x): x is string => !!x);
    if (!list.length || list.length !== parts.length) {
      setError("Ingame-Namen: 3–16 Zeichen, nur Buchstaben, Ziffern und _; mehrere mit Komma trennen.");
      return;
    }
    setEditMc(null);
    save(id, { ...e, mc: list });
  }
  const mcOf = (p: { id: string; mc: string | null }) => (names[p.id]?.mc?.length ? names[p.id].mc! : p.mc ? [p.mc] : []);

  const ql = q.trim().toLowerCase();
  const shown = data.people.filter((p) => {
    const forms = table.forms.get(p.id) ?? [];
    if (filter === "konflikt" && !forms.some((f) => f.clash.length)) return false;
    if (filter === "ohne" && (names[p.id]?.nick.length ?? 0) + (names[p.id]?.abbr.length ?? 0) > 0) return false;
    return (
      !ql ||
      forms.some((f) => f.form.includes(ql)) ||
      p.name.toLowerCase().includes(ql) ||
      mcOf(p).some((m) => m.toLowerCase().includes(ql)) ||
      p.channels.some((c) => c.title.toLowerCase().includes(ql))
    );
  });
  const nConflict = data.people.filter((p) => (table.forms.get(p.id) ?? []).some((f) => f.clash.length)).length;

  const chip = (id: string, form: string, kind: "nick" | "abbr" | "auto", active: boolean, clash: string[]) => {
    const e = names[id] ?? EMPTY;
    const n = hits.byWord.get(form) ?? 0;
    const title = clash.length
      ? `Passt auch auf ${clash.map((c) => nameOf.get(c) ?? c).join(", ")}: zählt für keinen`
      : kind === "auto"
        ? active
          ? "Automatische Kurzform: klicken zum Abschalten"
          : "Abgeschaltet: klicken zum Einschalten"
        : "Entfernen";
    const onClick = () =>
      kind === "auto"
        ? save(id, {
            ...e,
            off: e.off.includes(form) ? e.off.filter((x) => x !== form) : [...e.off, form],
          })
        : save(id, { ...e, [kind]: e[kind].filter((x) => x !== form) });
    return (
      <button
        key={`${kind}:${form}`}
        type="button"
        className="nm-chip"
        data-kind={kind}
        data-off={!active || undefined}
        data-clash={clash.length > 0 || undefined}
        title={title}
        disabled={busy === id}
        onClick={onClick}
      >
        {form}
        {n > 0 && <small>{n}</small>}
        {kind !== "auto" && <span aria-hidden="true">×</span>}
      </button>
    );
  };

  return (
    <div className="nm">
      <div className="box nm-test" data-tone="white">
        <label>
          <b>Testfeld:</b> Titel einfügen, erkannte Spieler erscheinen sofort
          <input type="text" value={test} onChange={(e) => setTest(e.target.value)} placeholder="z. B. Exsl fährt die Förma an die Wand #exsl #rohat" />
        </label>
        {test.trim() && <p>{testHits.length ? testHits.map((id) => nameOf.get(id) ?? id).join(", ") : <span className="muted">kein Spieler erkannt</span>}</p>}
      </div>

      {table.conflicts.length > 0 && (
        <details className="box" data-tone="gold">
          <summary>
            <b>{table.conflicts.length} Wörter passen auf mehrere Spieler</b> und zählen deshalb für keinen (außer einem festen Namen)
          </summary>
          <ul className="nm-conf">
            {table.conflicts.map((c) => (
              <li key={c.form}>
                <code>{c.form}</code>: {c.players.map((p) => nameOf.get(p) ?? p).join(", ")}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="cr__bar nm-bar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Spieler oder Name suchen" aria-label="Suchen" />
        <ul className="filters" aria-label="Filter">
          {(
            [
              ["alle", `Alle (${data.people.length})`],
              ["konflikt", `Mit Konflikt (${nConflict})`],
              ["ohne", "Ohne Spitznamen"],
            ] as [Filter, string][]
          ).map(([f, label]) => (
            <li key={f}>
              <button type="button" className="tag" data-tone={filter === f ? undefined : "white"} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {label}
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
      <p className="muted nm-legend">
        Farben:{" "}
        <span className="nm-chip nm-key" data-kind="auto">
          ohne Farbe
        </span>{" "}
        automatisch aus den Namen abgeleitete Kurzform (Tippen schaltet sie ab, dann durchgestrichen),{" "}
        <span className="nm-chip nm-key" data-kind="nick">
          violett
        </span>{" "}
        Spitzname,{" "}
        <span className="nm-chip nm-key" data-kind="abbr">
          türkis
        </span>{" "}
        Abkürzung; rot gestrichelt = passt auf mehrere Spieler. Ingame-Name grau = wie der Profilname, fett = abweichend. Die Zahl am Wort = Fan-Titel mit diesem Wort (
        {data.titles.length.toLocaleString("de-DE")} gespeichert). Eingaben werden mit Enter bzw. „Fertig“ oder beim Verlassen des Felds gespeichert.
      </p>

      <div className="tbl-wrap">
        <table className="tbl nm-tbl">
          <thead>
            <tr>
              <th>Spieler</th>
              <th>Ingame-Name</th>
              <th>Twitch</th>
              <th>YouTube-Kanäle</th>
              <th>Spitznamen</th>
              <th>Abkürzungen / Kurzformen</th>
              <th className="num">Fan-Titel</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const forms = table.forms.get(p.id) ?? [];
              const fixed = forms.filter((f) => f.kind === "fest");
              return (
                <tr key={p.id}>
                  <td data-label="Spieler">
                    <a href={`/spieler/${p.id}`} target="_blank" rel="noopener noreferrer">
                      <b>{p.name}</b>
                    </a>
                    {p.id !== p.name.toLowerCase() && <small className="muted"> · ID {p.id}</small>}
                    {fixed.some((f) => f.clash.length) && <small className="nm-warn"> Name doppelt</small>}
                  </td>
                  <td data-label="Ingame-Name">
                    <div>
                      {editMc === p.id ? (
                        <div className="nm-cell">
                          <input
                            type="text"
                            autoFocus
                            defaultValue={mcOf(p).join(", ")}
                            aria-label={`Ingame-Name für ${p.name}`}
                            enterKeyHint="done"
                            onKeyDown={(e) => {
                              if (e.key === "Enter") e.currentTarget.blur();
                              if (e.key === "Escape") {
                                cancelMc.current = true;
                                setEditMc(null);
                              }
                            }}
                            onBlur={(e) => {
                              if (cancelMc.current) cancelMc.current = false;
                              else saveMc(p.id, e.currentTarget.value);
                            }}
                            placeholder="Ingame-Name(n), mit Komma"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="nm-mc"
                          title="Ingame-Namen bearbeiten (mehrere mit Komma)"
                          disabled={busy === p.id}
                          onClick={() => setEditMc(p.id)}
                        >
                          {mcOf(p).length ? (
                            mcOf(p).map((m) =>
                              m.toLowerCase() === p.name.toLowerCase() ? (
                                <span key={m} className="muted">
                                  {m}
                                </span>
                              ) : (
                                <b key={m}>{m}</b>
                              ),
                            )
                          ) : (
                            <span className="muted">unbekannt</span>
                          )}
                          <span aria-hidden="true" className="nm-pen">
                            ✎
                          </span>
                        </button>
                      )}
                      {names[p.id]?.mc?.length ? (
                        <small className="muted nm-feed">
                          von Hand · Feed: {p.mc ?? "–"}{" "}
                          <button type="button" className="nm-link" disabled={busy === p.id} onClick={() => saveMc(p.id, null)}>
                            zurücksetzen
                          </button>
                        </small>
                      ) : null}
                    </div>
                  </td>
                  <td data-label="Twitch">
                    {p.login ? (
                      <a href={`https://www.twitch.tv/${p.login}`} target="_blank" rel="noopener noreferrer">
                        {p.login}
                      </a>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                  <td data-label="YouTube">
                    <div className="nm-ch">
                      {p.channels.length ? (
                        p.channels.map((c) => (
                          <a key={c.id} href={chUrl(c)} target="_blank" rel="noopener noreferrer">
                            {c.title}
                          </a>
                        ))
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </div>
                  </td>
                  <td data-label="Spitznamen">
                    <div className="nm-cell">
                      {forms.filter((f) => f.kind === "spitzname").map((f) => chip(p.id, f.form, "nick", f.active, f.clash))}
                      <input
                        type="text"
                        value={input[`${p.id}:nick`] ?? ""}
                        placeholder="+ Spitzname"
                        aria-label={`Spitzname für ${p.name}`}
                        onChange={(e) =>
                          setInput((x) => ({
                            ...x,
                            [`${p.id}:nick`]: e.target.value,
                          }))
                        }
                        enterKeyHint="done"
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                        onBlur={() => addWords(p.id, "nick", true)}
                      />
                    </div>
                  </td>
                  <td data-label="Abkürzungen">
                    <div className="nm-cell">
                      {forms.filter((f) => f.kind === "auto").map((f) => chip(p.id, f.form, "auto", f.active, f.clash))}
                      {forms.filter((f) => f.kind === "abkürzung").map((f) => chip(p.id, f.form, "abbr", f.active, f.clash))}
                      <input
                        type="text"
                        value={input[`${p.id}:abbr`] ?? ""}
                        placeholder="+ Abkürzung"
                        aria-label={`Abkürzung für ${p.name}`}
                        onChange={(e) =>
                          setInput((x) => ({
                            ...x,
                            [`${p.id}:abbr`]: e.target.value,
                          }))
                        }
                        enterKeyHint="done"
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                        onBlur={() => addWords(p.id, "abbr", true)}
                      />
                    </div>
                  </td>
                  <td className="num" data-label="Fan-Titel">
                    {(hits.byPlayer.get(p.id) ?? 0).toLocaleString("de-DE")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
