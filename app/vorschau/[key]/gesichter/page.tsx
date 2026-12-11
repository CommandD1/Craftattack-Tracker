import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { FaceReview } from "@/app/vorschau/[key]/gesichter/FaceReview";
import { loadFaceLabels, loadFaceReview, type FaceReviewData } from "@/lib/preview/faceReview";
import { isDone, isFlat, type FaceFilter } from "@/lib/preview/faceState";
import { Pager, pageOf, ViewLinks, withQuery } from "../Pager";
import { previewGate } from "@/lib/preview/preview";

export const metadata: Metadata = { title: "Gesichter zuordnen" };

const SIZE = 30;

async function Inner(props: PageProps<"/vorschau/[key]/gesichter">) {
  const root = await previewGate(props.params);
  const [all, labels, sp] = await Promise.all([loadFaceReview(), loadFaceLabels(), props.searchParams]);
  const filter: FaceFilter = sp.ansicht === "done" || sp.ansicht === "all" ? sp.ansicht : "open";
  const groups = all?.groups ?? [];
  const open = groups.filter((g) => !isDone(g, labels));
  const counts = { open: open.length, done: groups.length - open.length, all: groups.length };
  const at = pageOf(sp.seite, counts[filter], SIZE);
  // Offene zuerst mit Stimmen, dann flache Flächen (wahrscheinlich kein Kopf) zuletzt, dann Häufigkeit
  const rank = (g: FaceReviewData["groups"][number]) => (g.cands.length ? 0 : isFlat(g) ? 2 : 1);
  const page = groups
    .filter((g) => filter === "all" || (filter === "done") === isDone(g, labels))
    .sort((a, b) => rank(a) - rank(b) || b.n - a.n)
    .slice(at.from, at.to);
  // Für den Browser: nur diese Gruppen, je Spieler nur der gezeigte Skin
  const data: FaceReviewData | null = all && { made: all.made, groups: page, players: Object.fromEntries(Object.entries(all.players).map(([id, p]) => [id, { name: p.name, skins: p.skins.slice(0, 1) }])) };
  const pageLabels = Object.fromEntries(page.filter((g) => labels[`c${g.id}`]).map((g) => [`c${g.id}`, labels[`c${g.id}`]]));
  const base = `${root}/gesichter`;
  const href = (ansicht: FaceFilter, seite: number) => withQuery(base, { ansicht: ansicht === "open" ? null : ansicht, seite: seite > 1 ? seite : null });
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
        {data ? (
          <>
            <FaceReview
              key={`${filter}-${at.page}`}
              data={data}
              saved={pageLabels}
              total={{ groups: counts.all, done: counts.done, openSightings: open.reduce((s, g) => s + g.n, 0) }}
              tabs={<ViewLinks views={{ open: "Offen", done: "Erledigt", all: "Alle" }} counts={counts} view={filter} href={(v) => href(v, 1)} />}
              endpoint={`${base}/daten`}
              thumbBase={`${base}/bild`}
            />
            <Pager label="Gruppen" page={at.page} pages={at.pages} href={(p) => href(filter, p)} />
          </>
        ) : (
          <p>Noch keine Daten vom Scan.</p>
        )}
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
