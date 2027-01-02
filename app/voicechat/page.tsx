import { Head } from "@/components/Head";
import { VoiceDays, VoiceGroups, VoiceHours, VoicePairs, voicePeople } from "@/components/VoiceParts";
import { CalendarClock, Mic, UserRound, UsersRound, VolumeX } from "lucide-react";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { dmTimeFmt, utcDmFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { ShowMore } from "@/components/ShowMore";
import { HowLink } from "@/components/HowLink";
import { loadTracker } from "@/lib/core/data";
import { num, hoursText } from "@/lib/ui/format";
import { compareHref } from "@/lib/ui/compareHref";
import { loadVoiceSummary } from "@/lib/voice/voiceSummary";
import { getVoicePlayerTimes, getVoiceProfile } from "@/lib/voice/voiceChat";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { PlayerMemory } from "@/components/PlayerMemory";
import { duration } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import { berlinDay } from "@/lib/core/berlin";
import "./voicechat.css";
import { pageTab, PageTabs, tabHref } from "@/components/PageTabs";

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "numeric" });

const TABS = [
  { key: "gruppen", label: "Gruppen", icon: UsersRound, hint: "Wer am längsten und häufigsten zusammen in einer Gruppe war", anchors: ["paare"] },
  { key: "spieler", label: "Spieler", icon: UserRound, hint: "Zeit, Redeanteil und häufigste Partner je Spieler", anchors: ["spieler"] },
  { key: "zeiten", label: "Zeiten", icon: CalendarClock, hint: "Je Tag und Uhrzeit" },
] as const;

export const metadata: Metadata = {
  title: "Voicechat",
  description: "Wer war mit wem im Voicechat? Gruppen, Paare und Zeiten aus Simple Voice Chat, gelesen aus den Stream-Aufnahmen.",
};


/**
 * Voicechat (Simple Voice Chat): Gruppen und Paare aus dem VOD-Scan des Videoprojekts (voice-summary.json, lib/voice/voiceSummary.ts).
 * Konflikte und Datenqualität stehen nur auf der versteckten Seite /vorschau/<key>/voicechat.
 */
