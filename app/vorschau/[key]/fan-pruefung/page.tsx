import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { num } from "@/lib/format";
import { previewGate } from "@/lib/preview";
import { getFanOverview } from "@/lib/youtubeFanReview";
import { FanReviewList } from "./FanReviewList";

export const metadata: Metadata = { title: "Fan-Kanäle prüfen" };

const when = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

async function Inner(props: PageProps<"/vorschau/[key]/fan-pruefung">) {
  const root = await previewGate(props.params);
  const data = await getFanOverview();
  return (
    <>
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">
            Vorschau · <Link href={`${root}/youtube-pruefung`}>YouTube prüfen</Link>
          </p>
          <h1>Fan-Kanäle prüfen</h1>
          <p className="lead">
            Kanäle, die laut YouTube-Suche seit Staffelbeginn CraftAttack-Uploads veröffentlicht haben, aber nicht zu den Teilnehmern gehören. Die Suche läuft einmal am
            Tag und findet mit jedem Lauf mehr. „Fan“ nimmt den Kanal in die Auswertung auf, „Kein Fan“ blendet ihn aus (News, Reuploads, Zufallstreffer),
            „Teilnehmer“ merkt ihn als fehlenden Kanal eines Spielers vor.
            {data.searchedAt ? ` Letzte Suche ${when.format(new Date(data.searchedAt))} Uhr, ${num(data.videos)} Uploads von ${num(data.channels.length)} Kanälen.` : " Noch keine Suche gelaufen."}
          </p>
        </div>
      </section>
      <section className="block">
        <div className="wrap">
          <FanReviewList items={data.channels} endpoint={`${root}/fan-pruefung/daten`} />
        </div>
      </section>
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
