import { connection } from "next/server";
import { Suspense } from "react";
import type { Metadata } from "next";
import { ChatSkeleton, DetailsSkeleton, HeadSkeleton, InsightsSkeleton, RanksSkeleton, SectionSkeleton, TilesSkeleton, TimelineSkeleton } from "@/app/spieler/[id]/PlayerSkeletons";
import { BandFor, HeadSection, SourcesSection } from "./HeadSections";
import { ActivitySection, AdvancementsSection, DetailsSection, HighlightsSection, InsightsSection } from "./ServerSections";
import { ForecastSection } from "./ForecastSection";
import { StatsSection } from "./StatsSection";
import { ClipsSection, YoutubeSection } from "./VideoSections";
import { ChatSection, CostreamSection, NetworkSection, VoiceSection } from "./CommunitySections";
import { TimelineSection } from "./TimelineSection";
import { IngameChatSection, WorldSection } from "./WorldChatSections";
import "@/app/ingame-chat/ingameChat.css";
import { getState } from "@/lib/core/store";

export async function generateMetadata({ params }: PageProps<"/spieler/[id]">): Promise<Metadata> {
  // Zuerst: getState liest Date.now(), das meldet Next.js sonst als Fehler
  await connection();
  const { id } = await params;
  const name = (await getState()).players[decodeURIComponent(id).toLowerCase()]?.name;
  // Unbekannte Spieler nicht in Suchmaschinen
  if (!name) return { title: decodeURIComponent(id), robots: { index: false } };
  return { title: `${name}: Statistiken und Tode`, description: `${name} bei Craft Attack 14: Spielzeit, Tode, Fortschritte, Streams, Clips und mit wem ${name} unterwegs ist.` };
}

/**
 * Die Seite öffnet sofort: Jeder Abschnitt lädt seine Daten selbst und erscheint, sobald sie da sind.
 * Bis dahin zeigt ein Platzhalter mit der echten Überschrift, was kommt, ohne dass das Layout springt.
 * Reihenfolge: erst, was man sonst nirgends sieht (Auswertung, Ränge, Verbindungen, Fortschritte), dann Details
 * und Verlauf, zuletzt Chat und Clips. Kopf und Kacheln brauchen fast nur den Tracker-Stand im Speicher.
 */
export default function Page(props: PageProps<"/spieler/[id]">) {
  const { params, searchParams } = props;
  return (
    <>
      <Suspense fallback={<HeadSkeleton />}>
        <HeadSection params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <SourcesSection params={params} />
      </Suspense>
      <Suspense fallback={<InsightsSkeleton />}>
        <InsightsSection params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <HighlightsSection params={params} searchParams={searchParams} />
      </Suspense>

      {/* Je Quelle ein Abschnitt in fester Reihenfolge und Farbe (lib/ui/sources.ts), oben verlinkt aus SourcesSection */}
      <Suspense fallback={null}>
        <BandFor src="server" params={params} />
      </Suspense>
      <Suspense fallback={<TilesSkeleton />}>
        <StatsSection params={params} part="server" />
      </Suspense>
      <Suspense fallback={<RanksSkeleton />}>
        <ActivitySection params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <ForecastSection params={params} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton title="Fortschritte" height={360} />}>
        <AdvancementsSection params={params} />
      </Suspense>
      <Suspense fallback={<DetailsSkeleton />}>
        <DetailsSection params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <WorldSection params={params} />
      </Suspense>

      <Suspense fallback={null}>
        <BandFor src="twitch" params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <StatsSection params={params} part="twitch" />
      </Suspense>
      <Suspense fallback={null}>
        <ClipsSection params={params} />
      </Suspense>

      <Suspense fallback={null}>
        <BandFor src="youtube" params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <YoutubeSection params={params} />
      </Suspense>

      <Suspense fallback={null}>
        <BandFor src="community" params={params} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton title="Verbindungen" height={180} />}>
        <NetworkSection params={params} searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <CostreamSection params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <VoiceSection params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <IngameChatSection params={params} />
      </Suspense>
      <Suspense fallback={<ChatSkeleton />}>
        <ChatSection params={params} searchParams={searchParams} />
      </Suspense>

      <Suspense fallback={null}>
        <BandFor src="chronik" params={params} />
      </Suspense>
      <Suspense fallback={<TimelineSkeleton />}>
        <TimelineSection params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
