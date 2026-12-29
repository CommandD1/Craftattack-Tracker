import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { Explain } from "@/components/Explain";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { getCommutes } from "@/lib/preview/commutes";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { CommuteMap } from "./CommuteMap";
import "./pendel.css";

export const metadata: Metadata = { title: "Pendelströme" };

async function Inner(props: PageProps<"/vorschau/[key]/pendel">) {
  await previewGate(props.params);
  const [{ state }, data, tiles] = await Promise.all([loadTracker(), getCommutes(), loadWorldTiles()]);
  if (!data) return <p>Keine Koordinaten.</p>;
  const ids = new Set([...data.edges.flatMap((e) => e.who.map(([p]) => p)), ...data.nodes.flatMap((n) => n.owners)]);
  const names = Object.fromEntries([...ids].map((id) => [id, state.players[id]?.name ?? id]));
  const walkers = new Set(data.edges.flatMap((e) => e.who.map(([p]) => p)));
  const pick = [...walkers].map((id) => ({ id, name: names[id], uuid: state.players[id]?.uuid ?? undefined, alias: state.players[id]?.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const total = data.edges.reduce((s, e) => s + e.trips, 0);
  const nether = data.edges.reduce((s, e) => s + e.nether, 0);

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Pendelströme" tone="grass">
        <p className="lead">Welche Wege zwischen Basen und Treffpunkten am häufigsten gegangen werden.</p>
      </PageHead>
      <Section tone="paper">
        <CommuteMap nodes={data.nodes} edges={data.edges} names={names} tiles={tiles?.eight ?? []} tileBase="/weltkarte/kachel" v={tiles?.v ?? 0} pick={pick} />
        <Explain>
          {total.toLocaleString("de-DE")} Wege, davon {nether.toLocaleString("de-DE")} durch den Nether. Ein Weg = an einem Ort (höchstens 96 Blöcke
          entfernt), danach am anderen, ohne Lücke über 20 Min. in den Koordinaten. Orte: Basen und benannte Orte von Gustafs Karte aus der Servertour, für Spieler ohne Marker ihr häufigster Ort, dazu Plätze, an denen
          viele Spieler waren. Ohne Spielerwahl nur die 60 häufigsten Wege. Nur, solange jemand mit Koordinatenanzeige live war.
        </Explain>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/pendel">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
