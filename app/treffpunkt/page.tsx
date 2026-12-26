import { Suspense } from "react";
import { DayLinks } from "@/components/DayLinks";
import { dayLinkKinds } from "@/lib/ui/dayLinkKinds";
import type { Metadata } from "next";
import { Focus, LogIn, MessageCircle, MessageSquare, Mic, Send } from "lucide-react";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { DayPicker } from "@/components/DayPicker";
import { getOnlineDays } from "@/lib/players/activeDays";
import { HowLink } from "@/components/HowLink";
import { loadTracker } from "@/lib/core/data";
import { loadVoicePublicIndex } from "@/lib/voice/voiceSummary";
import { loadTreffpunktDay } from "./data";
import { Treffpunkt } from "./Treffpunkt";
import "./treffpunkt.css";

export const metadata: Metadata = {
  title: "Treffpunkt",
  description: "Ein Tag auf Craft Attack 14 zum Zuschauen: Wer ist online, wer sitzt mit wem im Voicechat, wer ist live, und wer schreibt wem im Twitch-Chat.",
};

/**
 * Ein Tag (00–24 Uhr) als Gewusel: Köpfe erscheinen auf einem Kreis, solange der Spieler online ist, und finden
 * sich zu Blasen zusammen, solange sie in derselben Voicechat-Gruppe sind (voice-public). Dazu live, AFK und Nachrichten
 * im Twitch-Chat anderer Spieler.
 */
async function Inner(props: PageProps<"/treffpunkt">) {
  // loadTracker: nur für connection(), die Spielerliste liest loadTreffpunktDay
  const [sp, index] = await Promise.all([props.searchParams, loadVoicePublicIndex(), loadTracker()]);
  const days = [...(index?.days ?? [])].sort((a, b) => a.day.localeCompare(b.day));
  // Ohne Wahl: der Tag mit den meisten Gruppen
  const day = days.find((d) => d.day === sp.tag)?.day ?? days.reduce<(typeof days)[number] | null>((a, b) => (!a || b.groups > a.groups ? b : a), null)?.day;
  const next = days[days.findIndex((d) => d.day === day) + 1]?.day ?? null;
  const data = day ? await loadTreffpunktDay(day, next) : null;
  const spieler = typeof sp.spieler === "string" ? sp.spieler : undefined;
  const zeit = typeof sp.zeit === "string" ? sp.zeit : undefined;
  // Tagesauswahl: mit Spieler nur Tage, an denen er online war
  const mine = spieler ? new Set((await getOnlineDays()).by[spieler.toLowerCase()] ?? []) : null;
  const hrefs = Object.fromEntries(days.filter((d) => !mine || mine.has(d.day) || d.day === day).map((d) => [d.day, `/treffpunkt?tag=${d.day}${spieler ? `&spieler=${encodeURIComponent(spieler)}` : ""}`]));

  return (
    <>
      <PageHead eyebrow="Community" title="Treffpunkt">
        <p className="lead">Ein Tag auf CraftAttack zum Zuschauen.</p>
        <ul className="lead-kinds" aria-label="So liest du die Animation">
          <li title="Wer online kommt, taucht am Rand auf, wer offline geht, läuft nach außen davon">
            <LogIn size={18} aria-hidden /> online / offline
          </li>
          <li title="Wer in derselben Voicechat-Gruppe ist, sitzt zusammen in einer Blase; wer gerade nichts vorhat, schlendert außen auf dem Ring">
            <Mic size={18} aria-hidden /> Blase = Voicechat
          </li>
          <li title="Wer live ist, hat einen lila Rahmen; wer streamt, aber nicht auf dem Server ist, steht klein auf dem äußeren Ring">
            <span className="tp-legend__live" aria-hidden /> live
          </li>
          <li title="Schreibt jemand im Twitch-Chat eines anderen Spielers, läuft sein Kopf hinüber und sagt es ihm">
            <MessageCircle size={18} aria-hidden /> Twitch-Chat
          </li>
          <li title="Was im Ingame-Chat steht, erscheint in einer grünen Blase">
            <MessageSquare size={18} aria-hidden className="tp-legend__green" /> Ingame-Chat
          </li>
          <li title="Bei einem Raid fliegen die Zuschauer als lila Punkte hinüber">
            <Send size={18} aria-hidden /> Raid
          </li>
          <li title="Die Marken unter der Zeitleiste springen zu den Höhepunkten des Tages; mit „Fokus“ oder einem Klick auf einen Kopf folgst du einem Spieler; am Ende des Tages geht es nahtlos mit dem nächsten weiter">
            <Focus size={18} aria-hidden /> Fokus
          </li>
        </ul>
      </PageHead>
      <Section tight>
        {day && (
          <div className="ic-daybar">
            <DayPicker hrefs={hrefs} day={day} />
            <DayLinks day={day} players={spieler ? [spieler] : []} kinds={await dayLinkKinds(day, ["zeitstrahl", "weltkarte", "chat"])} />
          </div>
        )}
        {data ? <Treffpunkt key={data.day} data={data} endpoint="/treffpunkt/daten" spieler={spieler} zeit={zeit} /> : <p>Noch keine Voicechat-Daten.</p>}
        <HowLink section="treffpunkt" />
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/treffpunkt">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Community" title="Treffpunkt" />}>
      <Inner {...props} />
    </Suspense>
  );
}
