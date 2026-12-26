"use client";

import { type CSSProperties, useState } from "react";
import { Hammer, Pickaxe, Play } from "lucide-react";
import { momentHrefAt } from "@/lib/media/momentHref";
import { dayDmFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { McIcon } from "@/components/McIcon";
import { BUILD_CATS, MINE } from "@/lib/preview/buildSitesShared";
import type { CellDetail } from "@/lib/preview/buildSites";
import type { Site } from "@/lib/world/buildLayer";

/** Ebene „Baustellen“ der Weltkarte: angeklicktes Feld, Listen der größten Baustellen/Abbaugebiete/Fundorte, Legende */
const timeFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayLabel = (d: string) => dayDmFmt.format(Date.parse(`${d}T12:00:00Z`));

export function SiteLists({ lists, names, onPick }: { lists: [string, Site[]][]; names: Record<string, string>; onPick: (s: Site) => void }) {
  return (
    <>
      {lists.map(([title, items]) => (
        <div className="bs-sites" key={title}>
          <h3 className="t-3">{title}</h3>
          <ol>
            {items.map((s) => (
              <li key={`${s.dim}:${s.x}:${s.z}`}>
                <button type="button" onClick={() => onPick(s)} title="Auf der Karte zeigen">
                  {s.kind ? (
                    <span>
                      <b>{s.kind}</b> · {num(s.broken)} abgebaut · {num(s.placed)} gebaut
                    </span>
                  ) : (
                    <span>
                      <b>{num(s.placed)}</b> gebaut · {num(s.broken)} abgebaut
                    </span>
                  )}
                  {s.blocks && s.blocks.length > 0 && (
                    <span className="bs-sites__blocks">
                      {s.blocks.map(([k, n, c]) => (
                        <span key={k} title={`${n}: ${num(c)}`}>
                          <McIcon k={k} name={n} size={18} /> {num(c)}
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="bs-sites__who">{s.who.map(([id]) => names[id] ?? id).join(", ")}</span>
                  <span className="bs-sites__when">
                    x {s.x}, z {s.z}{s.y !== undefined ? `, Höhe ${s.y}${s.kind ? " beim Abbau" : " beim Bauen"}` : ""}{s.days ? ` · an ${s.days} ${s.days === 1 ? "Tag" : "Tagen"}` : ""} · {s.from === s.to ? dayLabel(s.from) : `${dayLabel(s.from)}–${dayLabel(s.to)}`}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </>
  );
}

const sw = (ci: number) => ({ "--c": BUILD_CATS[ci].color }) as CSSProperties;
const SIDE = { p: BUILD_CATS.flatMap((c, i) => (c.side === "p" ? [i] : [])), b: BUILD_CATS.flatMap((c, i) => (c.side === "b" ? [i] : [])) };

/**
 * Kategorien an-/abwählen, im Stil der Spielerauswahl (zu viele für Knöpfe): „Alle“, „Gebaut“, „Abgebaut“, gewählte als
 * Chips mit × (bei mehr als der Hälfte die abgewählten als „ohne …“), Suche zum Hinzufügen. `off` = abgewählt.
 */
export function CatPicker({ off, setOff, amount }: { off: ReadonlySet<number>; setOff: (s: Set<number>) => void; amount: number[] }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const all = BUILD_CATS.map((_, i) => i);
  const on = all.filter((i) => !off.has(i));
  const only = (ids: number[]) => setOff(new Set(all.filter((i) => !ids.includes(i))));
  const sideOnly = (k: "p" | "b") => off.size === SIDE[k === "p" ? "b" : "p"].length && SIDE[k === "p" ? "b" : "p"].every((i) => off.has(i));
  const add = (ci: number) => (off.size === 0 ? only([ci]) : setOff(new Set([...off].filter((i) => i !== ci))));
  const drop = (ci: number) => (on.length === 1 ? setOff(new Set()) : setOff(new Set([...off, ci])));
  const showOn = off.size > 0 && on.length <= off.size;
  const hits = all
    .filter((i) => amount[i] > 0 && (off.size === 0 || off.has(i)) && BUILD_CATS[i].label.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => amount[b] - amount[a]);
  const chip = (ci: number, label: string, onX: () => void, title: string) => (
    <li key={ci}>
      <span className="gb__chip gb__chip--split" data-tone="ink">
        <span className="gb__chip-main bs-cat" style={sw(ci)}>{label}</span>
        <button type="button" className="gb__chip-x" onClick={onX} aria-label={title} title={title}>×</button>
      </span>
    </li>
  );
  return (
    <div className="pick bs-catpick">
      <ul className="pick__chips" aria-label="Kategorien: Auswahl">
        <li><button type="button" className="gb__chip" data-tone={off.size === 0 ? "ink" : "white"} aria-pressed={off.size === 0} onClick={() => setOff(new Set())}>Alle</button></li>
        <li><button type="button" className="gb__chip" data-tone={sideOnly("p") ? "ink" : "white"} aria-pressed={sideOnly("p")} onClick={() => only(SIDE.p)} title="Nur platzierte Blöcke"><Hammer size={14} aria-hidden /> Gebaut</button></li>
        <li><button type="button" className="gb__chip" data-tone={sideOnly("b") ? "ink" : "white"} aria-pressed={sideOnly("b")} onClick={() => only(SIDE.b)} title="Nur abgebaute Blöcke"><Pickaxe size={14} aria-hidden /> Abgebaut</button></li>
        {!sideOnly("p") && !sideOnly("b") && (showOn ? on.map((ci) => chip(ci, BUILD_CATS[ci].label, () => drop(ci), "Abwählen")) : [...off].map((ci) => chip(ci, `ohne ${BUILD_CATS[ci].label}`, () => add(ci), "Wieder zeigen")))}
      </ul>
      <div className="pick__field">
        <input
          type="search"
          aria-label="Kategorie hinzufügen"
          placeholder={off.size === 0 ? "Nur Kategorie …" : "+ Kategorie"}
          value={q}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => { if (e.key === "Enter" && hits[0] !== undefined) { add(hits[0]); setQ(""); setOpen(false); e.currentTarget.blur(); } else if (e.key === "Escape") e.currentTarget.blur(); }}
        />
        {open && (
          <ul className="gb__chips gb__suggest pick__list" role="listbox" aria-label="Kategorien: Vorschläge">
            {hits.map((ci) => (
              <li key={ci} role="presentation">
                <button type="button" role="option" aria-selected={false} className="gb__chip" data-tone="white" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => { add(ci); setQ(""); setOpen(false); }}>
                  <span className="bs-cat" style={sw(ci)}>{BUILD_CATS[ci].label}</span> <small>{num(Math.round(amount[ci]))}</small>
                </button>
              </li>
            ))}
            {hits.length === 0 && <li className="muted">Keine weitere.</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Farben der Kategorien in der Ansicht (meiste zuerst); ein Klick schaltet die Kategorie an oder ab */
export function CatLegend({ off, setOff, amount }: { off: ReadonlySet<number>; setOff: (s: Set<number>) => void; amount: number[] }) {
  const list = BUILD_CATS.map((_, i) => i).filter((i) => amount[i] >= 1).sort((a, b) => amount[b] - amount[a]);
  const toggle = (ci: number) => {
    const next = new Set(off);
    if (next.has(ci)) next.delete(ci);
    else next.add(ci);
    setOff(next.size >= BUILD_CATS.length ? new Set() : next);
  };
  return (
    <ul className="bs-legend" aria-label="Kategorien">
      {list.map((ci) => (
        <li key={ci} style={sw(ci)}>
          <button type="button" aria-pressed={!off.has(ci)} onClick={() => toggle(ci)} title={`${num(Math.round(amount[ci]))} Blöcke · an/aus`}>
            {BUILD_CATS[ci].side === "p" ? <Hammer size={12} aria-hidden /> : <Pickaxe size={12} aria-hidden />} {BUILD_CATS[ci].label}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Einzelheiten zum angeklickten Feld */
export function CellPanel({ cell, x, z, dim, span, d, names, onClose }: { cell: number; x: number; z: number; dim: string; span: string; d: CellDetail | null | undefined; names: Record<string, string>; onClose: () => void }) {
  const max = d ? Math.max(1, ...d.who.map(([, p, b]) => p + b)) : 1;
  const dmax = d ? Math.max(1, ...d.days.map(([, p, b]) => Math.max(p, b))) : 1;
  return (
    <div className="bs-cell" aria-live="polite">
      <div className="bs-cell__head">
        <b>
          {dim} · x {x * cell}…{x * cell + cell - 1}, z {z * cell}…{z * cell + cell - 1}
        </b>
        <span>{span}</span>
        <button type="button" onClick={onClose} aria-label="Schließen" title="Schließen">×</button>
      </div>
      {d === undefined ? (
        <p className="bs-cell__wait">lädt …</p>
      ) : !d ? (
        <p className="bs-cell__wait">Keine Daten.</p>
      ) : (
        <>
          <p className="bs-cell__figs">
            {(["p", "b"] as const).map((k) => (
              <span key={k}>
                <i className={`is-${k}`} />
                {num(k === "p" ? d.placed : d.broken)} {k === "p" ? "gebaut" : "abgebaut"}
                {(k === "p" ? d.yPlaced : d.y) !== null && (
                  <small title={`mittlere Höhe beim ${k === "p" ? "Bauen" : "Abbau"}`}> · Y {k === "p" ? d.yPlaced : d.y}</small>
                )}
              </span>
            ))}
            {d.days.length > 0 && <span>an {d.days.length} {d.days.length === 1 ? "Tag" : "Tagen"}</span>}
          </p>
          <ul className="bs-cell__who">
            {d.who.slice(0, 8).map(([id, p, b]) => (
              <li key={id} title={`${names[id] ?? id}: ${num(p)} gebaut, ${num(b)} abgebaut`}>
                <span>{names[id] ?? id}</span>
                <span className="bs-cell__bar">
                  <i className="is-p" style={{ width: `${(p / max) * 100}%` }} />
                  <i className="is-b" style={{ width: `${(b / max) * 100}%` }} />
                </span>
                <span>{num(p)} / {num(b)}</span>
              </li>
            ))}
          </ul>
          {d.days.length > 1 && (
            <svg className="bs-cell__days" viewBox={`0 0 ${d.days.length * 10} 40`} preserveAspectRatio="none" role="img" aria-label="Gebaut und abgebaut je Tag">
              {d.days.map(([day, p, b], i) => (
                <g key={day}>
                  <title>{`${dayLabel(day)}: ${num(p)} gebaut, ${num(b)} abgebaut`}</title>
                  <rect x={i * 10} y={0} width={10} height={40} fill="transparent" />
                  <rect className="is-p" x={i * 10 + 1} y={40 - (p / dmax) * 40} width={4} height={(p / dmax) * 40} />
                  <rect className="is-b" x={i * 10 + 5} y={40 - (b / dmax) * 40} width={4} height={(b / dmax) * 40} />
                </g>
              ))}
            </svg>
          )}
          {d.visits.length > 0 && (
            <ul className="bs-cell__vods" aria-label="Aufzeichnungen">
              {d.visits.map(([id, a, b]) => (
                <li key={`${id}-${a}`}>
                  <a href={momentHrefAt(id, a)} target="_blank" rel="noopener noreferrer" title="Twitch-VOD, ist es gelöscht: YouTube-Upload oder Clip">
                    <Play size={14} aria-hidden /> {names[id] ?? id} · {timeFmt.format(a)}
                    {b - a >= 60_000 && <span> · {Math.round((b - a) / 60_000)} min</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {([["gebaut", d.placedBlocks], ["abgebaut", d.blocks]] as const).map(([what, list]) =>
            list.length > 0 ? (
              <p key={what} className="bs-sites__blocks" title={`${what === "gebaut" ? "Platzierte" : "Abgebaute"} Blockarten im Gebiet ${MINE} × ${MINE} (aus den Top 10 der Spieler, ganze Staffel)`}>
                {what === "gebaut" ? <Hammer size={16} aria-label="gebaut" /> : <Pickaxe size={16} aria-label="abgebaut" />}
                {list.map(([k, n, c]) => (
                  <span key={k} title={`${n}: ${num(c)}`}>
                    <McIcon k={k} name={n} size={18} /> {num(c)}
                  </span>
                ))}
              </p>
            ) : null,
          )}
        </>
      )}
    </div>
  );
}
