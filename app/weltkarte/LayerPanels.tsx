"use client";

import { LoadBar } from "@/components/LoadBar";
import { type CSSProperties, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, CalendarDays, Clapperboard, Clock, Eye, Filter, Hammer, MapPin, Pickaxe, Users, X } from "lucide-react";
import { momentHrefAt } from "@/lib/media/momentHref";
import { dayDmFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import { Head } from "@/components/Head";
import { McIcon } from "@/components/McIcon";
import { MomentLink } from "@/components/MomentLink";
import { BUILD_CATS, MINE } from "@/lib/preview/buildSitesShared";
import type { CellDetail } from "@/lib/preview/buildSites";
import type { Site } from "@/lib/world/buildLayer";
import type { ClipPin } from "@/lib/world/worldClips";

/**
 * Tafeln unter der Weltkarte: Gebietsauswertung (Klick in die Heatmap), meistbesuchte Orte, Baustellen (angeklicktes
 * Feld, Listen, Kategorien). Spieler als Köpfe mit Namen im Tooltip, Kategorien als Blöcke.
 */
export type People = Record<string, { name: string; uuid: string | null }>;
const timeFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayLabel = (d: string) => dayDmFmt.format(Date.parse(`${d}T12:00:00Z`));
const hrs = (sec: number) => (sec >= 36_000 ? `${num(Math.round(sec / 3600))} h` : sec >= 3600 ? `${(sec / 3600).toFixed(1).replace(".", ",")} h` : `${Math.max(1, Math.round(sec / 60))} min`);

/** Kopf mit Link zum Profil, Name (und Zusatz) im Tooltip */
export function PHead({ id, people, size = 24, extra }: { id: string; people: People; size?: number; extra?: string }) {
  const p = people[id];
  return (
    <Link href={playerHref(id)} className="wm-head" title={`${p?.name ?? id}${extra ? ` · ${extra}` : ""}`}>
      <Head id={id} uuid={p?.uuid} name={p?.name ?? id} size={size} src={32} />
    </Link>
  );
}
function Heads({ list, people, size }: { list: [string, string?][]; people: People; size?: number }) {
  return (
    <span className="wm-heads">
      {list.map(([id, extra]) => (
        <PHead key={id} id={id} people={people} size={size} extra={extra} />
      ))}
    </span>
  );
}

/* ---------- Gebietsauswertung und meistbesuchte Orte ---------- */

export type Area = {
  x: number;
  z: number;
  r: number;
  sec: number;
  who: [string, number][];
  days: [string, number][];
  hours: number[];
  /** [Spieler, von ms, bis ms, Link zum VOD] */
  visits: [string, number, number, string][];
  first: number;
  last: number;
};

/** Was im Kreis um den Klick passiert ist: wer wie lange, an welchen Tagen und zu welcher Uhrzeit, längste Aufenthalte */
export function AreaPanel({ a, people, dim, onClose }: { a: Area; people: People; dim: number; onClose: () => void }) {
  const dmax = Math.max(1, ...a.days.map(([, s]) => s)), hmax = Math.max(1, ...a.hours), wmax = a.who[0]?.[1] ?? 1;
  const top = a.who.slice(0, 6).map(([id]) => id);
  const one = a.days.length === 1 ? a.days[0][0] : null;
  return (
    <div className="bs-cell wm-area" aria-live="polite">
      <div className="bs-cell__head">
        <b title="Kreis um die angeklickte Stelle">
          <MapPin size={15} aria-hidden /> x {a.x}, z {a.z} <small>± {a.r}</small>
        </b>
        <button type="button" onClick={onClose} aria-label="Schließen" title="Schließen"><X size={16} aria-hidden /></button>
      </div>
      <p className="bs-cell__figs">
        <span title="Beobachtete Zeit (solange live und mit Koordinaten)"><Clock size={14} aria-hidden /> {hrs(a.sec)}</span>
        <span title="Spieler"><Users size={14} aria-hidden /> {a.who.length}</span>
        <span title={`an ${a.days.length} Tagen: ${dayLabel(a.days[0][0])} bis ${dayLabel(a.days.at(-1)![0])}`}><CalendarDays size={14} aria-hidden /> {a.days.length} · {a.days.length > 1 ? `${dayLabel(a.days[0][0])}–${dayLabel(a.days.at(-1)![0])}` : dayLabel(a.days[0][0])}</span>
      </p>
      <ul className="bs-cell__who">
        {a.who.slice(0, 8).map(([id, s]) => (
          <li key={id}>
            <PHead id={id} people={people} size={22} extra={hrs(s)} />
            <span className="bs-cell__bar" title={hrs(s)}>
              <i className="is-t" style={{ width: `${(s / wmax) * 100}%` }} />
            </span>
            <span>{hrs(s)}</span>
          </li>
        ))}
      </ul>
      <div className="wm-area__charts">
        {a.days.length > 1 && (
          <svg className="bs-cell__days" viewBox={`0 0 ${a.days.length * 10} 40`} preserveAspectRatio="none" role="img" aria-label="Zeit je Tag">
            {a.days.map(([d, s], i) => (
              <g key={d}>
                <title>{`${dayLabel(d)}: ${hrs(s)}`}</title>
                <rect x={i * 10} y={0} width={10} height={40} fill="transparent" />
                <rect className="is-t" x={i * 10 + 1} y={40 - (s / dmax) * 40} width={8} height={(s / dmax) * 40} />
              </g>
            ))}
          </svg>
        )}
        <svg className="bs-cell__days wm-area__hours" viewBox="0 0 240 40" preserveAspectRatio="none" role="img" aria-label="Zeit je Uhrzeit">
          {a.hours.map((s, h) => (
            <g key={h}>
              <title>{`${h}–${h + 1} Uhr: ${hrs(s)}`}</title>
              <rect x={h * 10} y={0} width={10} height={40} fill="transparent" />
              <rect className="is-h" x={h * 10 + 1} y={40 - (s / hmax) * 40} width={8} height={Math.max(s ? 1 : 0, (s / hmax) * 40)} />
            </g>
          ))}
        </svg>
      </div>
      {a.visits.length > 0 && (
        <ul className="bs-cell__vods" aria-label="Längste Aufenthalte">
          {a.visits.map(([id, from, to, href]) => (
            <li key={`${id}-${from}`}>
              <MomentLink href={href} who={people[id]?.name ?? id}>
                <Head id={id} uuid={people[id]?.uuid} name={people[id]?.name ?? id} size={18} src={32} decorative /> {timeFmt.format(from)}
                {to - from >= 60_000 && <small> · {Math.round((to - from) / 60_000)} min</small>}
              </MomentLink>
            </li>
          ))}
        </ul>
      )}
      <p className="wm-area__links">
        <Link href={`/weltkarte?spieler=${encodeURIComponent(top.join(","))}&x=${a.x}&z=${a.z}${dim ? `&dim=${dim}` : ""}${one ? `&tag=${one}` : ""}`} title="Karte nur mit diesen Spielern">
          <Filter size={14} aria-hidden /> <Heads list={top.slice(0, 3).map((id) => [id])} people={people} size={16} />
        </Link>
        {top[0] && (
          <Link href={`/unterwegs?spieler=${encodeURIComponent(top[0])}`} title={`Orte und Treffen von ${people[top[0]]?.name ?? top[0]}`}>
            <MapPin size={14} aria-hidden /> Unterwegs
          </Link>
        )}
      </p>
    </div>
  );
}

/** Erst so viele Einträge, der Rest auf Klick */
const FIRST = 4;

/** Meistbesuchte Orte der Ansicht; ein Klick zeigt die Stelle und ihre Auswertung */
export function HotspotList({ list, people, onPick }: { list: { x: number; z: number; sec: number; who: [string, number][] }[]; people: People; onPick: (x: number, z: number) => void }) {
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  return (
    <div className="bs-sites">
      <h3 className="t-3" title="Felder von 128 × 128 Blöcken mit der meisten beobachteten Zeit in Auswahl und Zeitraum">Meistbesuchte Orte</h3>
      <ol>
        {(all ? list : list.slice(0, FIRST)).map((h) => (
          <li key={`${h.x}:${h.z}`}>
            <button type="button" onClick={() => onPick(h.x, h.z)} title="Auf der Karte zeigen und auswerten">
              <span className="wm-row">
                <span title="Beobachtete Zeit"><Clock size={14} aria-hidden /> <b>{hrs(h.sec)}</b></span>
                <span className="bs-sites__when"><MapPin size={13} aria-hidden /> {h.x}, {h.z}</span>
              </span>
              <span className="wm-heads" aria-label={h.who.map(([id]) => people[id]?.name ?? id).join(", ")}>
                {h.who.map(([id, s]) => (
                  <span key={id} title={`${people[id]?.name ?? id} · ${hrs(s)}`}>
                    <Head id={id} uuid={people[id]?.uuid} name={people[id]?.name ?? id} size={22} src={32} decorative />
                  </span>
                ))}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {list.length > FIRST && !all && (
        <button type="button" className="linkbtn bs-sites__all" onClick={() => setAll(true)}>
          Alle {list.length} zeigen
        </button>
      )}
    </div>
  );
}

/** Meistgesehene Clips in Auswahl, Zeitraum und Dimension; ein Klick zeigt den Clip auf der Karte */
export function ClipList({ list, people, onPick }: { list: ClipPin[]; people: People; onPick: (c: ClipPin) => void }) {
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  return (
    <div className="bs-sites">
      <h3 className="t-3"><Clapperboard size={18} aria-hidden /> Meistgesehene Clips</h3>
      <ol>
        {(all ? list : list.slice(0, FIRST)).map((c) => (
          <li key={c[0]}>
            <button type="button" onClick={() => onPick(c)} title="Auf der Karte zeigen">
              <span className="wm-row">
                <span title={people[c[1]]?.name ?? c[1]}><Head id={c[1]} uuid={people[c[1]]?.uuid} name={people[c[1]]?.name ?? c[1]} size={22} src={32} decorative /></span>
                <span title="Aufrufe"><Eye size={14} aria-hidden /> <b>{num(c[7])}</b></span>
              </span>
              <span className="wm-clip__title">„{c[8]}“</span>
              <span className="bs-sites__when wm-row">
                <span title={c[6] ? `geschätzt, ± ${c[6]} Blöcke` : "im Clip abgelesen"}><MapPin size={13} aria-hidden /> {c[3]}, {c[4]}{c[6] ? ` ± ${c[6]}` : ""}</span>
                <span><CalendarDays size={13} aria-hidden /> {timeFmt.format(c[2] * 1000)}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      {list.length > FIRST && !all && (
        <button type="button" className="linkbtn bs-sites__all" onClick={() => setAll(true)}>
          Alle {list.length} zeigen
        </button>
      )}
    </div>
  );
}

/* ---------- Baustellen ---------- */

/** Kategorie als Blöcke (Name im Tooltip), Seite als kleines Werkzeug, Farbe als Strich darunter */
export function CatIcon({ ci, size = 18, extra }: { ci: number; size?: number; extra?: string }) {
  const c = BUILD_CATS[ci];
  const label = `${c.label}${extra ? ` · ${extra}` : ""}`;
  return (
    <span className="bs-cat" style={{ "--c": c.color } as CSSProperties} title={label} aria-label={label} role="img">
      {c.icons?.length ? c.icons.map((k) => <McIcon key={k} k={k} name={label} size={size} />) : <span className="bs-cat__q" style={{ width: size, height: size }}>?</span>}
      {c.side === "p" ? <Hammer size={11} aria-hidden className="bs-cat__side bs-side-p" /> : <Pickaxe size={11} aria-hidden className="bs-cat__side bs-side-b" />}
    </span>
  );
}

export function SiteLists({ lists, people, onPick }: { lists: [string, Site[]][]; people: People; onPick: (s: Site) => void }) {
  return (
    <>
      {lists.map(([title, items]) => (
        <div className="bs-sites" key={title}>
          <h3 className="t-3">{title}</h3>
          <ol>
            {items.map((s) => (
              <li key={`${s.dim}:${s.x}:${s.z}`}>
                <button type="button" onClick={() => onPick(s)} title="Auf der Karte zeigen">
                  <span className="wm-row">
                    {s.cat !== undefined ? <CatIcon ci={s.cat} /> : s.kind ? <b>{s.kind}</b> : null}
                    {(s.kind ? (["b", "p"] as const) : (["p", "b"] as const)).map((k, i) => (
                      <span key={k} title={k === "p" ? "gebaut" : "abgebaut"}>
                        {k === "p" ? <Hammer size={14} aria-label="gebaut" /> : <Pickaxe size={14} aria-label="abgebaut" />} {i === 0 ? <b>{num(k === "p" ? s.placed : s.broken)}</b> : num(k === "p" ? s.placed : s.broken)}
                      </span>
                    ))}
                  </span>
                  {s.blocks && s.blocks.length > 0 && (
                    <span className="bs-sites__blocks">
                      {s.blocks.map(([k, n, c]) => (
                        <span key={k} title={`${n}: ${num(c)}`}>
                          <McIcon k={k} name={n} size={18} /> {num(c)}
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="wm-heads">
                    {s.who.map(([id]) => (
                      <span key={id} title={people[id]?.name ?? id}>
                        <Head id={id} uuid={people[id]?.uuid} name={people[id]?.name ?? id} size={22} src={32} />
                      </span>
                    ))}
                  </span>
                  <span className="bs-sites__when wm-row">
                    <span><MapPin size={13} aria-hidden /> {s.x}, {s.z}</span>
                    {s.y !== undefined && <span title={s.kind ? "mittlere Höhe beim Abbau" : "mittlere Höhe beim Bauen"}><ArrowUpDown size={13} aria-hidden /> {s.y}</span>}
                    <span title={s.days ? `an ${s.days} Tagen` : undefined}><CalendarDays size={13} aria-hidden /> {s.from === s.to ? dayLabel(s.from) : `${dayLabel(s.from)}–${dayLabel(s.to)}`}</span>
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

const SIDE = { p: BUILD_CATS.flatMap((c, i) => (c.side === "p" ? [i] : [])), b: BUILD_CATS.flatMap((c, i) => (c.side === "b" ? [i] : [])) };

/**
 * Kategorien an-/abwählen, im Stil der Spielerauswahl (zu viele für Knöpfe): „Alle“, „Gebaut“, „Abgebaut“, gewählte als
 * Chips mit × (bei mehr als der Hälfte die abgewählten durchgestrichen), Suche zum Hinzufügen. `off` = abgewählt.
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
  const chip = (ci: number, struck: boolean, onX: () => void, title: string) => (
    <li key={ci}>
      <span className={`gb__chip gb__chip--split${struck ? " bs-struck" : ""}`} data-tone={struck ? "white" : "ink"}>
        <span className="gb__chip-main"><CatIcon ci={ci} extra={struck ? "ausgeblendet" : undefined} /></span>
        <button type="button" className="gb__chip-x" onClick={onX} aria-label={`${BUILD_CATS[ci].label}: ${title}`} title={title}>×</button>
      </span>
    </li>
  );
  return (
    <div className="pick bs-catpick">
      <ul className="pick__chips" aria-label="Kategorien: Auswahl">
        <li><button type="button" className="gb__chip" data-tone={off.size === 0 ? "ink" : "white"} aria-pressed={off.size === 0} onClick={() => setOff(new Set())} title="Alle Kategorien">Alle</button></li>
        <li><button type="button" className="gb__chip" data-tone={sideOnly("p") ? "ink" : "white"} aria-pressed={sideOnly("p")} onClick={() => only(SIDE.p)} title="Nur platzierte Blöcke"><Hammer size={14} aria-label="Gebaut" /></button></li>
        <li><button type="button" className="gb__chip" data-tone={sideOnly("b") ? "ink" : "white"} aria-pressed={sideOnly("b")} onClick={() => only(SIDE.b)} title="Nur abgebaute Blöcke"><Pickaxe size={14} aria-label="Abgebaut" /></button></li>
        {!sideOnly("p") && !sideOnly("b") && (showOn ? on.map((ci) => chip(ci, false, () => drop(ci), "Abwählen")) : [...off].map((ci) => chip(ci, true, () => add(ci), "Wieder zeigen")))}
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
                  <CatIcon ci={ci} /> <small>{BUILD_CATS[ci].label}</small>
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

/** Kategorien in der Ansicht (meiste zuerst) als Blöcke; ein Klick schaltet an oder ab */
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
        <li key={ci}>
          <button type="button" aria-pressed={!off.has(ci)} onClick={() => toggle(ci)}>
            <CatIcon ci={ci} extra={`${num(Math.round(amount[ci]))} Blöcke · Klick: an/aus`} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Einzelheiten zum angeklickten Feld */
export function CellPanel({ cell, x, z, span, d, people, onClose }: { cell: number; x: number; z: number; span: string; d: CellDetail | null | undefined; people: People; onClose: () => void }) {
  const max = d ? Math.max(1, ...d.who.map(([, p, b]) => p + b)) : 1;
  const dmax = d ? Math.max(1, ...d.days.map(([, p, b]) => Math.max(p, b))) : 1;
  return (
    <div className="bs-cell" aria-live="polite">
      <div className="bs-cell__head">
        <b>
          <Hammer size={15} aria-hidden /> x {x * cell}…{x * cell + cell - 1}, z {z * cell}…{z * cell + cell - 1}
        </b>
        <span>{span}</span>
        <button type="button" onClick={onClose} aria-label="Schließen" title="Schließen"><X size={16} aria-hidden /></button>
      </div>
      {d === undefined ? (
        <LoadBar label="Feld" />
      ) : !d ? (
        <p className="bs-cell__wait">Keine Daten.</p>
      ) : (
        <>
          <p className="bs-cell__figs">
            {(["p", "b"] as const).map((k) => (
              <span key={k} title={k === "p" ? "gebaut" : "abgebaut"}>
                <i className={`is-${k}`} />
                {k === "p" ? <Hammer size={14} aria-label="gebaut" /> : <Pickaxe size={14} aria-label="abgebaut" />} {num(k === "p" ? d.placed : d.broken)}
                {(k === "p" ? d.yPlaced : d.y) !== null && (
                  <small title={`mittlere Höhe beim ${k === "p" ? "Bauen" : "Abbau"}`}> <ArrowUpDown size={12} aria-hidden /> {k === "p" ? d.yPlaced : d.y}</small>
                )}
              </span>
            ))}
            {d.days.length > 0 && <span title={`an ${d.days.length} Tagen`}><CalendarDays size={14} aria-hidden /> {d.days.length}</span>}
          </p>
          <ul className="bs-cell__who">
            {d.who.slice(0, 8).map(([id, p, b]) => (
              <li key={id}>
                <PHead id={id} people={people} size={22} extra={`${num(p)} gebaut, ${num(b)} abgebaut`} />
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
                  <MomentLink href={momentHrefAt(id, a)} who={people[id]?.name ?? id}>
                    <Head id={id} uuid={people[id]?.uuid} name={people[id]?.name ?? id} size={18} src={32} decorative /> {timeFmt.format(a)}
                    {b - a >= 60_000 && <small> · {Math.round((b - a) / 60_000)} min</small>}
                  </MomentLink>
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
