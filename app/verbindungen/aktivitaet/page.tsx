import { Fragment, Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Explain } from "@/components/Explain";
import { Head } from "@/components/Head";
import { PageHead } from "@/components/PageHead";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { groupHue, type ActiveGroup } from "@/lib/community/groupActivity";
import { getGroupActivity } from "@/lib/community/groupActivityData";
import { utcDayDmFmt, utcDmFmt } from "@/lib/ui/dateFormats";
import { playerHref } from "@/lib/ui/playerHref";
import { GroupTabs } from "../GroupTabs";
import "./aktivitaet.css";

export const metadata: Metadata = { title: "Gruppen-Aktivität" };

const HEADS = 5;
const H = 40;

/** Ein Balken: Kalendertage [from, to] */
interface Slot {
  from: number;
  to: number;
  label: string;
  missing: boolean;
}

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

/** Zeitachse über den Balken: `marks` = Beschriftung an diesen Stellen */
function Axis({ slots, marks }: { slots: Slot[]; marks: Map<number, string> }) {
  return (
    <div className="ga-axis" aria-hidden>
      {[...marks].map(([i, text]) => (
        <span key={i} style={{ left: `${(i / slots.length) * 100}%` }}>
          {text}
        </span>
      ))}
    </div>
  );
}

/** Balken je Zeitabschnitt: Höhe = Anteil der Mitglieder mit Kontakt in der Gruppe */
function Bars({ group, slots, name, label }: { group: ActiveGroup; slots: Slot[]; name: (id: string) => string; label: string }) {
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
function Cells({ id, group, slots, name }: { id: string; group: ActiveGroup; slots: Slot[]; name: (id: string) => string }) {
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

async function Inner(props: PageProps<"/verbindungen/aktivitaet">) {
  await connection();
  const base = "/verbindungen/aktivitaet";
  const [sp, { state }, v] = await Promise.all([props.searchParams, loadTracker(), getGroupActivity()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const head = (id: string, size: number, decorative = false) => <Head key={id} id={id} uuid={state.players[id]?.uuid} name={name(id)} size={size} src={size * 2} decorative={decorative} />;

  const everyone = [...v.groups.flatMap((g) => g.members), ...v.loose].filter((id) => state.players[id]);
  const pick = everyone
    .map((id) => ({ id, name: name(id), uuid: state.players[id].uuid, alias: state.players[id].twitchLogin ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const player = typeof sp.spieler === "string" && everyone.includes(sp.spieler) ? sp.spieler : null;
  // Eine Gruppe steht über eines ihrer Mitglieder in der Adresse: Nummern könnten sich mit neuen Daten verschieben
  const anchor = typeof sp.gruppe === "string" ? sp.gruppe : player;
  const open = v.groups.find((g) => anchor != null && g.members.includes(anchor)) ?? null;

  const dm = (i: number) => utcDmFmt.format(utc(v.days[i]));
  const daySlots: Slot[] = v.days.map((d, i) => ({ from: i, to: i, label: utcDayDmFmt.format(utc(d)), missing: v.missing[i] }));
  const weekSlots: Slot[] = [];
  for (let a = 0; a < v.days.length; a += 7) {
    const b = Math.min(v.days.length - 1, a + 6);
    weekSlots.push({ from: a, to: b, label: `${dm(a)}–${dm(b)}${b - a < 6 ? " (läuft noch)" : ""}`, missing: v.missing.slice(a, b + 1).every(Boolean) });
  }
  const weekMarks = new Map(weekSlots.flatMap((s, i) => (i % 3 === 0 ? [[i, dm(s.from)] as const] : [])));
  const dayMarks = new Map(daySlots.flatMap((s, i) => (i % 14 === 0 ? [[i, dm(s.from)] as const] : [])));

  return (
    <>
      <PageHead eyebrow="Community" title="Gruppen-Aktivität" tone="amethyst">
        <p className="lead">
          Welche Gruppen gab es, und wann waren sie aktiv?{" "}
          <Explain>
            Die Gruppen gelten für die ganze Staffel: Spieler, die in 100 Durchläufen mit zufällig gewählten Tagen fast immer zusammen landen. Derselbe Clantag im Ingame-Chat zählt dabei mittelstark mit, bei großen Clans wie GHG schwächer. Kontakt an einem Tag heißt: ein Raid, mindestens 5 Nachrichten im Twitch-Chat des anderen oder mindestens
            15 Minuten zusammen (Voicechat, geteilter Chat, gemeinsam gestreamt, im Titel genannt). Voicechat ist nur bekannt, wenn ihn ein Stream zeigte.
          </Explain>
        </p>
      </PageHead>
      <Section tone="paper">
        <GroupTabs value="aktivitaet" player={player} />
        <div className="ga-top">
          <PlayerPickNav players={pick} value={player} base={base} label="Spieler finden" />
          <span className="ga-key">
            <svg viewBox="0 0 34 20" width={34} height={20} aria-hidden>
              <rect x={1} y={10} width={9} height={10} className="ga-bar" />
              <rect x={13} y={0} width={9} height={20} className="ga-bar" />
              <rect x={25} y={15} width={9} height={5} className="ga-bar" />
            </svg>
            Höhe = Anteil der Gruppe mit Kontakt
          </span>
        </div>
        {player && !open && (
          <p className="ga-none">
            {head(player, 24, true)} {name(player)} gehört zu keiner festen Gruppe.
          </p>
        )}
        {v.groups.length === 0 ? (
          <p>Noch keine Daten.</p>
        ) : (
          <div className="ga">
            <div className="ga-row ga-row--head">
              <span />
              <div>
                <h2>Je Woche</h2>
                <Axis slots={weekSlots} marks={weekMarks} />
              </div>
              <div>
                <h2>Je Tag</h2>
                <Axis slots={daySlots} marks={dayMarks} />
              </div>
            </div>
            {v.groups.map((g, gi) => {
              const isOpen = g === open;
              const title = g.members.slice(0, 2).map(name).join(", ");
              const tone = { "--ga-c": groupHue(gi) } as CSSProperties;
              const rest = g.members.length - Math.min(HEADS, g.members.length);
              return (
                <Fragment key={g.members[0]}>
                  <div className={isOpen ? "ga-row ga-row--open" : "ga-row"} style={tone}>
                    <Link
                      className="ga-who"
                      href={isOpen ? `${base}?spieler=` : `${base}?spieler=&gruppe=${encodeURIComponent(g.members[0])}`}
                      scroll={false}
                      prefetch={false}
                      aria-expanded={isOpen}
                      title={isOpen ? "Zuklappen" : `Mitglieder zeigen: ${g.members.map(name).join(", ")}`}
                    >
                      <span className="ga-heads">
                        {g.members.slice(0, HEADS).map((id) => head(id, 24, true))}
                        {rest > 0 && <b>+{rest}</b>}
                      </span>
                      <span className="ga-name">
                        <i aria-hidden>{isOpen ? "▾" : "▸"}</i> {title}
                      </span>
                    </Link>
                    <Bars group={g} slots={weekSlots} name={name} label={`${title}: Aktivität je Woche`} />
                    <Bars group={g} slots={daySlots} name={name} label={`${title}: Aktivität je Tag`} />
                  </div>
                  {isOpen &&
                    [...g.members, ...g.guests].map((id, i) => (
                      <div key={id} style={tone} className={`ga-row ga-row--member${id === player ? " ga-row--me" : ""}${i >= g.members.length ? " ga-row--guest" : ""}`}>
                        <Link className="ga-member" href={playerHref(id)} prefetch={false}>
                          {head(id, 20, true)} <span>{name(id)}</span>
                          {i >= g.members.length && <em title="Kein festes Mitglied, aber mindestens 3 Wochen am Stück vor allem mit dieser Gruppe in Kontakt">Gast</em>}
                        </Link>
                        <Cells id={id} group={g} slots={weekSlots} name={name} />
                        <Cells id={id} group={g} slots={daySlots} name={name} />
                      </div>
                    ))}
                </Fragment>
              );
            })}
          </div>
        )}
        {v.loose.length > 0 && (
          <div className="ga-loose">
            <h2 title="Hatten Kontakt mit anderen, landen aber in keiner Gruppe zuverlässig">Ohne feste Gruppe</h2>
            <div className="ga-heads">{v.loose.map((id) => head(id, 24))}</div>
          </div>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/verbindungen/aktivitaet">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
