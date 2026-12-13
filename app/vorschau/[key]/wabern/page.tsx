import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { DayPicker } from "@/components/DayPicker";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { loadVoicePublicIndex } from "@/lib/voice/voiceSummary";
import { loadWabernDay } from "./data";
import { Wabern } from "./Wabern";
import "./wabern.css";

export const metadata: Metadata = { title: "Wabern" };

/**
 * Zeitstrahl als Gewusel: Köpfe erscheinen auf einem Kreis, solange der Spieler online ist, und finden sich zu
 * Grüppchen zusammen, solange sie in derselben Voicechat-Gruppe sind. Ein Spieltag (06:00–06:00) aus voice-public.
 */
async function Inner(props: PageProps<"/vorschau/[key]/wabern">) {
  const root = await previewGate(props.params);
  // loadTracker: nur für connection(), die Spielerliste liest loadWabernDay
  const [sp, index] = await Promise.all([props.searchParams, loadVoicePublicIndex(), loadTracker()]);
  const days = [...(index?.days ?? [])].sort((a, b) => a.day.localeCompare(b.day));
  // Ohne Wahl: der Tag mit den meisten Gruppen
  const day = days.find((d) => d.day === sp.tag)?.day ?? days.reduce<(typeof days)[number] | null>((a, b) => (!a || b.groups > a.groups ? b : a), null)?.day;
  const next = days[days.findIndex((d) => d.day === day) + 1]?.day ?? null;
  const data = day ? await loadWabernDay(day, next) : null;
  const hrefs = Object.fromEntries(days.map((d) => [d.day, `${root}/wabern?tag=${d.day}`]));

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Wabern">
        <p className="lead">
          Der Zeitstrahl als Gewusel: Wer online kommt, taucht am Rand auf, wer offline geht, läuft nach außen davon. Wer in derselben
          Voicechat-Gruppe ist, sitzt zusammen in einer Blase; wer gerade nichts vorhat, schlendert außen auf dem Ring. Wer live ist, hat einen lila Rahmen; schreibt jemand im Twitch-Chat eines anderen Spielers, läuft sein Kopf hinüber und sagt es ihm. Mit „Fokus“ oder einem Klick auf einen Kopf folgst du einem Spieler. Alle Wege sind für den
          ganzen Tag vorausgeplant; am Ende des Tages geht es nahtlos mit dem nächsten weiter.
        </p>
      </PageHead>
      <Section tight>
        {day && <DayPicker hrefs={hrefs} day={day} />}
        {data ? <Wabern key={data.day} data={data} endpoint={`${root}/wabern/daten`} spieler={typeof sp.spieler === "string" ? sp.spieler : undefined} /> : <p>Noch keine Voicechat-Daten (scripts/chat/export-voice-public.mjs im Videoprojekt).</p>}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/wabern">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Wabern" />}>
      <Inner {...props} />
    </Suspense>
  );
}
