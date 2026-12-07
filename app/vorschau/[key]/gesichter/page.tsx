import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { FaceReview } from "@/app/vorschau/[key]/gesichter/FaceReview";
import { loadFaceReview } from "@/lib/preview/faceReview";
import { previewGate } from "@/lib/preview/preview";

export const metadata: Metadata = { title: "Gesichter zuordnen" };

async function Inner(props: PageProps<"/vorschau/[key]/gesichter">) {
  const root = await previewGate(props.params);
  const data = await loadFaceReview();
  return (
    <>
      <PageHead eyebrow="Vorschau · Rückblick-Video" title="Gesichter zuordnen">
        <p className="lead">
          Köpfe aus der Voicechat-Liste, die der VOD-Scan keinem Skin zuordnen konnte, nach Ähnlichkeit gruppiert. Wähle den
          Spieler oder sortiere die Gruppe aus. Vorschläge: „Laut Reihenfolge“ zählt, wie oft die Liste eines anderen
          Streamers zur selben Zeit an dieser Stelle den Spieler zeigt (alle in einer Gruppe sehen dieselbe Reihenfolge);
          „Ähnlicher Skin“ vergleicht mit den bekannten Skins, ohne die Ecke mit dem Lautsprecher-Symbol. Eine Zuordnung gilt
          für alle Sichtungen der Gruppe und für künftige Scans.
        </p>
      </PageHead>
      <Section>
        {data ? <FaceReview data={data} endpoint={`${root}/gesichter/daten`} thumbBase={`${root}/gesichter/bild`} /> : <p>Noch keine Daten vom Scan.</p>}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/gesichter">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Gesichter zuordnen" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
