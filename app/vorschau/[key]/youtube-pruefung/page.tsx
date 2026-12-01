import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview";
import { getCaCandidates } from "@/lib/youtubeCaReview";
import { CaReviewList } from "./CaReviewList";

export const metadata: Metadata = { title: "YouTube prüfen" };

async function Inner(props: PageProps<"/vorschau/[key]/youtube-pruefung">) {
  const root = await previewGate(props.params);
  const list = await getCaCandidates();
  return (
    <>
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">Vorschau · YouTube</p>
          <h1>CraftAttack oder nicht?</h1>
          <p className="lead">
            Uploads seit Staffelbeginn, die nicht als CraftAttack erkannt wurden, deren Titel aber einen anderen Teilnehmer nennt. Titel öffnet das Video. „CraftAttack“
            zählt den Upload ab dem nächsten Abgleich (spätestens nach 2 Minuten) auf /youtube, im Profil und in den Bestenlisten mit; „Nicht“ blendet ihn hier aus.
          </p>
        </div>
      </section>
      <section className="block">
        <div className="wrap">
          <CaReviewList items={list} endpoint={`${root}/youtube-pruefung/daten`} />
        </div>
      </section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/youtube-pruefung">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="YouTube prüfen" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
