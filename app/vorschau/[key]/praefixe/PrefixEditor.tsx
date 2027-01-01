"use client";

import { notSaved, postJson } from "@/lib/ui/postJson";
import {
  cellValue,
  BRACKET_DEFAULT,
  colorHex,
  entryVod,
  makeResolver,
  MC_COLORS,
  newPrefixId,
  playerDays,
  shadowHex,
  spansFromAuto,
  suggestPrefixes,
  type DayCell,
  type DayEntry,
  type PrefixData,
  type PrefixDef,
  type PrefixLabels,
  type PrefixSpan,
  type TagResolution,
} from "@/lib/preview/prefixModel";
import { Fragment, useMemo, useRef, useState, type CSSProperties } from "react";

type Props = { data: PrefixData; initial: PrefixLabels; endpoint: string };
type Status = { kind: "ok" | "wait" | "err"; text: string };

const dayShort = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
const WEEKDAY = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const weekday = (d: string) => WEEKDAY[new Date(`${d}T12:00:00Z`).getUTCDay()];
const HOW: Record<TagResolution["how"], string> = { leer: "ohne", genau: "genau", hand: "von Hand", rauschen: "Rauschen", auto: "automatisch", offen: "offen" };

/** Präfix so, wie es im Minecraft-Chat aussieht */
function McPrefix({ p, name }: { p: Pick<PrefixDef, "text" | "color" | "bracket" | "bold">; name?: string }) {
  const c = (col: string): CSSProperties => ({ color: colorHex(col), textShadow: `0.12em 0.12em 0 ${shadowHex(col)}` });
  const b = p.bracket ?? BRACKET_DEFAULT;
  return (
    <span className="pf-mc">
      <span style={c(b)}>[</span>
      <span style={{ ...c(p.color), fontWeight: p.bold ? 700 : 400 }}>{p.text || "…"}</span>
      <span style={c(b)}>]</span>
      {name && <span style={c("white")}> &lt;{name}&gt;</span>}
    </span>
  );
}

