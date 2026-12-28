import { Fragment, Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Anchor, ArrowRight, Shuffle } from "lucide-react";
import { Explain } from "@/components/Explain";
import { Head } from "@/components/Head";
import { PageHead } from "@/components/PageHead";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { groupHue } from "@/lib/community/groupActivity";
import { getGroupActivity } from "@/lib/community/groupActivityData";
import type { PlayerStory } from "@/lib/community/groupStory";
import { loadTracker } from "@/lib/core/data";
import { utcDayDmFmt, utcDmFmt } from "@/lib/ui/dateFormats";
import { GroupTabs } from "../GroupTabs";
import { GroupChip, type ChipGroup, type ChipPlayer } from "./GroupChip";
import { StoryChart, type Pair } from "./StoryChart";
import { StoryFeed } from "./StoryFeed";
import "./gruppen.css";

export const metadata: Metadata = { title: "Gruppen Tag für Tag" };

/** Weniger Tage mit Kontakt: zu wenig für Verlauf und Rolle */
const MIN_DAYS = 5;
/** Ab dieser Änderung (Anteil der Kontakte in der eigenen Gruppe) hat sich die Rolle deutlich geändert */
const CHANGE = 0.3;

const percent = (v: number) => `${Math.round(v * 100)} %`;

async function Inner(props: PageProps<"/verbindungen/entwicklung">) {
  await connection();
  const [sp, { state }, v] = await Promise.all([props.searchParams, loadTracker(), getGroupActivity()]);
  const base = "/verbindungen/entwicklung";
  const chip = (id: string): ChipPlayer => ({ id, name: state.players[id]?.name ?? id, uuid: state.players[id]?.uuid ?? null });
  const groups: ChipGroup[] = v.groups.map((g, i) => ({ color: groupHue(i), members: g.members.map(chip) }));
  const utc = v.days.map((d) => new Date(`${d}T00:00:00Z`));
  const dm = (i: number) => utcDmFmt.format(utc[i]);

  const known = v.story.players.filter((p) => state.players[p.id]);
  const mine = typeof sp.spieler === "string" ? (known.find((p) => p.id === sp.spieler) ?? null) : null;
  const enough = known.filter((p) => p.days.length >= MIN_DAYS || p === mine);
  // Im Verlauf kommen auch Partner mit wenigen Tagen vor: die Liste enthält alle, gezeichnet werden nur die mit genug
  const order = [...enough, ...known.filter((p) => !enough.includes(p))];
  const ix = new Map(order.map((p, i) => [p.id, i]));
  const pick = known.map((p) => ({ ...chip(p.id), uuid: state.players[p.id].uuid, alias: state.players[p.id].twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const events = v.story.events.filter((e) => !("player" in e) || state.players[e.player]);

  const groupNow = (p: PlayerStory) => p.stays.at(-1)!.group;
  const springer = enough.filter((p) => p.role === "springer").sort((a, b) => b.days.length - a.days.length);
  const changed = enough
    .flatMap((p) => (p.early != null && p.late != null && Math.abs(p.late - p.early) >= CHANGE ? [{ p, early: p.early, late: p.late }] : []))
    .sort((a, b) => Math.abs(b.late - b.early) - Math.abs(a.late - a.early));
  const person = (id: string) => (
    <Link href={`${base}?spieler=${encodeURIComponent(id)}`} prefetch={false} scroll={false}>
      <Head id={id} uuid={chip(id).uuid} name={chip(id).name} size={22} src={44} decorative /> <span>{chip(id).name}</span>
    </Link>
  );
  const mix = (p: PlayerStory) => (
    <span className="gs-mix">
      {p.mix.map((m) => (
        <i key={m.group} style={{ flexGrow: m.share, "--g": groupHue(m.group) } as CSSProperties} title={`${m.group < 0 ? "ohne Gruppe" : groups[m.group].members.slice(0, 2).map((x) => x.name).join(", ")}: ${percent(m.share)}`} />
      ))}
    </span>
  );

  return (
    <>
      <PageHead eyebrow="Community" title="Gruppen Tag für Tag" tone="amethyst">
        <p className="lead">
          Wer wechselte, wer sprang, welche Gruppen fanden sich?{" "}
          <Explain>
            Jeder Spieler gehört an jedem Tag zu der Gruppe, mit der er auffällig viel zu tun hatte. Ein Wechsel zählt erst, wenn er mindestens 4 Tage mit Kontakt trägt und die Mehrheit von neun Rechnungen ihn sieht; ein einzelner Abend woanders ist
            keiner. <b>Kern</b>: in den letzten 10 Kontakttagen mindestens 60 % der Kontakte in der eigenen Gruppe. <b>Springer</b>: höchstens 30 %. Kontakt: ein Raid, mindestens 5 Nachrichten im Twitch-Chat des anderen oder mindestens 15 Minuten
            zusammen; derselbe Clantag stärkt einen Kontakt. Voicechat ist nur bekannt, wenn ihn ein Stream zeigte. Wer nicht streamt, taucht deshalb seltener auf.
          </Explain>
        </p>
      </PageHead>
      <Section tone="paper">
        <GroupTabs value="entwicklung" player={mine?.id ?? null} />
        <div className="gs">
          <div className="gs-top">
            <PlayerPickNav players={pick} value={mine?.id ?? null} base={base} label="Spieler verfolgen" />
          </div>
          {!v.days.length ? (
            <p>Noch keine Daten.</p>
          ) : (
            <>
              <h2>{mine ? `Weg von ${chip(mine.id).name}` : "Was ist passiert?"}</h2>
              {mine && (
                <>
                  <p className="gs-path">
                    {mine.stays.map((s, i) => (
                      <Fragment key={s.from}>
                        {i > 0 && <ArrowRight size={18} aria-label="dann" />}
                        <span>
                          <GroupChip g={groups[s.group]} />
                          <small>
                            {dm(s.from)}–{dm(s.to)}
                          </small>
                        </span>
                      </Fragment>
                    ))}
                    {mine.days.length >= MIN_DAYS && mine.role !== "mitglied" && (
                      <span className="gs-role">
                        {mine.role === "kern" ? <Anchor size={16} aria-hidden /> : <Shuffle size={16} aria-hidden />} {mine.role === "kern" ? "Kern" : "Springer"}
                      </span>
                    )}
                  </p>
                  {mix(mine)}
                </>
              )}
              <StoryFeed key={mine?.id ?? ""} events={events} days={utc.map((d) => utcDayDmFmt.format(d))} groups={groups} players={Object.fromEntries(events.flatMap((e) => ("player" in e ? [[e.player, chip(e.player)]] : [])))} player={mine?.id ?? null} />

              <h2 id="verlauf">Verlauf</h2>
              <StoryChart
                key={`c-${mine?.id ?? ""}`}
                days={utc.map((_, i) => dm(i))}
                missing={v.missing}
                groups={groups}
                players={order.map((p, i) => ({
                  name: chip(p.id).name,
                  role: p.role,
                  stays: i < enough.length ? p.stays.filter((s) => s.group >= 0).map((s) => [s.group, s.from, s.to]) : [],
                  days: i < enough.length ? p.days.map(([d, g, partners]) => [d, g, partners.flatMap((q) => ix.get(q) ?? [])]) : [],
                }))}
                pairs={events.flatMap((e): Pair[] => (e.kind === "zusammen" ? [[e.from, e.to, e.day, e.until]] : []))}
                selected={mine ? ix.get(mine.id)! : null}
              />

              <h2>Kern und Springer</h2>
              <ul className="gs-cards">
                {groups.map((g, i) => {
                  const members = enough.filter((p) => groupNow(p) === i).sort((a, b) => b.own - a.own);
                  const kern = members.filter((p) => p.role === "kern");
                  const rest = members.filter((p) => p.role === "mitglied");
                  if (!kern.length && !rest.length) return null;
                  const heads = (list: PlayerStory[], size: number) => list.map((p) => <Head key={p.id} id={p.id} uuid={chip(p.id).uuid} name={`${chip(p.id).name}: ${percent(p.own)} der Kontakte in der eigenen Gruppe`} size={size} src={size * 2} />);
                  return (
                    <li key={g.members[0].id}>
                      <GroupChip g={g} />
                      {kern.length > 0 && (
                        <span className="gs-core">
                          <Anchor size={16} aria-label="Kern" /> {heads(kern, 34)}
                        </span>
                      )}
                      {rest.length > 0 && <span className="gs-core gs-core--rest">{heads(rest, 22)}</span>}
                    </li>
                  );
                })}
              </ul>
              <div className="gs-two" style={{ marginTop: 28 }}>
                <div>
                  <h3>
                    <Shuffle size={16} aria-hidden /> Springer: mit welchen Gruppen
                  </h3>
                  <ul className="gs-list">
                    {springer.slice(0, 15).map((p) => (
                      <li key={p.id}>
                        {person(p.id)}
                        {mix(p)}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 title={`Anteil der Kontakte in der eigenen Gruppe: erste 10 gegen letzte 10 Tage mit Kontakt`}>Wer hat sich verändert?</h3>
                  <ul className="gs-list">
                    {changed.slice(0, 15).map(({ p, early, late }) => (
                      <li key={p.id}>
                        {person(p.id)}
                        <span className="gs-change" title={`Kontakte in der eigenen Gruppe: am Anfang ${percent(early)}, zuletzt ${percent(late)}`}>
                          <span className="num">{percent(early)}</span>
                          <span className="gs-track">
                            <i data-down={late < early || undefined} style={{ left: `${Math.min(early, late) * 100}%`, width: `${Math.abs(late - early) * 100}%` }} />
                            <b style={{ left: `${late * 100}%` }} />
                          </span>
                          <b className="num">{percent(late)}</b>
                          {late > early ? <Anchor size={16} aria-label="mehr Kern" /> : <Shuffle size={16} aria-label="mehr Springer" />}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/verbindungen/entwicklung">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
