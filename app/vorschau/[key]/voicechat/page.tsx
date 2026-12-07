import { VoiceDays, VoiceGroups, VoiceHours, VoicePairs, voicePeople } from "@/components/VoiceParts";
import { playerHref } from "@/lib/ui/playerHref";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { dmTimeFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { num, hoursText } from "@/lib/ui/format";
import { previewGate } from "@/lib/preview/preview";
import { loadOverlays, loadVoiceSummary } from "@/lib/voice/voiceSummary";
import "@/app/voicechat/voicechat.css";
import "./voicechat.css";

export const metadata: Metadata = { title: "Voicechat" };

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "–");

async function Inner(props: PageProps<"/vorschau/[key]/voicechat">) {
  const root = await previewGate(props.params);
  const [v, { state }, ov] = await Promise.all([loadVoiceSummary(), loadTracker(), loadOverlays()]);
  if (!v) return <p className="wrap">Noch keine Auswertung vom Scan.</p>;
  const people = voicePeople(state.players);
  const { name, head, who } = people;
  const players = v.players.filter((p) => p.hours > 0);
  const t = v.totals;

  return (
    <>
      <PageHead eyebrow={<>Vorschau · Rückblick-Video · <Link href={`${root}/gesichter`}>Gesichter zuordnen</Link> · <Link href={`${root}/voicechat/zeitstrahl`}>Zeitstrahl je Tag</Link></>} title="Voicechat">
        <p>
          Wer war mit wem in einer Voicechat-Gruppe? Gelesen aus den Kopf-Listen von Simple Voice Chat in den VODs, ein Bild alle 10 Sekunden, nur solange der
          Streamer auf dem Server war und nicht AFK. Eine Gruppe, die mehrere Streamer gleichzeitig zeigen, zählt nur einmal. Köpfe ohne passenden Skin sind über
          die Reihenfolge der Liste bei anderen Streamern und davor/danach gefolgert.
        </p>
        <p className="vc-status">
          Vorläufig: Scan bei {pct(v.scan.done, v.scan.total)} ({num(v.scan.done)} von {num(v.scan.total)} Bildern)
          {v.scan.reached && <> · VODs gelesen bis {dmTimeFmt.format(new Date(v.scan.reached))} Uhr, dazu 13.–14.11.</>} · Stand {dmTimeFmt.format(new Date(v.made))} Uhr
        </p>
      </PageHead>

      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig tone="white" label="Gruppenzeit" hint="Summe der Zeit aller Gruppen mit mindestens 2 bekannten Spielern">{hoursText(t.groupHours)}</Fig>
          <Fig tone="white" label="Gruppen" hint="Verschiedene Zusammensetzungen">{num(t.groups)}</Fig>
          <Fig tone="white" label="Köpfe bestimmt" hint={`${num(t.known)} erkannt, ${num(t.inferred)} gefolgert, ${num(t.open)} offen`} unit={`${pct(t.inferred, t.heads)} gefolgert`}>{pct(t.known + t.inferred, t.heads)}</Fig>
          <Fig tone="white" label="Größte Gruppe" hint={v.largest ? `${dmTimeFmt.format(new Date(v.largest.at))} Uhr` : undefined} unit="Spieler">{num(v.largest?.ids.length ?? 0)}</Fig>
        </dl>
      </Section>

      <Section tone="paper" wrap="vc-cols">
        <div className="box" data-tone="white">
          <h2 className="t-3">Am längsten zusammen</h2>
          <VoicePairs pairs={v.pairs.slice(0, 25)} people={people} />
        </div>
        <div className="box" data-tone="white">
          <h2 className="t-3">Häufigste Gruppen</h2>
          <p className="vc-note">Gleiche bekannte Spieler zusammen; „+3?“ = so viele Köpfe dieser Liste sind noch unbekannt.</p>
          <VoiceGroups
            groups={v.groups.slice(0, 20)}
            people={people}
            note={(g) => `gesehen ${dmTimeFmt.format(new Date(g.first))} bis ${dmTimeFmt.format(new Date(g.last))}`}
            extra={(g) => g.open > 0 && <span className="vc-open" title="Unbekannte Köpfe in der Liste">+{g.open}?</span>}
          />
          {v.largest && (
            <p className="vc-note">
              Größte Gruppe ({dmTimeFmt.format(new Date(v.largest.at))} Uhr): {v.largest.ids.map(name).join(", ")}
            </p>
          )}
        </div>
      </Section>

      <Section title="Spieler" tone="white" wrap="stack">
        <p className="vc-note">
          Zeit in einer Gruppe mit mindestens einem weiteren bekannten Spieler. „Spricht“ = Anteil der Bilder mit weißem Rahmen um den Kopf, „hört nicht zu“ =
          durchgestrichener Lautsprecher am Kopf. „Stumm“ und „In Gruppe“ nur aus dem eigenen Stream.
        </p>
        <div className="vc-scroll">
          <table className="vc-table">
            <thead>
              <tr>
                <th scope="col">Spieler</th>
                <th scope="col" className="vc-num">Zeit</th>
                <th scope="col" className="vc-num">Spricht</th>
                <th scope="col" className="vc-num">Hört nicht zu</th>
                <th scope="col" className="vc-num" title="Eigenes Mikro stumm (Symbol unten links im eigenen Stream)">Stumm</th>
                <th scope="col" className="vc-num" title="Anteil der eigenen Stream-Bilder mit Gruppenliste">In Gruppe</th>
                <th scope="col">Meist mit</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.id}>
                  <th scope="row">{who(p.id)}</th>
                  <td className="vc-num">{hoursText(p.hours)}</td>
                  <td className="vc-num">{p.talk == null ? "–" : `${p.talk} %`}</td>
                  <td className="vc-num">{p.deaf == null ? "–" : `${p.deaf} %`}</td>
                  <td className="vc-num">{p.muted == null ? "–" : `${p.muted} %`}</td>
                  <td className="vc-num">{p.groupShare == null ? "–" : `${p.groupShare} %`}</td>
                  <td>
                    <span className="vc-heads">
                      {p.partners.map(([q, hrs]) => (
                        <Link key={q} href={playerHref(q)} title={`${name(q)}: ${hoursText(hrs)}`}>
                          {head(q)}
                        </Link>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section tone="paper" wrap="vc-cols">
        <div className="box" data-tone="white">
          <h2 className="t-3">Je Tag</h2>
          <VoiceDays days={v.days} />
        </div>
        <VoiceHours hours={v.hours} />
      </Section>

      <Section title="Datenqualität je Streamer" tone="white" wrap="stack">
        <p className="vc-note">Köpfe in den Listen aus dem jeweiligen Stream: erkannt (Skin), gefolgert (Reihenfolge), offen.</p>
        <ol className="vc-quality">
          {v.quality.map((q) => (
            <li key={q.id}>
              {who(q.id)}
              <span className="vc-stack" title={`${num(q.known)} erkannt, ${num(q.inferred)} gefolgert, ${num(q.open)} offen · ${num(q.withGroup)} von ${num(q.frames)} Bildern mit Gruppe`}>
                <i data-k="known" style={{ flexGrow: q.known }} />
                <i data-k="inferred" style={{ flexGrow: q.inferred }} />
                <i data-k="open" style={{ flexGrow: q.open }} />
              </span>
              <span className="vc-num">{pct(q.known + q.inferred, q.heads)}</span>
            </li>
          ))}
        </ol>
      </Section>
      {ov && (
        <Section title="Einblendungen über dem HUD" tone="paper" wrap="stack">
          <p className="vc-note">
            Je Streamer das Mittel aus ~24 Bildern über alle VODs (links) und rechts magenta die Bereiche, die sich kaum ändern: Banner, Logos, Rahmen,
            Chat-Kästen, aber auch das Minecraft-HUD und oft gehaltene Gegenstände. Umrandet die Stellen, die der Scan liest: grün Kopfliste, türkis
            Stumm-Symbol, gelb Chat, weiß Hotbar. Liegt eine feste Fläche auf einer dieser Stellen, ist dort vermutlich etwas eingeblendet. Verdeckte Plätze
            der Kopfliste bleiben „unbekannt“ und werden über die Reihenfolge bei den anderen Streamern gefolgert.
          </p>
          <ol className="vc-ov">
            {Object.entries(ov)
              .sort((a, b) => (b[1].overlays.filter((o) => o.covers.length).length - a[1].overlays.filter((o) => o.covers.length).length) || a[0].localeCompare(b[0]))
              .map(([id, o]) => {
                const covered = [...new Set(o.overlays.flatMap((x) => x.covers))];
                return (
                  <li key={id} className="box" data-tone="white">
                    <div className="vc-ov-head">
                      {who(id)}
                      <span className="vc-note">
                        {covered.length ? `Mögliche Einblendung über: ${covered.map((c) => PART[c] ?? c).join(", ")}` : "Nichts über den gelesenen Stellen"}
                        {!o.layout && " · keine Kopfliste gefunden"}
                      </span>
                    </div>
                    <img src={`${root}/voicechat/bild/${id}.png`} alt={`Overlay-Karte ${name(id)}`} loading="lazy" className="vc-ov-img" />
                    <p className="vc-note">
                      Fest in der Kopfliste {o.shares.liste ?? "–"} % · am Stumm-Symbol {o.shares.symbol ?? "–"} % · im Chat {o.shares.chat ?? "–"} %
                    </p>
                  </li>
                );
              })}
          </ol>
        </Section>
      )}
    </>
  );
}

const PART: Record<string, string> = { liste: "Kopfliste", symbol: "Stumm-Symbol", chat: "Chat" };

export default function Page(props: PageProps<"/vorschau/[key]/voicechat">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Voicechat" />}>
      <Inner {...props} />
    </Suspense>
  );
}
