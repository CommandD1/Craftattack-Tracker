import { Suspense } from "react";
import { DayLinks } from "@/components/DayLinks";
import { dayLinkKinds } from "@/lib/ui/dayLinkKinds";
import type { Metadata } from "next";
import { BedDouble, Flag, ScanText } from "lucide-react";
import { DataTable } from "@/components/DataTable";
import { Explain } from "@/components/Explain";
import { DayPicker } from "@/components/DayPicker";
import { Fig } from "@/components/Fig";
import { Head } from "@/components/Head";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { ADVANCEMENTS } from "@/lib/players/advancements";
import { chatPlayerDays, loadChatIndex, vodLinks } from "@/lib/chat/ingameChat";
import { dayShortFmt, dmTimeFmt, timeFmt } from "@/lib/ui/dateFormats";
import { num, percentText } from "@/lib/ui/format";
import { ChatDay } from "./ChatDay";
import { getPrefixHistory, prefixOn, type PrefixHistory } from "@/lib/players/prefixHistory";
import type { PrefixLook } from "@/components/PrefixTag";

/** Präfix je Spieler an diesem Tag (aus den Streams gelesen, lib/players/prefixHistory.ts) */
function prefixesOn(h: PrefixHistory, day: string): Record<string, PrefixLook> {
  const out: Record<string, PrefixLook> = {};
  for (const id of Object.keys(h.players)) {
    const pf = prefixOn(h, id, day);
    if (pf && h.styles[pf]) out[id] = h.styles[pf];
  }
  return out;
}
import Link from "next/link";
import "@/app/youtube/youtube.css";
import "./ingameChat.css";

export const metadata: Metadata = {
  title: "Ingame-Chat",
  description: "Was sich die Spieler auf Craft Attack 14 in den Minecraft-Chat geschrieben haben: „liege wie“ und der Chat jedes Tages, aus den Streams gelesen.",
};

const pct = (a: number, b: number) => (b ? (100 * a) / b : 0);
const dayText = (day: string) => dayShortFmt.format(new Date(`${day}T12:00:00Z`));
const adv = Object.fromEntries(ADVANCEMENTS.map((a) => [a.id, { title: a.title, desc: a.desc, frame: a.frame }]));