/** Farbwahl: 16 Minecraft-Farben, dazu freie Hex-Farbe */
function ColorPick({ value, onChange, allowInherit }: { value: string | undefined; onChange: (c: string | undefined) => void; allowInherit?: boolean }) {
  const cur = MC_COLORS.find((m) => m.id === value);
  return (
    <details className="pf-pick">
      <summary>
        <span className="pf-swatch" style={{ background: colorHex(value ?? BRACKET_DEFAULT) }} />
        {value ? (cur ? `${cur.label} §${cur.code}` : value) : "Standard (Grau)"}
      </summary>
      <div className="pf-pick__pop">
        <div className="pf-pick__grid">
          {MC_COLORS.map((m) => (
            <button
              key={m.id}
              type="button"
              className="pf-swatch pf-swatch--btn"
              style={{ background: m.hex }}
              aria-pressed={value === m.id}
              title={`${m.label} (§${m.code}, ${m.id})`}
              onClick={(e) => {
                onChange(m.id);
                (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
              }}
            />
          ))}
        </div>
        <label className="pf-small">
          Eigene Farbe{" "}
          <input type="color" value={value ? colorHex(value).toLowerCase() : "#ffffff"} onChange={(e) => onChange(e.target.value.toUpperCase())} />
        </label>
        {allowInherit && (
          <button type="button" className="pf-btn pf-btn--mini" onClick={() => onChange(undefined)}>
            Standard (Grau)
          </button>
        )}
      </div>
    </details>
  );
}

function seedLabels(data: PrefixData, base: PrefixLabels): PrefixLabels {
  const prefixes: PrefixDef[] = [];
  for (const s of suggestPrefixes(data, base)) prefixes.push({ id: newPrefixId(s.text, prefixes.map((p) => p.id)), text: s.text, color: "white", aliases: [] });
  return { ...base, prefixes };
}

export function PrefixEditor({ data, initial, endpoint }: Props) {
  // Noch nie gespeichert: mit den Vorschlägen beginnen (weiß), gespeichert wird erst bei der ersten Änderung
  const [labels, setLabels] = useState<PrefixLabels>(() => (initial.at || initial.prefixes.length ? initial : seedLabels(data, initial)));
  const [status, setStatus] = useState<Status | null>(
    initial.at ? { kind: "ok", text: "Gespeicherter Stand geladen" } : { kind: "wait", text: "Vorschlag aus den Lesungen – wird bei der ersten Änderung gespeichert" },
  );
  const latest = useRef(labels);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // `at` des Stands auf dem Server; nacheinander speichern, sonst überholt eine Änderung die Antwort auf die vorige
  const savedAt = useRef(initial.at);
  const saving = useRef<Promise<void>>(Promise.resolve());

  function save() {
    setStatus({ kind: "wait", text: "Speichert …" });
    saving.current = saving.current
      .then(() => postJson<{ at: string }>(endpoint, { labels: { ...latest.current, at: savedAt.current } }))
      .then((r) => {
        savedAt.current = r.at;
        setStatus({ kind: "ok", text: "Gespeichert" });
      })
      .catch((e) => setStatus({ kind: "err", text: notSaved(e) }));
  }
  function update(fn: (l: PrefixLabels) => PrefixLabels) {
    const next = fn(latest.current);
    latest.current = next;
    setLabels(next);
    setStatus({ kind: "wait", text: "Ungespeichert …" });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 700);
  }

  const resolve = useMemo(() => makeResolver(labels), [labels]);
  const byId = useMemo(() => new Map(labels.prefixes.map((p) => [p.id, p])), [labels.prefixes]);
  const nameOf = useMemo(() => new Map(data.players.map((p) => [p.id, p.name])), [data.players]);

  // Verlauf aller Spieler
  const rows = useMemo(
    () =>
      data.players.map((p) => {
        const cells = playerDays(p, data, resolve, labels.players[p.id]);
        const counts = new Map<string, number>();
        let last: string | null = null;
        cells.forEach((c) => {
          const v = cellValue(c);
          if (v === null) return;
          counts.set(v, (counts.get(v) ?? 0) + 1);
          last = v;
        });
        const main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
        return { p, cells, counts, main, last: last as string | null };
      }),
    [data, resolve, labels.players],
  );

  // je Schreibweise: Spieler mit den meisten Lesungen
  const tagPlayers = useMemo(() => {
    const m = new Map<number, Map<string, number>>();
    for (const p of data.players)
      for (const list of Object.values(p.d))
        for (const [ti, n] of list) {
          const x = m.get(ti) ?? m.set(ti, new Map()).get(ti)!;
          x.set(p.id, (x.get(p.id) ?? 0) + n);
        }
    return m;
  }, [data.players]);

  const prefixStats = useMemo(() => {
    const s = new Map<string, { exact: number; other: number; tags: { t: string; n: number; how: TagResolution["how"] }[] }>();
    for (const p of labels.prefixes) s.set(p.id, { exact: 0, other: 0, tags: [] });
    data.tags.forEach((t, i) => {
      const r = resolve(t);
      const x = r.target ? s.get(r.target) : undefined;
      if (!x) return;
      const n = data.tagTotals[i] ?? 0;
      if (r.how === "genau") x.exact += n;
      else x.other += n;
      x.tags.push({ t, n, how: r.how });
    });
    return s;
  }, [data, labels.prefixes, resolve]);

  const suggestions = useMemo(() => suggestPrefixes(data, labels), [data, labels]);

  // Beispielstellen im VOD je Präfix: genau so gelesene zuerst, je Spieler eine, höchstens 6
  const examples = useMemo(() => {
    const all = new Map<string, { href: string; who: string; day: string; exact: boolean; n: number }[]>();
    for (const p of data.players)
      for (const [k, list] of Object.entries(p.d))
        for (const e of list) {
          const href = entryVod(data, e);
          if (!href) continue;
          const r = resolve(data.tags[e[0]] ?? "");
          if (!r.target || r.target === "~") continue;
          const arr = all.get(r.target) ?? all.set(r.target, []).get(r.target)!;
          arr.push({ href, who: p.name, day: data.days[Number(k)], exact: r.how === "genau" || r.how === "hand", n: e[1] });
        }
    const out = new Map<string, { href: string; who: string; day: string }[]>();
    for (const [id, arr] of all) {
      arr.sort((a, b) => Number(b.exact) - Number(a.exact) || b.n - a.n);
      const seen = new Set<string>();
      out.set(id, arr.filter((x) => !seen.has(x.who) && seen.add(x.who)).slice(0, 6));
    }
    return out;
  }, [data, resolve]);

  // --- Änderungen ---
  const setPrefix = (id: string, patch: Partial<PrefixDef>) =>
    update((l) => ({ ...l, prefixes: l.prefixes.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const addPrefix = (text: string) => {
    const t = text.trim().toUpperCase();
    if (!t || labels.prefixes.some((p) => p.text.toUpperCase() === t)) return;
    update((l) => ({
      ...l,
      prefixes: [...l.prefixes, { id: newPrefixId(t, l.prefixes.map((p) => p.id)), text: t, color: "white", aliases: [] }],
      ignore: l.ignore.filter((x) => x !== t),
    }));
  };
  const removePrefix = (id: string) => {
    const used = Object.values(labels.players).some((s) => s.some((x) => x.prefix === id));
    const p = byId.get(id);
    if (!p || !window.confirm(`Präfix [${p.text}] löschen?${used ? " Zeiträume mit diesem Präfix werden zu „kein Präfix“." : ""}`)) return;
    update((l) => ({
      ...l,
      prefixes: l.prefixes.filter((x) => x.id !== id),
      players: Object.fromEntries(Object.entries(l.players).map(([k, s]) => [k, s.map((x) => (x.prefix === id ? { ...x, prefix: null } : x))])),
    }));
  };
  /** Schreibweise zuordnen: Präfix-ID, "~" = Rauschen, null = automatisch */
  const assignTag = (raw: string, target: string | null) =>
    update((l) => ({
      ...l,
      prefixes: l.prefixes.map((p) => {
        const aliases = p.aliases.filter((a) => a !== raw);
        return { ...p, aliases: target === p.id ? [...aliases, raw] : aliases };
      }),
      ignore: target === "~" ? [...l.ignore.filter((x) => x !== raw), raw] : l.ignore.filter((x) => x !== raw),
    }));
  const setSpans = (player: string, spans: PrefixSpan[]) =>
    update((l) => {
      const players = { ...l.players };
      if (spans.length) players[player] = [...spans].sort((a, b) => a.from.localeCompare(b.from));
      else delete players[player];
      return { ...l, players };
    });

  const [newText, setNewText] = useState("");
  const firstCarrier = (id: string) => rows.find((r) => r.last === id)?.p.name ?? rows.find((r) => r.main === id)?.p.name ?? "Spieler";

  return (
    <div className="pf-wrap">
      <p className={`pf-status pf-status--${status?.kind ?? "ok"}`} role="status">
        {status?.text}
      </p>

      {/* 1. Standards */}
      <h2 className="pf-h">Präfixe</h2>
      <div className="pf-defs">
        {labels.prefixes.map((p) => {
          const st = prefixStats.get(p.id);
          const carriers = rows.filter((r) => r.last === p.id).map((r) => r.p.name);
          const total = (st?.exact ?? 0) + (st?.other ?? 0);
          return (
            <div key={p.id} className="pf-def">
              <div className="pf-chat">
                <McPrefix p={p} name={firstCarrier(p.id)} />
                <span className="pf-mc" style={{ color: "#fff" }}>
                  {" "}
                  hallo
                </span>
              </div>
              <div className="pf-def__row">
                <label className="pf-field">
                  Text
                  <input
                    type="text"
                    value={p.text}
                    maxLength={16}
                    onChange={(e) => setPrefix(p.id, { text: e.target.value.toUpperCase().replace(/[^A-Z0-9+\-!?&ÄÖÜ ]/g, "") })}
                  />
                </label>
                <span className="pf-field">
                  Farbe
                  <ColorPick value={p.color} onChange={(c) => setPrefix(p.id, { color: c ?? "white" })} />
                </span>
                <span className="pf-field">
                  Klammern
                  <ColorPick value={p.bracket} allowInherit onChange={(c) => setPrefix(p.id, { bracket: c })} />
                </span>
                <label className="pf-check">
                  <input type="checkbox" checked={!!p.bold} onChange={(e) => setPrefix(p.id, { bold: e.target.checked || undefined })} /> fett
                </label>
                <button type="button" className="pf-btn pf-btn--mini pf-del" onClick={() => removePrefix(p.id)} title="Präfix löschen">
                  ✕
                </button>
              </div>
              <p className="pf-small pf-muted">
                {total.toLocaleString("de-DE")} Lesungen, davon {total ? Math.round((100 * (st?.exact ?? 0)) / total) : 0} % genau so gelesen ·{" "}
                {carriers.length ? `zuletzt ${carriers.length}: ${carriers.slice(0, 8).join(", ")}${carriers.length > 8 ? " …" : ""}` : "zuletzt niemand"}
              </p>
              {(examples.get(p.id)?.length ?? 0) > 0 && (
                <p className="pf-vods pf-small">
                  <span className="pf-muted">Im VOD:</span>
                  {examples.get(p.id)!.map((x) => (
                    <a key={x.href} href={x.href} target="_blank" rel="noreferrer" title="Stelle im Twitch-VOD öffnen (3 s vor der Zeile)">
                      ▶ {x.who} {dayShort(x.day)}
                    </a>
                  ))}
                </p>
              )}
              {st && st.tags.length > 1 && (
                <details className="pf-small">
                  <summary>{st.tags.length - 1} weitere Schreibweisen</summary>
                  <div className="pf-chips">
                    {st.tags
                      .filter((x) => x.how !== "genau")
                      .sort((a, b) => b.n - a.n)
                      .slice(0, 80)
                      .map((x) => (
                        <span key={x.t} className="pf-chip" data-how={x.how} title={x.how === "hand" ? "von Hand zugeordnet" : "automatisch (ähnlich)"}>
                          {x.t} <small>{x.n}</small>
                          {x.how === "auto" && (
                            <button type="button" title="Fest zuordnen" onClick={() => assignTag(x.t, p.id)}>
                              ✓
                            </button>
                          )}
                          <button type="button" title="Gehört nicht dazu (Rauschen)" onClick={() => assignTag(x.t, "~")}>
                            ✕
                          </button>
                        </span>
                      ))}
                  </div>
                </details>
              )}
            </div>
          );
        })}
        <form
          className="pf-def pf-def--new"
          onSubmit={(e) => {
            e.preventDefault();
            addPrefix(newText);
            setNewText("");
          }}
        >
          <label className="pf-field">
            Neues Präfix
            <input type="text" value={newText} maxLength={16} placeholder="z. B. GHG" onChange={(e) => setNewText(e.target.value.toUpperCase())} />
          </label>
          <button type="submit" className="pf-btn">
            Hinzufügen
          </button>
        </form>
      </div>

      {suggestions.length > 0 && (
        <div className="pf-sugg">
          <p className="pf-small">
            <b>Häufig gelesen, noch kein Präfix:</b> (übernehmen = als Standard anlegen, Farbe danach wählen)
          </p>
          <div className="pf-chips">
            {suggestions.map((s) => (
              <button key={s.text} type="button" className="pf-chip pf-chip--add" onClick={() => addPrefix(s.text)}>
                + {s.text} <small>{s.reads}</small>
              </button>
            ))}
            {suggestions.length > 1 && (
              <button
                type="button"
                className="pf-btn pf-btn--mini"
                onClick={() =>
                  update((l) => {
                    const prefixes = [...l.prefixes];
                    for (const s of suggestions) prefixes.push({ id: newPrefixId(s.text, prefixes.map((p) => p.id)), text: s.text, color: "white", aliases: [] });
                    return { ...l, prefixes };
                  })
                }
              >
                alle übernehmen
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. Schreibweisen */}
      <TagTable data={data} labels={labels} resolve={resolve} tagPlayers={tagPlayers} nameOf={nameOf} onAssign={assignTag} onNew={addPrefix} />

      {/* 3. Verlauf */}
      <Timeline data={data} rows={rows} byId={byId} labels={labels} resolve={resolve} onSpans={setSpans} />
    </div>
  );
}

// --- Schreibweisen ------------------------------------------------------------------------------------------------

const TAG_VIEWS = { offen: "Offen", auto: "Automatisch", hand: "Von Hand", rauschen: "Rauschen", alle: "Alle" } as const;

function TagTable({
  data,
  labels,
  resolve,
  tagPlayers,
  nameOf,
  onAssign,
  onNew,
}: {
  data: PrefixData;
  labels: PrefixLabels;
  resolve: (raw: string) => TagResolution;
  tagPlayers: Map<number, Map<string, number>>;
  nameOf: Map<string, string>;
  onAssign: (raw: string, target: string | null) => void;
  onNew: (text: string) => void;
}) {
  const [view, setView] = useState<keyof typeof TAG_VIEWS>("offen");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(40);
  const list = useMemo(() => {
    const out: { i: number; t: string; n: number; r: TagResolution }[] = [];
    data.tags.forEach((t, i) => {
      if (!t) return;
      const r = resolve(t);
      if (view === "offen" && r.how !== "offen") return;
      if (view === "auto" && r.how !== "auto") return;
      if (view === "hand" && r.how !== "hand") return;
      if (view === "rauschen" && r.how !== "rauschen") return;
      if (q && !t.toUpperCase().includes(q.toUpperCase())) return;
      out.push({ i, t, n: data.tagTotals[i] ?? 0, r });
    });
    return out;
  }, [data, resolve, view, q]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { offen: 0, auto: 0, hand: 0, rauschen: 0 };
    data.tags.forEach((t, i) => {
      if (!t) return;
      const h = resolve(t).how;
      if (h in c) c[h] += data.tagTotals[i] ?? 0;
    });
    return c;
  }, [data, resolve]);
  // je Schreibweise die Stelle mit den meisten Lesungen an einem Tag (noch vorhandenes VOD)
  const tagVod = useMemo(() => {
    const m = new Map<number, { href: string; n: number; who: string }>();
    for (const p of data.players)
      for (const list of Object.values(p.d))
        for (const e of list) {
          const href = entryVod(data, e);
          if (href && e[1] > (m.get(e[0])?.n ?? 0)) m.set(e[0], { href, n: e[1], who: p.name });
        }
    return m;
  }, [data]);
  const label = (r: TagResolution) => (r.target && r.target !== "~" ? labels.prefixes.find((p) => p.id === r.target) : undefined);

  return (
    <>
      <h2 className="pf-h">Gelesene Schreibweisen</h2>
      <p className="pf-small pf-muted">
        Jede gelesene Schreibweise gehört zu einem Präfix oder ist Rauschen. Automatisch heißt: ähnlich genug (OCR verwechselt z. B. G/O/0, P/F, I/L). Lesungen:{" "}
        {Object.entries(counts)
          .map(([k, n]) => `${HOW[k as TagResolution["how"]]} ${n.toLocaleString("de-DE")}`)
          .join(" · ")}
      </p>
      <div className="pf-bar">
        <div className="pf-tabs">
          {Object.entries(TAG_VIEWS).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => {
                setView(k as keyof typeof TAG_VIEWS);
                setLimit(40);
              }}>
              {l}
            </button>
          ))}
        </div>
        <input type="search" placeholder="Schreibweise …" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.length === 0 ? (
        <p className="pf-muted">Nichts in dieser Ansicht.</p>
      ) : (
        <div className="pf-scroll">
          <table className="pf-table">
            <thead>
              <tr>
                <th>Gelesen</th>
                <th className="pf-num">Lesungen</th>
                <th>Bei</th>
                <th>Gehört zu</th>
                <th title="Stelle im Twitch-VOD">VOD</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, limit).map(({ i, t, n, r }) => {
                const who = [...(tagPlayers.get(i) ?? [])].sort((a, b) => b[1] - a[1]);
                const p = label(r);
                return (
                  <tr key={t}>
                    <td>
                      <code className="pf-raw">{t}</code>
                    </td>
                    <td className="pf-num">{n}</td>
                    <td className="pf-small">
                      {who
                        .slice(0, 3)
                        .map(([id, c]) => `${nameOf.get(id) ?? id} ${c}`)
                        .join(", ")}
                      {who.length > 3 ? ` +${who.length - 3}` : ""}
                    </td>
                    <td>
                      <span className="pf-assign">
                        {p ? <McPrefix p={p} /> : <span className="pf-muted">{r.how === "rauschen" ? "Rauschen" : "–"}</span>}
                        <select
                          value={r.how === "hand" ? r.target! : r.how === "rauschen" ? "~" : ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === "+") onNew(t);
                            else onAssign(t, v === "" ? null : v);
                          }}
                        >
                          <option value="">{r.how === "auto" ? `automatisch (${p?.text ?? "?"}, Abstand ${r.dist})` : "automatisch"}</option>
                          {labels.prefixes.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.text}
                            </option>
                          ))}
                          <option value="~">Rauschen</option>
                          <option value="+">„{t}“ als neues Präfix</option>
                        </select>
                      </span>
                    </td>
                    <td>
                      {tagVod.get(i) ? (
                        <a href={tagVod.get(i)!.href} target="_blank" rel="noreferrer" title={`Stelle im VOD (${tagVod.get(i)!.who})`}>
                          ▶
                        </a>
                      ) : (
                        <span className="pf-muted" title="VOD gelöscht">
                          –
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {list.length > limit && (
        <button type="button" className="pf-btn pf-btn--mini" onClick={() => setLimit((l) => l + 80)}>
          weitere {Math.min(80, list.length - limit)} von {list.length - limit}
        </button>
      )}
    </>
  );
}

// --- Verlauf ------------------------------------------------------------------------------------------------------

type Row = { p: PrefixData["players"][number]; cells: (DayCell | null)[]; counts: Map<string, number>; main: string | null; last: string | null };

function Timeline({
  data,
  rows,
  byId,
  labels,
  resolve,
  onSpans,
}: {
  data: PrefixData;
  rows: Row[];
  byId: Map<string, PrefixDef>;
  labels: PrefixLabels;
  resolve: (raw: string) => TagResolution;
  onSpans: (player: string, spans: PrefixSpan[]) => void;
}) {
  const [q, setQ] = useState("");
  const [only, setOnly] = useState("");
  const [sort, setSort] = useState<"praefix" | "lesungen" | "name">("praefix");
  const [open, setOpen] = useState<string | null>(null);
  const order = labels.prefixes.map((p) => p.id);
  const shown = useMemo(() => {
    const r = rows.filter(
      (x) => (!q || x.p.name.toLowerCase().includes(q.toLowerCase()) || x.p.id.includes(q.toLowerCase())) && (!only || x.counts.has(only === "-" ? "" : only)),
    );
    const rank = (v: string | null) => (v === null ? 1e4 : v === "" ? 1e3 : order.indexOf(v));
    if (sort === "name") r.sort((a, b) => a.p.name.localeCompare(b.p.name, "de"));
    else if (sort === "lesungen") r.sort((a, b) => b.p.total - a.p.total);
    else r.sort((a, b) => rank(a.main) - rank(b.main) || b.p.total - a.p.total);
    return r;
  }, [rows, q, only, sort, order]);

  const colorOf = (v: string | null) => (v && byId.get(v) ? colorHex(byId.get(v)!.color) : null);
  const textOf = (v: string | null) => (v === null ? "?" : v === "" ? "kein Präfix" : `[${byId.get(v)?.text ?? v}]`);
  const manualCount = Object.keys(labels.players).length;

  return (
    <>
      <h2 className="pf-h">Verlauf je Spieler</h2>
      <div className="pf-bar">
        <input type="search" placeholder="Spieler …" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={only} onChange={(e) => setOnly(e.target.value)}>
          <option value="">alle Präfixe</option>
          {labels.prefixes.map((p) => (
            <option key={p.id} value={p.id}>
              [{p.text}]
            </option>
          ))}
          <option value="-">ohne Präfix</option>
        </select>
        <div className="pf-tabs">
          {(["praefix", "lesungen", "name"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)}>
              {s === "praefix" ? "nach Präfix" : s === "lesungen" ? "nach Lesungen" : "nach Name"}
            </button>
          ))}
        </div>
        <span className="pf-small pf-muted">{manualCount ? `${manualCount} Spieler mit Zeiträumen von Hand` : "noch nichts von Hand"}</span>
      </div>
      <div className="pf-legend pf-small">
        <span>
          <i className="pf-cell" style={{ "--c": "#55FF55", "--a": 1 } as CSSProperties} /> sicher
        </span>
        <span>
          <i className="pf-cell" style={{ "--c": "#55FF55", "--a": 0.35 } as CSSProperties} /> unsicher
        </span>
        <span>
          <i className="pf-cell" data-hand="" style={{ "--c": "#55FF55", "--a": 1 } as CSSProperties} /> von Hand
        </span>
        <span>
          <i className="pf-cell" data-none="" /> kein Präfix
        </span>
        <span>
          <i className="pf-cell" data-unk="" /> nur Unbekanntes
        </span>
        <span className="pf-muted">Klick auf einen Namen: Zeiträume festlegen</span>
      </div>
      <div className="pf-scroll">
        <table className="pf-grid" style={{ "--days": data.days.length } as CSSProperties}>
          <thead>
            <tr>
              <th className="pf-name">Spieler</th>
              {data.days.map((d, i) => (
                <th key={d} className="pf-day" title={`${weekday(d)} ${dayShort(d)}`}>
                  {i % 7 === 0 ? dayShort(d) : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <Fragment key={r.p.id}>
                <tr data-open={open === r.p.id ? "" : undefined}>
                  <th className="pf-name">
                    <button type="button" onClick={() => setOpen(open === r.p.id ? null : r.p.id)} aria-expanded={open === r.p.id}>
                      {labels.players[r.p.id] ? "✎ " : ""}
                      {r.p.name}
                    </button>
                  </th>
                  {r.cells.map((c, i) => {
                    if (!c) return <td key={i} />;
                    const v = cellValue(c);
                    const col = colorOf(v);
                    const hand = c.manual !== undefined;
                    // Beispielstelle: am liebsten eine Lesung, die zum gezeigten Präfix gehört
                    const list: DayEntry[] = r.p.d[i] ?? [];
                    const href =
                      entryVod(data, list.find((e) => e.length > 2 && resolve(data.tags[e[0]] ?? "").target === v)) ??
                      entryVod(data, list.find((e) => e.length > 2));
                    const tip = [
                      `${weekday(data.days[i])} ${dayShort(data.days[i])}: ${textOf(v)}${hand ? " (von Hand)" : ""}`,
                      c.reads ? `${c.reads} Lesungen, automatisch ${textOf(c.auto)} ${Math.round(c.share * 100)} %` : "keine Lesungen",
                      ...list.slice(0, 4).map(([ti, n]) => `  ${data.tags[ti] || "(ohne)"} ${n}×`),
                      href ? "Klick: Stelle im VOD öffnen" : "kein VOD mehr",
                    ].join("\n");
                    const cell = (
                      <i
                        className="pf-cell"
                        data-hand={hand ? "" : undefined}
                        data-none={v === "" ? "" : undefined}
                        data-unk={v === null ? "" : undefined}
                        data-diff={hand && c.auto !== null && c.auto !== v && c.share >= 0.6 && c.used >= 5 ? "" : undefined}
                        style={col ? ({ "--c": col, "--a": hand ? 1 : 0.3 + 0.7 * c.share } as CSSProperties) : undefined}
                      />
                    );
                    return (
                      <td key={i} title={tip}>
                        {href ? (
                          <a href={href} target="_blank" rel="noreferrer" className="pf-cell-a">
                            {cell}
                          </a>
                        ) : (
                          cell
                        )}
                      </td>
                    );
                  })}
                </tr>
                {open === r.p.id && (
                  <tr className="pf-edit-row">
                    <td colSpan={data.days.length + 1}>
                      <SpanEditor row={r} data={data} labels={labels} onSpans={(s) => onSpans(r.p.id, s)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SpanEditor({ row, data, labels, onSpans }: { row: Row; data: PrefixData; labels: PrefixLabels; onSpans: (s: PrefixSpan[]) => void }) {
  const spans = labels.players[row.p.id] ?? [];
  const auto = spansFromAuto(row.cells.map((c) => (c ? { ...c, manual: undefined } : c)), data.days);
  const name = (v: string | null) => (v === null ? "kein Präfix" : `[${labels.prefixes.find((p) => p.id === v)?.text ?? v}]`);
  const playDays = data.days.filter((_, i) => row.cells[i]);
  const set = (i: number, patch: Partial<PrefixSpan>) => onSpans(spans.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  return (
    <div className="pf-edit">
      <p className="pf-small">
        <b>Automatisch:</b>{" "}
        {auto.length ? auto.map((s) => `${name(s.prefix)} ab ${dayShort(s.from)}`).join(" → ") : "keine verwertbaren Lesungen"}
      </p>
      {spans.length === 0 ? (
        <p className="pf-small pf-muted">Keine Zeiträume von Hand – der Verlauf kommt aus den Lesungen.</p>
      ) : (
        <ol className="pf-spans">
          {spans.map((s, i) => (
            <li key={i}>
              ab{" "}
              <select value={s.from} onChange={(e) => set(i, { from: e.target.value })}>
                {data.days.map((d) => (
                  <option key={d} value={d}>
                    {weekday(d)} {dayShort(d)}
                    {playDays.includes(d) ? "" : " (keine Lesungen)"}
                  </option>
                ))}
              </select>{" "}
              <select value={s.prefix ?? ""} onChange={(e) => set(i, { prefix: e.target.value || null })}>
                <option value="">kein Präfix</option>
                {labels.prefixes.map((p) => (
                  <option key={p.id} value={p.id}>
                    [{p.text}]
                  </option>
                ))}
              </select>{" "}
              <button type="button" className="pf-btn pf-btn--mini" onClick={() => onSpans(spans.filter((_, k) => k !== i))} title="Zeitraum löschen">
                ✕
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="pf-chips">
        <button
          type="button"
          className="pf-btn pf-btn--mini"
          onClick={() => onSpans([...spans, { from: spans.length ? (playDays.find((d) => d > spans[spans.length - 1].from) ?? data.days[data.days.length - 1]) : data.days[0], prefix: row.last }])}
        >
          + Wechsel
        </button>
        {auto.length > 0 && (
          <button type="button" className="pf-btn pf-btn--mini" onClick={() => onSpans(auto)}>
            Automatik übernehmen
          </button>
        )}
        {spans.length > 0 && (
          <button type="button" className="pf-btn pf-btn--mini" onClick={() => onSpans([])}>
            Alles von Hand löschen
          </button>
        )}
      </div>
    </div>
  );
}
