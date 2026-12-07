import { VoiceDays, VoiceGroups, VoiceHours, VoicePairs, voicePeople } from "@/components/VoiceParts";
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
import "./voicechat.css";

export const metadata: Metadata = {
  title: "Voicechat",
  description: "Wer war mit wem im Voicechat? Gruppen, Paare und Zeiten aus Simple Voice Chat, gelesen aus den Stream-Aufnahmen.",
};


/**
 * Voicechat (Simple Voice Chat): Gruppen und Paare aus dem VOD-Scan des Videoprojekts (voice-summary.json, lib/voice/voiceSummary.ts).
 * Konflikte und Datenqualität stehen nur auf der versteckten Seite /vorschau/<key>/voicechat.
 */
async function Voicechat() {
  const [v, { state }] = await Promise.all([loadVoiceSummary(), loadTracker()]);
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

  return (
    <>
      <PageHead eyebrow="Community" title="Voicechat">
        <p className="lead">
          Wer war mit wem in einer Gruppe von Simple Voice Chat? Gelesen aus der Gruppenliste am Bildschirmrand in den Stream-Aufnahmen
          {first && last ? ` (${utcDmFmt.format(new Date(`${first}T12:00:00Z`))} bis ${utcDmFmt.format(new Date(`${last}T12:00:00Z`))})` : ""}. Zu sehen ist nur, was ein
          Streamer im Bild hatte, während er auf dem Server war – die echten Zeiten sind eher länger.
        </p>
        <p className="muted">
          Stand {dmTimeFmt.format(new Date(v.made))} Uhr ·{" "}
          <Link href="/ereignisse?g=voice">Alle Voicechat-Sitzungen</Link> ·{" "}
          <Link href="/zeitstrahl?ansicht=voicechat">Gruppen je Tag im Zeitstrahl</Link>
        </p>
      </PageHead>

      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig tone="white" label="Gruppenzeit" hint="Summe der Zeit aller Gruppen mit mindestens 2 erkannten Spielern; jede Gruppe zählt einmal, auch wenn sie mehrere Streamer zeigen">{hoursText(v.totals.groupHours)}</Fig>
          <Fig tone="white" label="Spieler in Gruppen">{num(players.length)}</Fig>
          <Fig tone="white" label="Größte Gruppe" hint={v.largest ? `${dmTimeFmt.format(new Date(v.largest.at))} Uhr: ${v.largest.ids.map(name).join(", ")}` : undefined} unit="Spieler">{num(v.largest?.ids.length ?? 0)}</Fig>
          <Fig tone="white" label="Am meisten im Voicechat" hint={top ? `${name(top.id)}: ${hoursText(top.hours)}` : undefined} unit={top ? hoursText(top.hours) : undefined}>{top ? name(top.id) : "–"}</Fig>
        </dl>
      </Section>

      <Section tone="paper" wrap="vc-cols">
        <div className="box" data-tone="white">
          <h2 className="t-3">Am längsten zusammen</h2>
          <p className="vc-note">Zeit in derselben Gruppe · ⇄ vergleicht beide</p>
          <ShowMore height={720} label="Paare">
            <VoicePairs
              pairs={pairs.slice(0, 60)}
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
              groups={v.groups.filter((g) => g.ids.every((id) => state.players[id])).slice(0, 30)}
              people={people}
              note={(g) => `${g.ids.map(name).join(", ")} · zwischen ${dmTimeFmt.format(new Date(g.first))} und ${dmTimeFmt.format(new Date(g.last))}`}
            />
          </ShowMore>
          {v.largest && (
            <p className="vc-note">
              Größte Gruppe ({dmTimeFmt.format(new Date(v.largest.at))} Uhr): {v.largest.ids.map(name).join(", ")}
            </p>
          )}
        </div>
      </Section>

      <Section title="Spieler" tone="white" wrap="stack">
        <p className="vc-note">
          Zeit in einer Gruppe mit mindestens einem weiteren erkannten Spieler. „Spricht“ = Anteil der Zeit mit weißem Rahmen um den Kopf (Mikro aktiv), „hört
          nicht zu“ = durchgestrichener Lautsprecher am Kopf.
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

      <section className="block" data-tone="paper">
        <div className="wrap vc-cols">
          <div className="box" data-tone="white">
            <h2 className="t-3">Je Tag</h2>
            <p className="vc-note">Tag anklicken = Zeitstrahl dieses Tages.</p>
            <ShowMore height={560} label="Tage">
              <VoiceDays days={v.days} href={(day) => `/zeitstrahl?ansicht=voicechat&tag=${day}`} />
            </ShowMore>
          </div>
          <VoiceHours hours={v.hours} />
        </div>
        <div className="wrap">
          <HowLink section="voicechat" />
        </div>
      </section>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Community" title="Voicechat" />}>
      <Voicechat />
    </Suspense>
  );
}