async function Inner(props: PageProps<"/ingame-chat">) {
  const [index, { state }, sp, ph] = await Promise.all([loadChatIndex(), loadTracker(), props.searchParams, getPrefixHistory().catch(() => null)]);
  if (!index) return <Section>Noch keine Daten (scripts/chat/export-ingame-chat.mjs im Videoprojekt).</Section>;
  const { days, liege: l } = index;
  const busiest = days.reduce((a, b) => (b.n > a.n ? b : a));
  // Ohne Wahl ein voller, ruhig lesbarer Tag aus der ersten Woche
  const day = days.find((d) => d.day === sp.tag) ?? days.find((d) => d.day === "2026-10-12") ?? busiest;
  const people = Object.fromEntries(Object.values(state.players).map((p) => [p.id, { name: p.name, uuid: p.uuid ?? null }]));
  const name = (id: string) => people[id]?.name ?? id;
  const head = (id: string, size = 24) => <Head id={id} uuid={people[id]?.uuid} name={name(id)} size={size} src={48} decorative />;
  // Ein oder mehrere Spieler: `spieler=a,b`
  const who = (typeof sp.spieler === "string" ? sp.spieler.split(",") : []).filter((id) => people[id]);
  // Tagesauswahl: mit Spielern nur Tage, an denen einer von ihnen im Chat steht
  const mine = who.length ? new Set(Object.entries(await chatPlayerDays()).flatMap(([p, ds]) => (who.includes(p) ? ds : []))) : null;
  const hrefs = Object.fromEntries(days.filter((d) => !mine || mine.has(d.day) || d.day === day.day).map((d) => [d.day, `/ingame-chat?tag=${d.day}${who.length ? `&spieler=${who.map(encodeURIComponent).join(",")}` : ""}#chat`]));
  const waveLinks = await vodLinks(l.biggest.map((w) => w.v));

  const dayBars = l.byDay.filter((d) => d.all >= 50);
  const maxDay = Math.max(1, ...dayBars.map((d) => pct(d.n, d.all)));
  const hourShare = l.byHour.map((h) => (h.all >= 30 ? pct(h.n, h.all) : 0));
  const maxHour = Math.max(1, ...hourShare);
  const peak = hourShare.indexOf(Math.max(...hourShare));
  const [boss] = l.top;
  const maxTop = Math.max(1, boss.n);
  // Als Anteil nur, wer überhaupt genug schreibt
  const purest = l.top.filter((t) => t.n >= 30).sort((a, b) => b.share - a.share)[0];

  return (
    <div className="ic">
      <PageHead eyebrow="Community" title="Ingame-Chat">
        <p className="lead">Was die Spieler sich auf CraftAttack in den Minecraft-Chat geschrieben haben.</p>
        <ul className="lead-kinds" aria-label="Woher die Nachrichten kommen">
          <li title="Automatisch aus den Stream-Aufnahmen gelesen: unvollständig, Fehler möglich">
            <ScanText size={16} aria-hidden /> aus Streams gelesen
          </li>
          <li title="Falsch gelesen? Die Fahne neben einer Nachricht meldet sie">
            <Flag size={16} aria-hidden /> Fehler melden
          </li>
          <li>
            <Link href="/so-funktionierts#ingame-chat">So funktioniert’s</Link>
          </li>
        </ul>
      </PageHead>

      <Section tone="paper" id="liege" title="„liege wie“">
        <div className="ic-hero">
          <div className="ic-hero__big">
            <p className="ic-hero__n">
              {num(l.n)}
              <span>mal</span>
            </p>
            <p className="ic-hero__t">
              <BedDouble size={20} aria-hidden /> schrieben {num(l.players)} Spieler „liege wie“ – jede {num(Math.round(1 / l.share))}. Nachricht.{" "}
              <Explain label="Was heißt „liege wie“?">
                Die Bitte, sich ins Bett zu legen, damit die Nacht übersprungen wird. Schlafen genug Spieler gleichzeitig, wird es in Minecraft sofort Tag.
                Mitgezählt ist auch „lay like“.
              </Explain>
            </p>
          </div>
          <div className="ic-mc ic-mc--hero" aria-label="Die ersten Male">
            <p className="ic-mc__cap">So fing es an, {dmTimeFmt.format(new Date(l.first[0].t))} Uhr</p>
            <ol>
              {l.first.slice(0, 6).map((f) => (
                <li key={f.p}>
                  <time>{timeFmt.format(new Date(f.t))}</time>
                  {head(f.p, 18)}
                  <span>
                    &lt;{name(f.p)}&gt; <b>liege wie</b>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="ic-cols">
          <div>
            <h3 className="t-3">Wer am meisten</h3>
            <ol className="ic-top">
              {l.top.slice(0, 10).map((t) => (
                <li key={t.p}>
                  {head(t.p, 32)}
                  <span className="ic-top__name">{name(t.p)}</span>
                  <span className="ic-top__bar">
                    <i style={{ width: `${(100 * t.n) / maxTop}%` }} />
                  </span>
                  <b>{num(t.n)}</b>
                </li>
              ))}
            </ol>
            {purest && (
              <p className="ic-fact">
                Von allen lesbaren Nachrichten von {name(purest.p)} waren {percentText(100 * purest.share)} „liege wie“.
              </p>
            )}
          </div>
          <div>
            <h3 className="t-3">Die größten Wellen</h3>
            <p className="ic-note">Einer fängt an, die anderen machen mit. Höchstens drei Minuten Pause dazwischen.</p>
            <ol className="ic-waves">
              {l.biggest.map((w, n) => {
                const ids = [...new Set(w.es.map((e) => e.p))];
                const link = waveLinks[n];
                return (
                  <li key={w.t} className="box" data-tone="white">
                    <p>
                      <b>{ids.length} Spieler</b> in {Math.max(1, Math.round((w.until - w.t) / 60_000))} Min.
                      <small>
                        {dmTimeFmt.format(new Date(w.t))} Uhr
                        {link && (
                          <>
                            {" · "}
                            <a href={link.href} target="_blank" rel="noopener">
                              im VOD
                            </a>
                          </>
                        )}
                      </small>
                    </p>
                    <span className="ic-heads">
                      {ids.map((id) => (
                        <Head key={id} id={id} uuid={people[id]?.uuid} name={name(id)} size={32} src={48} />
                      ))}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        <div className="ic-cols">
          <div>
            <h3 className="t-3">Über die Staffel</h3>
            <p className="ic-note">Anteil an allen Nachrichten des Tages</p>
            <div className="ic-bars" role="img" aria-label={`Anteil von liege wie je Tag, höchstens ${percentText(maxDay)}`}>
              {dayBars.map((d) => (
                <span key={d.day} title={`${dayText(d.day)}: ${percentText(pct(d.n, d.all))} (${num(d.n)}-mal)`}>
                  <i style={{ height: `${(100 * pct(d.n, d.all)) / maxDay}%` }} />
                  <small>{Number(d.day.slice(8))}.{Number(d.day.slice(5, 7))}.</small>
                </span>
              ))}
            </div>
          </div>
          <div>
            <h3 className="t-3">Über den Tag</h3>
            <p className="ic-note">Am beliebtesten um {peak} Uhr</p>
            <div className="ic-bars" role="img" aria-label={`Anteil von liege wie je Stunde, am höchsten um ${peak} Uhr`}>
              {hourShare.map((s, h) => (
                <span key={h} title={l.byHour[h].all >= 30 ? `${h}–${h + 1} Uhr: ${percentText(s)} (${num(l.byHour[h].n)}-mal)` : `${h}–${h + 1} Uhr: zu wenige Nachrichten`}>
                  <i style={{ height: `${(100 * s) / maxHour}%` }} data-peak={h === peak || undefined} />
                  <small>{h}</small>
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="ic-sleep box" data-tone="white">
          <h3 className="t-3">Und, gehen sie schlafen?</h3>
          <p>
            {l.leaves.after > l.leaves.before * 1.2 ? "Ja, öfter als sonst." : "Eher nicht."}{" "}
            <Explain label="Wie gezählt">
              Offline gegangene Spieler in den zehn Minuten vor und nach dem Beginn einer Welle mit mindestens drei Spielern.
            </Explain>
          </p>
          <div className="ic-sleep__bars" aria-label="Spieler offline, zehn Minuten vor und nach einer Welle">
            {[
              ["davor", l.leaves.before],
              ["danach", l.leaves.after],
            ].map(([label, n]) => (
              <div key={label as string} title={`${num(n as number)}-mal offline in den zehn Minuten ${label}`}>
                <span>{label}</span>
                <i style={{ width: `${(100 * (n as number)) / Math.max(1, l.leaves.before, l.leaves.after)}%` }} />
                <b>{num(n as number)}</b>
              </div>
            ))}
          </div>
        </div>

        <details className="ic-more">
          <summary>Alle {num(l.players)} Spieler</summary>
          <DataTable head={["Spieler", { label: "Mal", num: true }, { label: "Anteil an eigenen Nachrichten", num: true }]}>
            {l.top.map((t) => (
              <tr key={t.p}>
                <td>{name(t.p)}</td>
                <td className="yt-num">{num(t.n)}</td>
                <td className="yt-num">{percentText(100 * t.share)}</td>
              </tr>
            ))}
          </DataTable>
        </details>
      </Section>

      <Section tone="ink" id="chat" title="Der Chat an einem Tag">
        <div className="ic-daybar">
          <DayPicker hrefs={hrefs} day={day.day} />
          <DayLinks day={day.day} players={who} kinds={await dayLinkKinds(day.day, ["zeitstrahl", "weltkarte", "treffpunkt"])} />
        </div>
        <dl className="grid st-figs">
          <Fig tone="white" label="Nachrichten">{num(day.n)}</Fig>
          <Fig tone="white" label="Spieler im Chat" href={`/zeitstrahl?tag=${day.day}${who.length ? `&spieler=${who.map(encodeURIComponent).join(",")}` : ""}`}>{num(day.players)}</Fig>
          <Fig tone="white" label="Tode" href={`/weltkarte?tag=${day.day}&tode=1${who.length ? `&spieler=${who.map(encodeURIComponent).join(",")}` : ""}`}>{num(day.deaths)}</Fig>
          <Fig tone="white" label="Fortschritte" href="/fortschritte#verlauf">{num(day.advs)}</Fig>
        </dl>
        <ChatDay key={day.day} day={day.day} initialWho={who} endpoint="/ingame-chat/daten" hours={day.hours} people={people} adv={adv} prefixes={ph ? prefixesOn(ph, day.day) : undefined} />
      </Section>
    </div>
  );
}

export default function Page(props: PageProps<"/ingame-chat">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Community" title="Ingame-Chat" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
