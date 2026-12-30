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
import "../pendel/pendel.css";

export const metadata: Metadata = { title: "Trampelpfade" };

async function Inner(props: PageProps<"/vorschau/[key]/trampelpfade">) {
  await previewGate(props.params);
  const [{ state }, trails, commutes, tiles] = await Promise.all([loadTracker(), getTrails(), getCommutes(), loadWorldTiles()]);
  if (!trails || (!trails.ow && !trails.nether)) return <p>Keine Koordinaten.</p>;
  // Basen mit Kopf zur Orientierung (nur Oberwelt)
  const bases: TrailBase[] = (commutes?.nodes ?? [])
    .filter((n) => n.kind === "base" && n.owners.length)
    .map((n) => ({ x: n.x, z: n.z, label: n.label, heads: n.owners.slice(0, 2).map((id) => ({ id, uuid: state.players[id]?.uuid ?? null })) }));
  return (
    <>
      <PageHead eyebrow="Vorschau" title="Trampelpfade" tone="grass">
        <p className="lead">Wo viele Spieler entlanggehen.</p>
      </PageHead>
      <Section tone="paper">
        <TrailMap g={trails.g} ow={trails.ow} nether={trails.nether} bases={bases} tiles={tiles?.eight ?? []} tileBase="/weltkarte/kachel" v={tiles?.v ?? 0} />
        <Explain>
          Jeder Schritt unterwegs (schneller als 2 Blöcke/s, also nicht in der Base) auf ein Raster von {trails.g} Blöcken gelegt. Je Stelle
          zählt, wie viele verschiedene Spieler dort oder direkt daneben waren – nahe, gleich laufende Wege werden so ein Strang. Gezeigt ab{" "}
          {trails.ow?.minPlayers ?? 10} Spielern (Nether ab {trails.nether?.minPlayers ?? 4}); Wege, die sonst niemand nimmt, fallen weg.
          Koordinaten etwa jede Minute, dazwischen ist der Weg eine Gerade (mit Elytra oder Boot auf Eis also lang und gerade). Nur, solange
          jemand mit Koordinatenanzeige live war.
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
