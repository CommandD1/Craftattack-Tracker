"use client";

import type { BuildWhat } from "./layers";
import type { CSSProperties } from "react";
import { Play } from "lucide-react";
import { momentHrefAt } from "@/lib/media/momentHref";
import { dayDmFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { McIcon } from "@/components/McIcon";
import { MINE, RESOURCE } from "@/lib/preview/buildSitesShared";
import type { CellDetail } from "@/lib/preview/buildSites";
import type { Site } from "@/lib/world/buildLayer";

/** Ebene „Baustellen“ der Weltkarte: angeklicktes Feld, Listen der größten Baustellen/Abbaugebiete/Fundorte, Legende */
const timeFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayLabel = (d: string) => dayDmFmt.format(Date.parse(`${d}T12:00:00Z`));

export function SiteLists({ what, lists, names, onPick }: { what: BuildWhat; lists: [string, Site[]][]; names: Record<string, string>; onPick: (s: Site) => void }) {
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
                  ) : what === "b" ? (
                    <span>
                      <b>{num(s.broken)}</b> abgebaut · {num(s.placed)} gebaut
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
                    x {s.x}, z {s.z}{s.y !== undefined ? `, Höhe ${s.y}${s.kind || what !== "p" ? " beim Abbau" : " beim Bauen"}` : ""}{s.days ? ` · an ${s.days} ${s.days === 1 ? "Tag" : "Tagen"}` : ""} · {s.from === s.to ? dayLabel(s.from) : `${dayLabel(s.from)}–${dayLabel(s.to)}`}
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

export function ResourceLegend({ kinds }: { kinds: number[] }) {
  return (
    <ul className="bs-legend" aria-label="Ressourcen">
      {kinds.map((k) => (
        <li key={k} style={{ "--c": `hsl(${RESOURCE[k].hue} 85% 55%)` } as CSSProperties}>
          {RESOURCE[k].label}
        </li>
      ))}
      <li style={{ "--c": "hsl(0 0% 55%)" } as CSSProperties}>unbekannt</li>
    </ul>
  );
}

/** Einzelheiten zum angeklickten Feld */
export function CellPanel({ what, cell, x, z, dim, span, d, names, onClose }: { what: BuildWhat; cell: number; x: number; z: number; dim: string; span: string; d: CellDetail | null | undefined; names: Record<string, string>; onClose: () => void }) {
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
            {(what === "p" ? (["p", "b"] as const) : (["b", "p"] as const)).map((k) => (
              <span key={k} className={k === (what === "p" ? "p" : "b") ? "is-main" : undefined}>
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
          {what !== "p" && d.blocks.length > 0 && (
            <p className="bs-sites__blocks" title={`Abgebaute Blockarten im Gebiet ${MINE} × ${MINE} (aus den Top 10 der Spieler, ganze Staffel)`}>
              {d.blocks.map(([k, n, c]) => (
                <span key={k} title={`${n}: ${num(c)}`}>
                  <McIcon k={k} name={n} size={18} /> {num(c)}
                </span>
              ))}
            </p>
          )}
        </>
      )}
    </div>
  );
}
