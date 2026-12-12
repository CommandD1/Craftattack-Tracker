import { Suspense } from "react";
import type { Metadata } from "next";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { dayKey, dayStart, shiftDay } from "@/lib/core/days";
import { previewGate } from "@/lib/preview/preview";
import { loadWorldIndex } from "@/lib/world/worldMap";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { num } from "@/lib/ui/format";
import { WorldMap } from "@/app/weltkarte/WorldMap";
import "@/app/weltkarte/weltkarte.css";

export const metadata: Metadata = { title: "Weltkarte" };

async function Inner(props: PageProps<"/vorschau/[key]/weltkarte">) {
  const root = await previewGate(props.params);
  const [index, { state }, tiles] = await Promise.all([loadWorldIndex(), loadTracker(), loadWorldTiles()]);
  const days: number[] = [];
  if (index) for (let d = dayKey(index.from * 1000); dayStart(d) <= index.until * 1000; d = shiftDay(d, 1)) days.push(dayStart(d) / 1000);
  return (
    <>
      <PageHead eyebrow="Vorschau" title="Weltkarte">
        <p className="lead">
          Wo auf CraftAttack gespielt wurde, gelesen aus den Koordinaten unter der Minimap in den Streams. Nur Spieler, die sie
          einblenden, und nur während sie live waren.
        </p>
      </PageHead>
      <Section tight>
        {!index ? (
          <p>Noch keine Daten (scripts/chat/export-worldmap.mjs im Videoprojekt).</p>
        ) : (
          <>
            <dl className="grid st-figs">
              <Fig label="Positionen">{num(index.n)}</Fig>
              <Fig label="Spieler">{num(index.players.length)}</Fig>
              <Fig label="davon im Nether">{num(index.perDim[1])}</Fig>
              <Fig label="davon im End">{num(index.perDim[2])}</Fig>
            </dl>
            <WorldMap
              endpoint={`${root}/weltkarte/daten`}
              n={index.n}
              days={days}
              until={index.until}
              vods={index.vods}
              world={tiles && { ...tiles, base: "/weltkarte/kachel" }}
              players={index.players.map((p) => ({ ...p, name: state.players[p.id]?.name ?? p.id, uuid: state.players[p.id]?.uuid ?? null }))}
            />
          </>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/weltkarte">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Weltkarte" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
