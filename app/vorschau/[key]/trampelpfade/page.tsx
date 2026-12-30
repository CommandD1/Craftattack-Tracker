import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { Explain } from "@/components/Explain";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { getTrails } from "@/lib/preview/trails";
import { getCommutes } from "@/lib/preview/commutes";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { TrailMap, type TrailBase } from "./TrailMap";
import type { People } from "./SectionPanel";
import "../pendel/pendel.css";
import "@/app/weltkarte/weltkarte.css";

export const metadata: Metadata = { title: "Trampelpfade" };

async function Inner(props: PageProps<"/vorschau/[key]/trampelpfade">) {
  await previewGate(props.params);
  const [{ state }, trails, commutes, tiles] = await Promise.all([loadTracker(), getTrails(), getCommutes(), loadWorldTiles()]);
  if (!trails || (!trails.ow && !trails.nether)) return <p>Keine Koordinaten.</p>;
  // Basen mit Kopf zur Orientierung (nur Oberwelt)
  const bases: TrailBase[] = (commutes?.nodes ?? [])
    .filter((n) => n.kind === "base" && n.owners.length)
    .map((n) => ({ x: n.x, z: n.z, label: n.label, heads: n.owners.slice(0, 2).map((id) => ({ id, uuid: state.players[id]?.uuid ?? null })) }));
  const people: People = Object.fromEntries(Object.entries(state.players).map(([id, p]) => [id, { name: p.name ?? id, uuid: p.uuid ?? null }]));
  return (
    <>
      <PageHead eyebrow="Vorschau" title="Trampelpfade" tone="grass">
        <p className="lead">Wo viele Spieler entlanggehen – und wohin sie fliegen.</p>
      </PageHead>
      <Section tone="paper">
        <TrailMap g={trails.g} ow={trails.ow} nether={trails.nether} flights={trails.flights} portals={commutes?.portals ?? []} people={people} bases={bases} tiles={tiles?.eight ?? []} tileBase="/weltkarte/kachel" v={tiles?.v ?? 0} />
        <Explain>
          Wege: jeder Schritt zu Fuß, zu Pferd oder im Boot (2 bis 9 Blöcke/s, also nicht in der Base und keine Flüge) auf ein Raster von{" "}
          {trails.g} Blöcken gelegt. Je Stelle zählt, wie viele verschiedene Spieler dort oder in der Nähe waren; die Flächen ab{" "}
          {trails.ow?.minPlayers ?? 12} Spielern (Nether ab {trails.nether?.minPlayers ?? 4}) werden auf ihre Mittellinie gebracht. Nahe, gleich
          laufende Wege werden so ein Strang, Wege, die sonst niemand nimmt, fallen weg. Elytra-Flüge: mehrere Minuten schneller als 9
          Blöcke/s. Spawn-Elytra = Start an der Spawn-Insel (Einweg-Elytra), eigene Elytra erst nach der End-Öffnung und nur in der Höhe.
          Abschnitt anklicken: wer ihn wann entlangging, mit Aufnahmen. Portal anklicken: dieselbe Stelle in der anderen Dimension
          (Nether = Oberwelt ÷ 8). Koordinaten etwa jede Minute, dazwischen ist der Weg eine Gerade. Nur, solange jemand mit Koordinatenanzeige live war.
        </Explain>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/trampelpfade">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
