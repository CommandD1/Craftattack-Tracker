import Link from "next/link";
import type { TeamBoardData, TeamRow } from "@/lib/community/teamBoard";
import { utcDayDmFmt, utcDmFmt } from "@/lib/ui/dateFormats";
import { percent } from "@/lib/ui/format";
import { PrefixTag } from "@/components/PrefixTag";

/** Name einer Gruppe: Clans mit ihrem Präfix wie im Spiel */
export function TeamLabel({ t }: { t: Pick<TeamRow, "label" | "style"> }) {
  return t.style ? <PrefixTag p={t.style} /> : <b>{t.label}</b>;
}

const date = (d: string) => new Date(`${d}T00:00:00Z`);

/** Mit wem die Mitglieder zu tun haben: untereinander und mit anderen Gruppen */
export function LinksCard({ d, links }: { d: TeamBoardData; links: NonNullable<TeamBoardData["links"]> }) {
  const max = Math.max(links.inside, links.rest, ...links.to.map((t) => t.share), 0.01);
  const bar = (v: number, own = false) => (
    <>
      <span className="tm-bar">
        <i data-other={!own || undefined} style={{ width: `${(v / max) * 100}%` }} />
      </span>
      <b className="num">{percent(v)}</b>
    </>
  );
  return (
    <div className="tm-card">
      <h3 title="Anteil an allen Verbindungen der Mitglieder: Raids, geteilter Chat, Voicechat, Titel, Nachrichten. Der Clantag selbst zählt nicht.">Mit wem unterwegs?</h3>
      <ul className="tm-links">
        <li>
          <b>untereinander</b>
          {bar(links.inside, true)}
        </li>
        {links.to.map((t) => (
          <li key={t.team}>
            <Link href={d.teams[t.team].href} prefetch={false}>
              <TeamLabel t={d.teams[t.team]} />
            </Link>
            {bar(t.share)}
          </li>
        ))}
        <li>
          <span>alle anderen</span>
          {bar(links.rest)}
        </li>
      </ul>
    </div>
  );
}

/** Wie viele Mitglieder je Tag auf dem Server waren */
export function ActivityCard({ d }: { d: TeamBoardData }) {
  const size = d.members.length;
  const n = d.days.length;
  return (
    <div className="tm-card">
      <h3>Mitglieder je Tag auf dem Server</h3>
      <svg className="tm-bars" viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" role="img" aria-label={`Am letzten Tag ${d.online[n - 1]} von ${size} Mitgliedern`}>
        {d.online.map((v, i) => (
          <g key={i}>
            <rect x={i} y={0} width={1} height={100} className="tm-hit">
              <title>{`${utcDayDmFmt.format(date(d.days[i]))}: ${v} von ${size}`}</title>
            </rect>
            {v > 0 && <rect x={i + 0.1} y={100 - (v / size) * 100} width={0.8} height={(v / size) * 100} className="tm-fill" />}
          </g>
        ))}
      </svg>
      <p className="tm-axis">
        <span>{utcDmFmt.format(date(d.days[0]))}</span>
        <span>Höhe = Anteil von {size}</span>
        <span>{utcDmFmt.format(date(d.days[n - 1]))}</span>
      </p>
    </div>
  );
}

/** Zu welcher Uhrzeit gespielt wird, verglichen mit allen Spielern */
export function HoursCard({ d }: { d: TeamBoardData }) {
  const { own, all } = d.hours;
  const max = Math.max(...own, ...all, 0.001);
  const y = (v: number) => 100 - (v / max) * 96;
  return (
    <div className="tm-card">
      <h3>Uhrzeit</h3>
      <svg className="tm-bars" viewBox="0 0 24 100" preserveAspectRatio="none" role="img" aria-label="Anteil der Spielzeit je Stunde">
        {own.map((v, h) => (
          <g key={h}>
            <rect x={h} y={0} width={1} height={100} className="tm-hit">
              <title>{`${h}–${h + 1} Uhr: ${percent(v)} der Spielzeit, alle Spieler ${percent(all[h])}`}</title>
            </rect>
            <rect x={h + 0.06} y={y(v)} width={0.88} height={100 - y(v)} className="tm-fill" />
          </g>
        ))}
        <path d={all.map((v, h) => `${h ? "L" : "M"}${h},${y(v)}H${h + 1}`).join("")} className="tm-all" />
      </svg>
      <p className="tm-axis">
        <span>0 Uhr</span>
        <span>
          <i className="tm-allkey" /> alle Spieler
        </span>
        <span>24 Uhr</span>
      </p>
    </div>
  );
}
