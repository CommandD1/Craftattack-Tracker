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
import { ProfileTabs, teilOf, type Teil as TeilKey } from "./SourceBand";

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
 * Seit 30.12. in Reitern (?teil=…): Übersicht (Auswertung, Tageshighlights), je Quelle ein Reiter, Chronik. Gerendert wird nur
 * der gewählte Teil (vorher 33 Handy-Bildschirme am Stück).
 */
export default function Page(props: PageProps<"/spieler/[id]">) {
  const { params, searchParams } = props;
  return (
    <>
      <Suspense fallback={<HeadSkeleton />}>
        <HeadSection params={params} />
      </Suspense>
      <Suspense fallback={<InsightsSkeleton />}>
        <Parts params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Parts({ params, searchParams }: Pick<PageProps<"/spieler/[id]">, "params" | "searchParams">) {
  const teil = teilOf((await searchParams).teil);
  return (
    <>
      <Suspense fallback={null}>
        <SourcesSection params={params} teil={teil} />
      </Suspense>
      <ProfileTabs teil={teil} />
      {/* key: beim Reiterwechsel sofort der Platzhalter statt des alten Teils */}
      <div className="pf-body">
        <Suspense key={teil} fallback={<TeilSkeleton teil={teil} />}>
          <Teil params={params} searchParams={searchParams} teil={teil} />
        </Suspense>
      </div>
    </>
  );
}

/** Platzhalter je Reiter */
function TeilSkeleton({ teil }: { teil: TeilKey }) {
  if (teil === "uebersicht") return <InsightsSkeleton />;
  if (teil === "server") return <><TilesSkeleton /><RanksSkeleton /></>;
  if (teil === "chronik") return <TimelineSkeleton />;
  if (teil === "community") return <><SectionSkeleton title="Verbindungen" height={180} /><ChatSkeleton /></>;
  return <><TilesSkeleton /><SectionSkeleton title={teil === "twitch" ? "Clips" : "Uploads"} height={240} /></>;
}

function Teil({ params, searchParams, teil }: Pick<PageProps<"/spieler/[id]">, "params" | "searchParams"> & { teil: TeilKey }) {
  return (
    <>
      {teil === "uebersicht" && (
        <>
          <Suspense fallback={<InsightsSkeleton />}>
            <InsightsSection params={params} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Tageshighlights" />}>
            <HighlightsSection params={params} searchParams={searchParams} />
          </Suspense>
        </>
      )}
      {teil === "server" && (
        <>
          <Suspense fallback={null}>
            <BandFor src="server" params={params} />
          </Suspense>
          <Suspense fallback={<TilesSkeleton />}>
            <StatsSection params={params} part="server" />
          </Suspense>
          <Suspense fallback={<RanksSkeleton />}>
            <ActivitySection params={params} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Prognose" />}>
            <ForecastSection params={params} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Fortschritte" height={360} />}>
            <AdvancementsSection params={params} />
          </Suspense>
          <Suspense fallback={<DetailsSkeleton />}>
            <DetailsSection params={params} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Weltkarte" />}>
            <WorldSection params={params} />
          </Suspense>
        </>
      )}
      {teil === "twitch" && (
        <>
          <Suspense fallback={null}>
            <BandFor src="twitch" params={params} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Twitch-Kennzahlen" />}>
            <StatsSection params={params} part="twitch" />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Beliebteste Clips" />}>
            <ClipsSection params={params} />
          </Suspense>
        </>
      )}
      {teil === "youtube" && (
        <>
          <Suspense fallback={null}>
            <BandFor src="youtube" params={params} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="CraftAttack-Uploads" />}>
            <YoutubeSection params={params} />
          </Suspense>
        </>
      )}
      {teil === "community" && (
        <>
          <Suspense fallback={null}>
            <BandFor src="community" params={params} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Verbindungen" height={180} />}>
            <NetworkSection params={params} searchParams={searchParams} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Gemeinsam gestreamt" />}>
            <CostreamSection params={params} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Voicechat" />}>
            <VoiceSection params={params} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton title="Ingame-Chat" />}>
            <IngameChatSection params={params} />
          </Suspense>
          <Suspense fallback={<ChatSkeleton />}>
            <ChatSection params={params} searchParams={searchParams} />
          </Suspense>
        </>
      )}
      {teil === "chronik" && (
        <>
          <Suspense fallback={null}>
            <BandFor src="chronik" params={params} />
          </Suspense>
          <Suspense fallback={<TimelineSkeleton />}>
            <TimelineSection params={params} searchParams={searchParams} />
          </Suspense>
        </>
      )}
    </>
  );
}
