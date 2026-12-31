"use client";

import { LoadBar } from "@/components/LoadBar";
import Link from "next/link";
import { CalendarDays, Footprints, Gauge, Repeat, Users, X } from "lucide-react";
import { momentHrefAt } from "@/lib/media/momentHref";
import { dMonTimeFmt, dayDmFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import { Head } from "@/components/Head";
import { MomentLink } from "@/components/MomentLink";
import type { SectionDetail } from "@/lib/preview/trails";

export type People = Record<string, { name: string; uuid: string | null }>;

const dayLabel = (d: string) => dayDmFmt.format(new Date(`${d}T12:00:00Z`));

/** Einzelheiten zum angeklickten Abschnitt (wie das Feld der Baustellen auf der Weltkarte) */
export function SectionPanel({ d, people, nether, onClose }: { d: SectionDetail | null | undefined; people: People; nether: boolean; onClose: () => void }) {
  const name = (id: string) => people[id]?.name ?? id;
  const max = d ? Math.max(1, ...d.who.map(([, n]) => n)) : 1;
  const dmax = d ? Math.max(1, ...d.days.map(([, n]) => n)) : 1;
  return (
    <div className="bs-cell tp-sec" aria-live="polite">
      <div className="bs-cell__head">
        <b>
          <Footprints size={15} aria-hidden /> Abschnitt{nether ? " im Nether" : ""}
          {d && <small> · {num(d.len)} Blöcke</small>}
        </b>
        <button type="button" onClick={onClose} aria-label="Schließen" title="Schließen">
          <X size={16} aria-hidden />
        </button>
      </div>
      {d === undefined ? (
        <LoadBar label="Abschnitt" />
      ) : !d || !d.passes ? (
        <p className="bs-cell__wait">Keine Durchgänge gefunden.</p>
      ) : (
        <>
          <p className="bs-cell__figs">
            <span title="verschiedene Spieler" className="is-main">
              <Users size={14} aria-hidden /> {d.players}
            </span>
            <span title="Durchgänge (zusammenhängend entlang des Abschnitts)">
              <Repeat size={14} aria-hidden /> {num(d.passes)}
            </span>
            <span title={`an ${d.days.length} Tagen`}>
              <CalendarDays size={14} aria-hidden /> {d.days.length}
            </span>
            {d.speed !== null && (
              <span title="Tempo (Median) – zu Fuß bis etwa 5,6, Pferd oder Boot schneller">
                <Gauge size={14} aria-hidden /> {d.speed.toLocaleString("de-DE")} Blöcke/s
              </span>
            )}
          </p>
          <ul className="bs-cell__who">
            {d.who.slice(0, 10).map(([id, n]) => (
              <li key={id}>
                <Link href={playerHref(id)} className="tp-sec__who" prefetch={false}>
                  <Head id={id} uuid={people[id]?.uuid} name={name(id)} size={20} src={32} decorative /> {name(id)}
                </Link>
                <span className="bs-cell__bar">
                  <i className="is-p" style={{ width: `${(n / max) * 100}%` }} />
                </span>
                <span>{n}×</span>
              </li>
            ))}
          </ul>
          {d.who.length > 10 && <p className="bs-cell__wait">und {d.who.length - 10} weitere</p>}
          {d.days.length > 1 && (
            <svg className="bs-cell__days" viewBox={`0 0 ${d.days.length * 10} 40`} preserveAspectRatio="none" role="img" aria-label="Durchgänge je Tag">
              {d.days.map(([day, n], i) => (
                <g key={day}>
                  <title>{`${dayLabel(day)}: ${n}×`}</title>
                  <rect x={i * 10} y={0} width={10} height={40} fill="transparent" />
                  <rect className="is-p" x={i * 10 + 2} y={40 - (n / dmax) * 40} width={6} height={(n / dmax) * 40} />
                </g>
              ))}
            </svg>
          )}
          <ul className="bs-cell__vods" aria-label="Aufzeichnungen">
            {d.visits.map(([id, a, b]) => (
              <li key={`${id}-${a}`}>
                <MomentLink href={momentHrefAt(id, a)} who={name(id)}>
                  <Head id={id} uuid={people[id]?.uuid} name={name(id)} size={18} src={32} decorative /> {dMonTimeFmt.format(a)}
                  {b - a >= 60_000 && <small> · {Math.round((b - a) / 60_000)} min</small>}
                </MomentLink>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
