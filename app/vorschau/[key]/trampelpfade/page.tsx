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
import { loadWorldIndex } from "@/lib/world/worldMap";
import { TrailMap, type TrailBase, type TrailPortal } from "./TrailMap";
import type { People } from "./SectionPanel";
import { loadRoofTiles } from "@/lib/world/roofTiles";
import "../pendel/pendel.css";
import "@/app/weltkarte/weltkarte.css";

export const metadata: Metadata = { title: "Trampelpfade" };

async function Inner(props: PageProps<"/vorschau/[key]/trampelpfade">) {
  await previewGate(props.params);
  const [{ state }, trails, commutes, tiles, index, roof] = await Promise.all([loadTracker(), getTrails(), getCommutes(), loadWorldTiles(), loadWorldIndex(), loadRoofTiles()]);
  if (!trails || (!trails.ow && !trails.nether)) return <p>Keine Koordinaten.</p>;
  // Basen mit Kopf zur Orientierung (nur Oberwelt)
  const bases: TrailBase[] = (commutes?.nodes ?? [])
    .filter((n) => n.kind === "base" && n.owners.length)
    .map((n) => ({ x: n.x, z: n.z, label: n.label, heads: n.owners.slice(0, 2).map((id) => ({ id, uuid: state.players[id]?.uuid ?? null })) }));
  // Netherportale aus dem Export: nur Wechsel, deren beide Seiten zusammenpassen (Nether ≈ Oberwelt ÷ 8), mit gemessener Netherseite
  const nodes = commutes?.nodes ?? [];
  const near = (x: number, z: number) => {
    const b = nodes.map((m) => ({ m, d: Math.hypot(m.x - x, m.z - z) })).sort((u, w) => u.d - w.d)[0];
    return b && b.d < 400 ? `bei ${b.m.label}` : `${x} / ${z}`;
  };
  const portals: TrailPortal[] = (index?.portals?.nether ?? []).map(([x, z, nx, nz, uses, players]) => ({ x, z, nx, nz, uses, players, label: near(x, z) }));
  const people: People = Object.fromEntries(Object.entries(state.players).map(([id, p]) => [id, { name: p.name ?? id, uuid: p.uuid ?? null }]));
  return (
    <>
      <PageHead eyebrow="Vorschau" title="Trampelpfade" tone="grass">
        <p className="lead">Wo viele Spieler entlanggehen – und wohin sie fliegen.</p>
      </PageHead>
      <Section tone="paper">
        <TrailMap g={trails.g} ow={trails.ow} nether={trails.nether} flights={trails.flights} portals={portals} people={people} bases={bases} tiles={tiles?.eight ?? []} tileBase="/weltkarte/kachel" v={tiles?.v ?? 0} roof={roof} />
        <Explain>
          Wege: jeder Schritt zu Fuß, zu Pferd oder im Boot (2 bis 9 Blöcke/s, also nicht in der Base und keine Flüge) auf ein Raster von{" "}
          {trails.g} Blöcken gelegt. Je Stelle zählt, wie viele verschiedene Spieler dort oder in der Nähe waren; die Flächen ab{" "}
          {trails.ow?.minPlayers ?? 12} Spielern (Nether ab {trails.nether?.minPlayers ?? 4}) werden auf ihre Mittellinie gebracht. Nahe, gleich
          laufende Wege werden so ein Strang, Wege, die sonst niemand nimmt, fallen weg. Elytra-Flüge: mehrere Minuten schneller als 9
          Blöcke/s. Spawn-Elytra = Start an der Spawn-Insel (Einweg-Elytra), eigene Elytra erst nach der End-Öffnung und nur in der Höhe.
          Abschnitt anklicken: wer ihn wann entlangging, mit Aufnahmen. Portal anklicken: dieselbe Stelle in der anderen Dimension
          (Portale aus Dimensionswechseln, deren beide Seiten zusammenpassen; Lage bis auf etwa eine Minute Weg genau). Koordinaten etwa jede Minute, dazwischen ist der Weg eine Gerade. Nur, solange jemand mit Koordinatenanzeige live war.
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
