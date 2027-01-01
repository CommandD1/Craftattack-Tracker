import { Fragment, Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Anchor, ArrowRight, ChartGantt, Group, Moon, Shuffle } from "lucide-react";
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
import { PrefixTag } from "@/components/PrefixTag";
import { getTeamBoard } from "@/lib/community/teamBoard";
import { currentPrefix, getPrefixHistory, isClan } from "@/lib/players/prefixHistory";
import { Axis, Bars, slotsOf } from "./GroupBars";
import { GroupDetail } from "./GroupDetail";
import { GroupChip, type ChipGroup, type ChipPlayer } from "./GroupChip";
import { StoryChart, type Pair } from "./StoryChart";
import { StoryFeed } from "./StoryFeed";
import "./gruppen.css";
import "./aktivitaet.css";

export const metadata: Metadata = {
  title: "Gruppen",
  description: "Die festen Gruppen von Craft Attack 14: wer dazugehört, wer wechselte, welche Gruppen sich fanden, und jede Gruppe im Vergleich.",
};

/** Weniger Tage mit Kontakt: zu wenig für Verlauf und Rolle */
const MIN_DAYS = 5;
/** Ab dieser Änderung (Anteil der Kontakte in der eigenen Gruppe) hat sich die Rolle deutlich geändert */
const CHANGE = 0.3;

const percent = (v: number) => `${Math.round(v * 100)} %`;

const TABS = [
  { key: "gruppen", label: "Gruppen", icon: Group, hint: "Alle Gruppen und was passiert ist" },
  { key: "verlauf", label: "Verlauf", icon: ChartGantt, hint: "Wer war wann in welcher Gruppe" },
  { key: "rollen", label: "Kern & Springer", icon: Shuffle, hint: "Wer fest dazugehört, wer springt, wer sich verändert hat" },
] as const;