async function Voicechat({ searchParams }: { searchParams: PageProps<"/voicechat">["searchParams"] }) {
  const [v, { state }, sp] = await Promise.all([loadVoiceSummary(), loadTracker(), searchParams]);
  if (!v)
    return (
      <Section>
        <h1 className="t-1">Voicechat</h1>
        <p>Noch keine Auswertung vorhanden.</p>
      </Section>
    );
  const people = voicePeople(state.players);
  const { name, head, who } = people;
  const pairs = v.pairs.filter(([a, b]) => state.players[a] && state.players[b]);
  const players = v.players.filter((p) => p.hours > 0 && state.players[p.id]);
  const first = v.days[0]?.day, last = v.days.at(-1)?.day;
  const top = players[0];
  // Ein Spieler gewählt (?spieler=…): nur seine Paare, Gruppen und Zeiten, dazu die Zahlen der Spielerseite
  const sel = typeof sp.spieler === "string" && players.some((p) => p.id === sp.spieler) ? sp.spieler : null;
  const [prof, times] = sel ? await Promise.all([getVoiceProfile(sel), getVoicePlayerTimes(sel)]) : [null, null];
  // Die Übersicht kennt nur die längsten Paare: für einen Spieler alle seine Mitspieler (wie auf der Spielerseite)
  const myPairs: typeof pairs = sel && prof ? prof.partners.filter(([o]) => state.players[o]).map(([o, sec]) => [sel, o, sec / 3600]) : pairs;
  const myGroups = v.groups.filter((g) => g.ids.every((id) => state.players[id]) && (!sel || g.ids.includes(sel)));
  const pick = [...players].sort((a, b) => name(a.id).localeCompare(name(b.id), "de")).map((p) => ({ id: p.id, name: name(p.id), uuid: state.players[p.id]?.uuid }));

  // Mit gewähltem Spieler gibt es keinen Vergleich aller
  const tabs = sel ? TABS.filter((t) => t.key !== "spieler") : TABS;
  const tab = pageTab<(typeof TABS)[number]["key"]>(tabs, sp.ansicht);

  return (
    <>
      <PageHead eyebrow="Community" title="Voicechat">
        <p className="lead">
          Wer war mit wem in einer Gruppe von Simple Voice Chat?{" "}
          <Explain label="Woher die Daten kommen">
            Gelesen aus der Gruppenliste am Bildschirmrand in den Stream-Aufnahmen
            {first && last ? ` (${utcDmFmt.format(new Date(`${first}T12:00:00Z`))} bis ${utcDmFmt.format(new Date(`${last}T12:00:00Z`))})` : ""}. Zu sehen ist nur, was
            ein Streamer im Bild hatte, während er auf dem Server war – die echten Zeiten sind eher länger.
          </Explain>
        </p>
        <p className="muted">
          Stand {dmTimeFmt.format(new Date(v.made))} Uhr ·{" "}
          <Link href="/ereignisse?g=voice">Alle Voicechat-Sitzungen</Link> ·{" "}
          <Link href="/zeitstrahl?ansicht=voicechat">Gruppen je Tag im Zeitstrahl</Link> ·{" "}
          <Link href="/treffpunkt">Als Animation im Treffpunkt</Link>
        </p>
      </PageHead>

      <Section tone="ink" tight>
        <PlayerMemory value={sel} known={pick.map((p) => p.id)} />
        <div className="pick-row">
          <PlayerPickNav players={pick} value={sel} base={tabHref("/voicechat", TABS, tab === "spieler" ? "gruppen" : tab)} label="Spieler" />
          {sel && (
            <p className="pick-row__links">
              <Link href={playerHref(sel)}>Spielerseite</Link> · <Link href={`/ereignisse?g=voice&spieler=${encodeURIComponent(sel)}`}>Alle Sitzungen</Link> ·{" "}
              <Link href={`/zeitstrahl?ansicht=voicechat&spieler=${encodeURIComponent(sel)}`}>Zeitstrahl</Link>
            </p>
          )}
        </div>
        {sel && prof ? (
          <dl className="grid st-figs">
            <Fig tone="white" label="Zeit im Voicechat" href={`/zeitstrahl?ansicht=voicechat&spieler=${encodeURIComponent(sel)}`} hint={`In einer Gruppe mit mindestens einem weiteren Spieler${prof.days ? `, an ${num(prof.days)} Tagen` : ""}`}>{duration(Math.round(prof.hours * 3600))}</Fig>
            <Fig tone="white" label="Sitzungen" href={`/ereignisse?g=voice&spieler=${encodeURIComponent(sel)}`} hint={prof.longest ? `Längste: ${duration(prof.longest.seconds)} am ${shortDate(prof.longest.at)}` : "ab 10 Minuten"}>{num(prof.sessions)}</Fig>
            <Fig tone="white" label="Mitspieler" href="#paare" hint="Ab 10 Minuten zusammen">{num(prof.partners.filter(([, x]) => x >= 600).length)}</Fig>
            <Fig tone="white" label="Spricht" href={`${playerHref(sel)}?teil=community#voice-h`} hint={prof.deaf ? `Anteil der Zeit in Gruppen · hört ${prof.deaf} % nicht zu` : "Anteil der Zeit in Gruppen"}>{prof.talk == null ? "–" : `${prof.talk} %`}</Fig>
          </dl>
        ) : (
        <dl className="grid st-figs">
          <Fig tone="white" label="Gruppenzeit" href="/zeitstrahl?ansicht=voicechat" hint="Summe der Zeit aller Gruppen mit mindestens 2 erkannten Spielern; jede Gruppe zählt einmal, auch wenn sie mehrere Streamer zeigen">{hoursText(v.totals.groupHours)}</Fig>
          <Fig tone="white" label="Spieler in Gruppen" href="#spieler">{num(players.length)}</Fig>
          <Fig tone="white" label="Größte Gruppe" href={v.largest ? `/zeitstrahl?ansicht=voicechat&tag=${berlinDay(Date.parse(v.largest.at))}&spieler=${v.largest.ids.map(encodeURIComponent).join(",")}` : undefined} hint={v.largest ? `${dmTimeFmt.format(new Date(v.largest.at))} Uhr: ${v.largest.ids.map(name).join(", ")}` : undefined} unit="Spieler">{num(v.largest?.ids.length ?? 0)}</Fig>
          <Fig tone="white" label="Am meisten im Voicechat" href={top ? `/voicechat?spieler=${encodeURIComponent(top.id)}` : undefined} hint={top ? `${name(top.id)}: ${hoursText(top.hours)}` : undefined} unit={top ? hoursText(top.hours) : undefined}>{top ? name(top.id) : "–"}</Fig>
        </dl>
        )}
        <div style={{ marginTop: 20 }}>
          <PageTabs path="/voicechat" tabs={tabs} value={tab} keep={{ spieler: sel }} />
        </div>
      </Section>

      {tab === "gruppen" && (
      <Section tone="paper" wrap="vc-cols" anchor="paare">
        <div className="box" data-tone="white">
          <h2 className="t-3">{sel ? `Am längsten mit ${name(sel)}` : "Am längsten zusammen"}</h2>
          <p className="vc-note">Zeit in derselben Gruppe · ⇄ vergleicht beide</p>
          <ShowMore height={720} label="Paare">
            <VoicePairs
              pairs={myPairs.slice(0, 60)}
              people={people}
              extra={(a, b) => (
                <Link className="vc-cmp" href={compareHref(a, b)} title={`${name(a)} und ${name(b)} vergleichen`} aria-label={`${name(a)} und ${name(b)} vergleichen`}>
                  ⇄
                </Link>
              )}
            />
          </ShowMore>
        </div>
        <div className="box" data-tone="white">
          <h2 className="t-3">Häufigste Gruppen</h2>
          <p className="vc-note">Genau diese Spieler zusammen in einer Gruppe.</p>
          <ShowMore height={720} label="Gruppen">
            <VoiceGroups
              groups={myGroups.slice(0, 30)}
              people={people}
              note={(g) => `${g.ids.map(name).join(", ")} · zwischen ${dmTimeFmt.format(new Date(g.first))} und ${dmTimeFmt.format(new Date(g.last))}`}
            />
          </ShowMore>
          {sel && myGroups.length === 0 && <p className="vc-note">Keine wiederkehrende Gruppe mit {name(sel)}.</p>}
          {!sel && v.largest && (
            <p className="vc-note">
              Größte Gruppe, {dmTimeFmt.format(new Date(v.largest.at))} Uhr{" "}
              <span className="head-row">
                {v.largest.ids.map((id) => (
                  <Link key={id} href={playerHref(id)} title={name(id)}>
                    <Head id={id} uuid={state.players[id]?.uuid} name={name(id)} size={24} />
                  </Link>
                ))}
              </span>
            </p>
          )}
        </div>
      </Section>

      )}

      {tab === "spieler" && (
      <Section title="Spieler" id="spieler" tone="white" wrap="stack">
        <p className="vc-note">
          <span title="Anteil der Zeit mit weißem Rahmen um den Kopf (Mikro aktiv)">
            <Mic size={16} aria-hidden /> spricht
          </span>{" "}
          ·{" "}
          <span title="Durchgestrichener Lautsprecher am Kopf">
            <VolumeX size={16} aria-hidden /> hört nicht zu
          </span>{" "}
          <Explain label="Was gezählt wird">Zeit in einer Gruppe mit mindestens einem weiteren erkannten Spieler.</Explain>
        </p>
        <ShowMore height={900} label="Spieler">
          <div className="vc-scroll">
            <table className="vc-table">
              <thead>
                <tr>
                  <th scope="col">Spieler</th>
                  <th scope="col" className="vc-num">
                    Zeit
                  </th>
                  <th scope="col" className="vc-num">
                    Spricht
                  </th>
                  <th scope="col" className="vc-num">
                    Hört nicht zu
                  </th>
                  <th scope="col">Meist mit</th>
                  <th scope="col">
                    <span className="sr-only">Zeitstrahl</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {players.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">{who(p.id)}</th>
                    <td className="vc-num">{hoursText(p.hours)}</td>
                    <td className="vc-num">{p.talk == null ? "–" : `${p.talk} %`}</td>
                    <td className="vc-num">{p.deaf == null ? "–" : `${p.deaf} %`}</td>
                    <td>
                      <span className="vc-heads">
                        {p.partners
                          .filter(([q]) => state.players[q])
                          .map(([q, hrs]) => (
                            <Link key={q} href={compareHref(p.id, q)} title={`${name(p.id)} und ${name(q)}: ${hoursText(hrs)} – vergleichen`}>
                              {head(q)}
                            </Link>
                          ))}
                      </span>
                    </td>
                    <td>
                      <Link href={`/zeitstrahl?ansicht=voicechat&spieler=${encodeURIComponent(p.id)}`} title={`${name(p.id)} im Zeitstrahl`}>
                        Zeitstrahl
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ShowMore>
      </Section>
      )}

      {tab === "zeiten" && (
      <section className="block" data-tone="paper">
        <div className="wrap vc-cols">
          <div className="box" data-tone="white">
            <h2 className="t-3">{sel ? `${name(sel)} je Tag` : "Je Tag"}</h2>
            <p className="vc-note">Tag anklicken = Zeitstrahl dieses Tages.</p>
            <ShowMore height={560} label="Tage">
              <VoiceDays
                days={times ? times.days : v.days}
                href={(day) => `/zeitstrahl?ansicht=voicechat&tag=${day}${sel ? `&spieler=${encodeURIComponent(sel)}` : ""}`}
              />
            </ShowMore>
          </div>
          <VoiceHours hours={times ? times.hours : v.hours} />
        </div>
      </section>
      )}
      <Section tone="paper" tight>
        <HowLink section="voicechat" />
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/voicechat">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Community" title="Voicechat" />}>
      <Voicechat searchParams={props.searchParams} />
    </Suspense>
  );
}
