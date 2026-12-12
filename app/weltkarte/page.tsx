import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { dayKey, dayStart, shiftDay } from "@/lib/core/days";
import { dMonthFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { PUBLIC_DELAY_DAYS, publicWorld } from "@/lib/world/worldMap";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { WorldMap } from "./WorldMap";
import "./weltkarte.css";

export const metadata: Metadata = {
  title: "Weltkarte",
  description: "Wo auf Craft Attack 14 gespielt wurde: Heatmap, Wege und Zeitraffer aus den Koordinaten in den Streams, für Oberwelt, Nether und End.",
};

async function Inner({ searchParams }: PageProps<"/weltkarte">) {
  const [w, { state }, sp, tiles] = await Promise.all([publicWorld(), loadTracker(), searchParams, loadWorldTiles()]);
  const index = w?.index;
  const days: number[] = [];
  if (index?.n) for (let d = dayKey(index.from * 1000); dayStart(d) <= index.until * 1000; d = shiftDay(d, 1)) days.push(dayStart(d) / 1000);
  const players = (index?.players ?? []).map((p) => ({ ...p, name: state.players[p.id]?.name ?? p.id, uuid: state.players[p.id]?.uuid ?? null }));
  const initial = typeof sp.spieler === "string" && players.some((p) => p.id === sp.spieler && p.n > 0) ? sp.spieler : undefined;
  return (
    <>
      <PageHead eyebrow="Server" title="Weltkarte">
        <p className="lead">
          Wo auf CraftAttack gespielt wurde. Gelesen aus der Koordinatenanzeige unter der Minimap in den Stream-Aufnahmen, alle zehn Sekunden. Zu sehen sind nur
          Spieler, die ihre Koordinaten einblenden, und nur, während sie live waren.
        </p>
        <p>
          Damit niemand sieht, wo gerade gebaut wird, erscheinen Positionen erst nach {PUBLIC_DELAY_DAYS} Tagen
          {index?.n ? <> (bis {dMonthFmt.format(index.until * 1000)})</> : null}. <Link href="/so-funktionierts#weltkarte">So funktioniert’s</Link>
        </p>
      </PageHead>
      <Section tight>
        {!index?.n ? (
          <p>Noch keine Positionen, die alt genug sind.</p>
        ) : (
          <>
            <dl className="grid st-figs">
              <Fig label="Positionen">{num(index.n)}</Fig>
              <Fig label="Spieler">{num(players.filter((p) => p.n > 0).length)}</Fig>
              <Fig label="davon im Nether">{num(index.perDim[1])}</Fig>
              <Fig label="davon im End">{num(index.perDim[2])}</Fig>
            </dl>
            <WorldMap key={initial} endpoint="/weltkarte/daten" n={index.n} days={days} until={index.until} vods={index.vods} players={players} initial={initial} world={tiles && { ...tiles, base: "/weltkarte/kachel" }} />
          </>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/weltkarte">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Server" title="Weltkarte" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