async function Inner(props: PageProps<"/gruppen">) {
  await connection();
  const [sp, { state }, v] = await Promise.all([props.searchParams, loadTracker(), getGroupActivity()]);
  // Drei Reiter statt einer langen Seite: Gruppen (Karten + Ereignisse), Verlauf, Kern & Springer
  const tab = sp.ansicht === "verlauf" || sp.ansicht === "rollen" ? sp.ansicht : "gruppen";
  const base = tab === "gruppen" ? "/gruppen" : `/gruppen?ansicht=${tab}`;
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

  // Eine Gruppe steht über eines ihrer Mitglieder in der Adresse: Nummern könnten sich mit neuen Daten verschieben
  const anchor = typeof sp.gruppe === "string" ? sp.gruppe : null;
  const open = anchor == null ? -1 : v.groups.findIndex((g) => g.members.includes(anchor));
  const at = (player: string | null, group: string | null) => `/gruppen?spieler=${encodeURIComponent(player ?? "")}${group ? `&gruppe=${encodeURIComponent(group)}#gruppe` : ""}`;
  const [ph, board] = await Promise.all([
    getPrefixHistory().catch(() => null),
    open < 0
      ? null
      : getTeamBoard(
          v.groups.map((g, i) => ({ key: String(i), label: groups[i].members.slice(0, 2).map((m) => m.name).join(", "), href: at(null, g.members[0]), members: g.members })),
          String(open),
        ),
  ]);
  /** Clantags, die mindestens zwei Mitglieder zuletzt trugen */
  const tagsOf = (members: string[]) => {
    const n = new Map<string, number>();
    for (const id of members) {
      const k = ph && currentPrefix(ph, id);
      if (k && ph.styles[k] && isClan(ph.styles[k].text)) n.set(k, (n.get(k) ?? 0) + 1);
    }
    return [...n].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, 2);
  };
  const asleep = new Map(v.story.events.flatMap((e) => (e.kind === "schlaeft" ? [[e.from, e.day] as const] : [])));
  const slots = slotsOf(v.days, v.missing);

  const springer = enough.filter((p) => p.role === "springer").sort((a, b) => b.days.length - a.days.length);
  const changed = enough
    .flatMap((p) => (p.early != null && p.late != null && Math.abs(p.late - p.early) >= CHANGE ? [{ p, early: p.early, late: p.late }] : []))
    .sort((a, b) => Math.abs(b.late - b.early) - Math.abs(a.late - a.early));
  const person = (id: string) => (
    <Link href={`${base}${tab === "gruppen" ? "?" : "&"}spieler=${encodeURIComponent(id)}`} prefetch={false} scroll={false}>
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

  const feed = (group: number | null) => (
    <StoryFeed
      key={`${mine?.id ?? ""}-${group ?? ""}`}
      events={group == null ? events : events.filter((e) => ("from" in e && e.from === group) || ("to" in e && e.to === group))}
      days={utc.map((d) => utcDayDmFmt.format(d))}
      groups={groups}
      players={Object.fromEntries(events.flatMap((e) => ("player" in e ? [[e.player, chip(e.player)]] : [])))}
      player={group == null ? (mine?.id ?? null) : null}
    />
  );

  return (
    <>
      <PageHead eyebrow="Community" title="Gruppen" tone="amethyst">
        <p className="lead">
          Wer gehört zusammen, wer wechselte, welche Gruppen fanden sich?{" "}
          <Explain>
            <b>Feste Gruppen</b> gelten für die ganze Staffel: Spieler, die in 100 Durchläufen mit zufällig gewählten Tagen fast immer zusammen landen. Derselbe Clantag zählt dabei mittelstark mit.{" "}
            Jeder Spieler gehört an jedem Tag zu der Gruppe, mit der er auffällig viel zu tun hatte. Ein Wechsel zählt erst, wenn er mindestens 4 Tage mit Kontakt trägt und die Mehrheit von neun Rechnungen ihn sieht; ein einzelner Abend woanders ist
            keiner. <b>Kern</b>: in den letzten 10 Kontakttagen mindestens 60 % der Kontakte in der eigenen Gruppe. <b>Springer</b>: höchstens 30 %. Kontakt: ein Raid, mindestens 5 Nachrichten im Twitch-Chat des anderen oder mindestens 15 Minuten
            zusammen; derselbe Clantag stärkt einen Kontakt. Voicechat ist nur bekannt, wenn ihn ein Stream zeigte. Wer nicht streamt, taucht deshalb seltener auf.
          </Explain>
        </p>
      </PageHead>
      <Section tone="paper">
        <div className="gs">
          <div className="gs-top">
            <PlayerPickNav players={pick} value={mine?.id ?? null} base={base} label="Spieler verfolgen" />
            <nav className="gb__seg gs-tabs" aria-label="Ansicht">
              {TABS.map((t) => (
                <Link key={t.key} href={`/gruppen${t.key === "gruppen" ? "" : `?ansicht=${t.key}`}${mine ? `${t.key === "gruppen" ? "?" : "&"}spieler=${encodeURIComponent(mine.id)}` : ""}`} prefetch={false} scroll={false} aria-current={tab === t.key ? "true" : undefined} title={t.hint}>
                  <t.icon size={15} aria-hidden /> {t.label}
                </Link>
              ))}
            </nav>
          </div>
          {!v.days.length ? (
            <p>Noch keine Daten.</p>
          ) : (
            <>
              {tab === "gruppen" && (
                <>
              {open >= 0 && (
                <GroupDetail group={v.groups[open]} chip={groups[open]} person={chip} slots={slots.days} days={v.days} board={board} player={mine?.id ?? null} close={at(mine?.id ?? null, null)}>
                  {feed(open)}
                </GroupDetail>
              )}
              <ul className="gc" aria-label="Gruppen">
                {v.groups.map((g, i) => {
                  const known = new Map(enough.map((p) => [p.id, p]));
                  const kern = g.members.filter((id) => known.get(id)?.role === "kern");
                  const rest = g.members.filter((id) => !kern.includes(id));
                  const heads = (ids: string[], size: number) => ids.map((id) => <Head key={id} id={id} uuid={chip(id).uuid} name={chip(id).name} size={size} src={size * 2} />);
                  const sleep = asleep.get(i);
                  return (
                    <li key={g.members[0]} data-open={i === open || undefined} data-asleep={sleep != null || undefined} style={{ "--g": groups[i].color, "--ga-c": groups[i].color } as CSSProperties}>
                      <Link href={i === open ? at(mine?.id ?? null, null) : at(mine?.id ?? null, g.members[0])} prefetch={false} scroll={i !== open} aria-expanded={i === open}>
                        <span className="gc-top">
                          <b>{groups[i].members.slice(0, 2).map((m) => m.name).join(", ")}</b>
                          {sleep != null && (
                            <small title="Danach waren nie wieder 3 Mitglieder an einem Tag zusammen">
                              <Moon size={13} aria-label="Eingeschlafen" /> {dm(sleep)}
                            </small>
                          )}
                        </span>
                        <span className="gs-core">
                          {kern.length > 0 && <Anchor size={15} aria-label="Kern" />}
                          {heads(kern, 30)}
                          {heads(rest, 20)}
                        </span>
                        <Bars group={g} slots={slots.weeks} name={(id) => chip(id).name} label="Aktivität je Woche" />
                        <Axis slots={slots.weeks} days={v.days} every={4} />
                      </Link>
                      {tagsOf(g.members).length > 0 && (
                        <span className="gc-tags">
                          {tagsOf(g.members).map(([k, n]) => (
                            <Link key={k} href={`/praefixe/${k}`} prefetch={false} title={`${n} von ${g.members.length} tragen dieses Präfix`}>
                              <PrefixTag p={ph!.styles[k]} /> <span className="num">{n}</span>
                            </Link>
                          ))}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>

              <h2>{mine ? `Weg von ${chip(mine.id).name}` : "Was ist passiert?"}</h2>
              {mine && (
                <>
                  <p className="gs-path">
                    {mine.stays.map((s, i) => (
                      <Fragment key={s.from}>
                        {i > 0 && <ArrowRight size={18} aria-label="dann" />}
                        <span>
                          <Link href={s.group < 0 ? at(mine.id, null) : at(mine.id, groups[s.group].members[0].id)} scroll={false} prefetch={false} className="gs-chiplink">
                            <GroupChip g={groups[s.group]} />
                          </Link>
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
              {feed(null)}

                </>
              )}
              {tab === "verlauf" && (
                <>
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

                </>
              )}
              {tab === "rollen" && (
                <>
              <div className="gs-two">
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
              {v.loose.length > 0 && (
                <>
                  <h2 title="Hatten Kontakt mit anderen, landen aber in keiner Gruppe zuverlässig">Ohne feste Gruppe</h2>
                  <div className="ga-heads">{v.loose.filter((id) => state.players[id]).map((id) => <Head key={id} id={id} uuid={chip(id).uuid} name={chip(id).name} size={24} src={48} />)}</div>
                </>
              )}
                </>
              )}
            </>
          )}
        </div>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/gruppen">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
