import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { dmTimeFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { num } from "@/lib/ui/format";
import { previewGate } from "@/lib/preview/preview";
import { getFanOverview } from "@/lib/youtube/youtubeFanReview";
import { FanReviewList } from "./FanReviewList";

export const metadata: Metadata = { title: "Fan-Kanäle prüfen" };


async function Inner(props: PageProps<"/vorschau/[key]/fan-pruefung">) {
  const root = await previewGate(props.params);
  const data = await getFanOverview();
  return (
    <>
      <PageHead eyebrow={<>Vorschau · <Link href={`${root}/youtube-pruefung`}>YouTube prüfen</Link></>} title="Fan-Kanäle prüfen">
        <p className="lead">
          Kanäle, die laut YouTube-Suche seit Staffelbeginn CraftAttack-Uploads veröffentlicht haben, aber nicht zu den Teilnehmern gehören. Die Suche läuft einmal am
          Tag und findet mit jedem Lauf mehr. „Fan“ nimmt den Kanal in die Auswertung auf, „Kein Fan“ blendet ihn aus (News, Reuploads, Zufallstreffer),
          „Teilnehmer“ merkt ihn als fehlenden Kanal eines Spielers vor.
          {data.searchedAt ? ` Letzte Suche ${dmTimeFmt.format(new Date(data.searchedAt))} Uhr, ${num(data.videos)} Uploads von ${num(data.channels.length)} Kanälen.` : " Noch keine Suche gelaufen."}
        </p>
      </PageHead>
      <Section>
        <FanReviewList items={data.channels} endpoint={`${root}/fan-pruefung/daten`} />
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/fan-pruefung">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Fan-Kanäle prüfen" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
