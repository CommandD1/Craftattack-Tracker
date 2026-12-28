import type { ActiveGroup } from "@/lib/community/groupActivity";
import { utcDayDmFmt, utcDmFmt } from "@/lib/ui/dateFormats";

const H = 40;

/** Ein Balken: Kalendertage [from, to] */
export interface Slot {
  from: number;
  to: number;
  label: string;
  missing: boolean;
}

/** Balken je Woche und je Tag */
export function slotsOf(days: string[], missing: boolean[]): { weeks: Slot[]; days: Slot[] } {
  const utc = (i: number) => new Date(`${days[i]}T00:00:00Z`);
  const weeks: Slot[] = [];
  for (let a = 0; a < days.length; a += 7) {
    const b = Math.min(days.length - 1, a + 6);
    weeks.push({ from: a, to: b, label: `${utcDmFmt.format(utc(a))}–${utcDmFmt.format(utc(b))}${b - a < 6 ? " (läuft noch)" : ""}`, missing: missing.slice(a, b + 1).every(Boolean) });
  }
  return { weeks, days: days.map((_, i) => ({ from: i, to: i, label: utcDayDmFmt.format(utc(i)), missing: missing[i] })) };
}

/** Zeitachse über den Balken: alle `every` Balken ein Datum */
export function Axis({ slots, days, every }: { slots: Slot[]; days: string[]; every: number }) {
  return (
    <div className="ga-axis" aria-hidden>
      {slots.map(
        (s, i) =>
          i % every === 0 && (
            <span key={i} style={{ left: `${(i / slots.length) * 100}%` }}>
              {utcDmFmt.format(new Date(`${days[s.from]}T00:00:00Z`))}
            </span>
          ),
      )}
    </div>
  );
}

/** Balken je Zeitabschnitt: Höhe = Anteil der Mitglieder mit Kontakt in der Gruppe */
export function Bars({ group, slots, name, label }: { group: ActiveGroup; slots: Slot[]; name: (id: string) => string; label: string }) {
  const own = new Set(group.members);
  return (
    <svg className="ga-bars" viewBox={`0 0 ${slots.length} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {slots.map((s, i) => {
        if (s.missing) return <rect key={i} x={i} y={0} width={1} height={H} className="ga-gap"><title>{`${s.label}: keine Daten`}</title></rect>;
        const active = new Set(group.pairs.slice(s.from, s.to + 1).flatMap((ps) => ps.filter(([a, b]) => own.has(a) && own.has(b)).flat()));
        const h = (active.size / group.members.length) * H;
        return (
          <g key={i} className="ga-slot">
            <rect x={i} y={0} width={1} height={H} className="ga-hit">
              <title>{active.size ? `${s.label}: ${active.size} von ${group.members.length} – ${group.members.filter((m) => active.has(m)).map(name).join(", ")}` : `${s.label}: kein Kontakt`}</title>
            </rect>
            {active.size > 0 && <rect x={i + 0.08} y={H - h} width={0.84} height={h} className="ga-bar" />}
          </g>
        );
      })}
    </svg>
  );
}

/** Kästchen eines Spielers je Zeitabschnitt: gefüllt = Kontakt mit einem Mitglied */
export function Cells({ id, group, slots, name }: { id: string; group: ActiveGroup; slots: Slot[]; name: (id: string) => string }) {
  return (
    <svg className="ga-cells" viewBox={`0 0 ${slots.length} 1`} preserveAspectRatio="none" role="img" aria-label={`Kontakte von ${name(id)}`}>
      {slots.map((s, i) => {
        const others = new Set(group.pairs.slice(s.from, s.to + 1).flatMap((ps) => ps.filter((p) => p.includes(id)).map(([a, b]) => (a === id ? b : a))));
        return (
          <rect key={i} x={i + 0.06} y={0.1} width={0.88} height={0.8} className={s.missing ? "ga-gap" : others.size ? "ga-cell ga-cell--on" : "ga-cell"}>
            <title>{s.missing ? `${s.label}: keine Daten` : others.size ? `${s.label}: mit ${[...others].map(name).join(", ")}` : `${s.label}: kein Kontakt`}</title>
          </rect>
        );
      })}
    </svg>
  );
}
