import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { utcDayDmFmt } from "@/lib/ui/dateFormats";
import { hoursText } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import type { VoiceSummary } from "@/lib/voice/voiceSummary";
import { Head } from "./Head";

/** Gemeinsame Teile der öffentlichen Seite /voicechat und der versteckten mit Datenqualität */

/** Name, Kopf und Link eines Spielers */
export function voicePeople(players: Record<string, { name: string; uuid?: string } | undefined>) {
  const name = (id: string) => players[id]?.name ?? id;
  const head = (id: string, size = 24) => <Head id={id} uuid={players[id]?.uuid ?? null} name={name(id)} size={size} />;
  const who = (id: string) => (
    <Link className="vc-who" href={playerHref(id)}>
      {head(id)} <span>{name(id)}</span>
    </Link>
  );
  return { name, head, who };
}
type People = ReturnType<typeof voicePeople>;

function BarRow({ label, hours, max, hint }: { label: ReactNode; hours: number; max: number; hint?: string }) {
  return (
    <li>
      {label}
      <span className="vc-bar" style={{ "--w": `${(hours / max) * 100}%` } as CSSProperties} />
      <span className="vc-num" title={hint}>
        {hoursText(hours)}
      </span>
    </li>
  );
}

/** Paare nach gemeinsamer Zeit; `extra` hängt etwas an jedes Paar */
export function VoicePairs({ pairs, people, extra }: { pairs: VoiceSummary["pairs"]; people: People; extra?: (a: string, b: string) => ReactNode }) {
  return (
    <ol className="vc-bars">
      {pairs.map(([a, b, hours]) => (
        <BarRow
          key={`${a}|${b}`}
          hours={hours}
          max={pairs[0][2]}
          label={
            <span className="vc-pair">
              {people.who(a)}
              <span aria-hidden="true">+</span>
              {people.who(b)}
              {extra?.(a, b)}
            </span>
          }
        />
      ))}
    </ol>
  );
}

/** Häufigste Gruppen; `note` = Zeile darunter, `extra` neben den Köpfen */
export function VoiceGroups({ groups, people, note, extra }: { groups: VoiceSummary["groups"]; people: People; note: (g: VoiceSummary["groups"][number]) => string; extra?: (g: VoiceSummary["groups"][number]) => ReactNode }) {
  return (
    <ol className="vc-groups">
      {groups.map((g) => (
        <li key={g.ids.join(",")}>
          <span className="vc-heads" title={g.ids.map(people.name).join(", ")}>
            {g.ids.map((id) => (
              <Link key={id} href={playerHref(id)}>
                {people.head(id, 28)}
              </Link>
            ))}
            {extra?.(g)}
          </span>
          <span className="vc-num">{hoursText(g.hours)}</span>
          <span className="vc-when">{note(g)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Gruppenzeit je Tag; `href` macht die Tage anklickbar */
export function VoiceDays({ days, href }: { days: VoiceSummary["days"]; href?: (day: string) => string }) {
  const max = Math.max(1, ...days.map((d) => d.groupHours));
  return (
    <ol className="vc-bars">
      {days.map((d) => {
        const text = utcDayDmFmt.format(new Date(`${d.day}T12:00:00Z`));
        return (
          <BarRow
            key={d.day}
            hours={d.groupHours}
            max={max}
            hint={`Ø ${d.avgSize.toLocaleString("de-DE")} Spieler je Gruppe, ${d.players} Spieler`}
            label={
              href ? (
                <Link href={href(d.day)} title="Diesen Tag im Zeitstrahl ansehen">
                  {text}
                </Link>
              ) : (
                <span>{text}</span>
              )
            }
          />
        );
      })}
    </ol>
  );
}

/** Karte „Je Uhrzeit“ */
export function VoiceHours({ hours }: { hours: number[] }) {
  const max = Math.max(1, ...hours);
  return (
    <div className="box" data-tone="white">
      <h2 className="t-3">Je Uhrzeit</h2>
      <div className="vc-hours" role="img" aria-label="Gruppenzeit je Stunde des Tages">
        {hours.map((x, i) => (
          <span key={i} title={`${i}–${i + 1} Uhr: ${hoursText(x)}`} style={{ "--h": `${(x / max) * 100}%` } as CSSProperties} />
        ))}
      </div>
      <div className="vc-hours-axis" aria-hidden="true">
        <span>0</span>
        <span>6</span>
        <span>12</span>
        <span>18</span>
        <span>24 Uhr</span>
      </div>
    </div>
  );
}
