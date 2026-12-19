import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { dayKey, dayStart, isValidDay, shiftDay } from "@/lib/core/days";
import { dMonthFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { publicWorld } from "@/lib/world/worldMap";
import { getWorldMarks } from "@/lib/world/worldMarks";
import type { MarkSel } from "./worldDraw";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { WorldMap } from "./WorldMap";
import "./weltkarte.css";
import "../unterwegs/unterwegs.css";
import { currentPrefix, getPrefixHistory } from "@/lib/players/prefixHistory";

export const metadata: Metadata = {
  title: "Weltkarte",
  description: "Wo auf Craft Attack 14 gespielt wurde: Heatmap, Wege und Zeitraffer aus den Koordinaten in den Streams, für Oberwelt, Nether und End.",
};

async function Inner({ searchParams }: PageProps<"/weltkarte">) {
  const [w, { state }, sp, tiles, marks] = await Promise.all([publicWorld(), loadTracker(), searchParams, loadWorldTiles(), getWorldMarks()]);
  const index = w?.index;
  const days: number[] = [];
  if (index?.n) for (let d = dayKey(index.from * 1000); dayStart(d) <= index.until * 1000; d = shiftDay(d, 1)) days.push(dayStart(d) / 1000);
  const players = (index?.players ?? []).map((p) => ({ ...p, name: state.players[p.id]?.name ?? p.id, uuid: state.players[p.id]?.uuid ?? null }));
  const initial = typeof sp.spieler === "string" && players.some((p) => p.id === sp.spieler && p.n > 0) ? sp.spieler : undefined;
  // Tode und Basen mit dem Index des Spielers in `players`
  const idx = new Map(players.map((p, i) => [p.id, i]));
  const deaths = (marks?.deaths ?? []).flatMap((d) => (idx.has(d.p) ? [{ id: d.id, pl: idx.get(d.p)!, x: d.x, y: d.y, z: d.z, dim: d.dim, t: d.t, text: d.text }] : []));
  const ph = await getPrefixHistory().catch(() => null);
  const pfOf = (id: string) => {
    const k = ph ? currentPrefix(ph, id) : null;
    return k && ph!.styles[k] ? ph!.styles[k] : undefined;
  };
  const bases = (marks?.bases ?? []).flatMap((b) => (idx.has(b.p) ? [{ pl: idx.get(b.p)!, x: b.x, z: b.z, hours: b.hours, days: b.days, pf: pfOf(b.p) }] : []));
  // Angesteuerte Stelle: ?tod=<Ereignis>, ?basis=<Spieler> oder ?x=&z=(&dim=)
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const di = one("tod") ? deaths.findIndex((d) => d.id === one("tod")) : -1;
  const bi = one("basis") ? bases.findIndex((b) => players[b.pl].id === one("basis")) : -1;
  const fx = Number(one("x")), fz = Number(one("z"));
  const focus: { x: number; z: number; dim: number; sel?: MarkSel } | undefined =
    di >= 0
      ? { x: deaths[di].x, z: deaths[di].z, dim: deaths[di].dim, sel: { kind: "tod", i: di } }
      : bi >= 0
        ? { x: bases[bi].x, z: bases[bi].z, dim: 0, sel: { kind: "basis", i: bi } }
        : Number.isFinite(fx) && Number.isFinite(fz) && one("x") && one("z")
          ? { x: fx, z: fz, dim: [0, 1, 2].includes(Number(one("dim"))) ? Number(one("dim")) : 0 }
          : undefined;
  // ?tag=YYYY-MM-DD: nur diesen Tag zeigen (Links von Zeitstrahl, Treffen, Ingame-Chat)
  const dayIdx = isValidDay(one("tag")) ? days.indexOf(dayStart(one("tag")!) / 1000) : -1;
  const pick = players
    .filter((p) => p.n > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "de"))
    .map((p) => ({ id: p.id, name: p.name, uuid: p.uuid ?? undefined }));
  return (
    <>
      <PageHead eyebrow="Server" title="Weltkarte">
        <p className="lead">
          Wo auf CraftAttack gespielt wurde.{" "}
          <Explain label="Woher die Positionen kommen">
            Gelesen aus der Koordinatenanzeige unter der Minimap in den Stream-Aufnahmen, alle zehn Sekunden. Zu sehen sind nur Spieler, die ihre Koordinaten
            einblenden, und nur, während sie live waren.
          </Explain>
        </p>
        <p>
          {index?.n ? <>Stand {dMonthFmt.format(index.until * 1000)}. </> : null}<Link href="/so-funktionierts#weltkarte">So funktioniert’s</Link>
        </p>
      </PageHead>
      <Section tight>
        {!index?.n ? (
          <p>Noch keine Positionen.</p>
        ) : (
          <>
            <PlayerMemory value={initial ?? null} known={pick.map((p) => p.id)} />
            <div className="uw-pick">
              <PlayerPickNav players={pick} value={initial ?? null} base="/weltkarte" label="Spieler" />
              {initial && (
                <p className="uw-pick__links">
                  {bases.some((b) => players[b.pl].id === initial) && (
                    <>
                      <Link href={`/weltkarte?spieler=${encodeURIComponent(initial)}&basis=${encodeURIComponent(initial)}`}>Basis zeigen</Link> ·{" "}
                    </>
                  )}
                  <Link href={`/unterwegs?spieler=${encodeURIComponent(initial)}`}>Orte und Treffen</Link> · <Link href={`/tode?spieler=${encodeURIComponent(initial)}`}>Tode</Link>
                </p>
              )}
            </div>
            <dl className="grid st-figs">
              <Fig label="Positionen">{num(index.n)}</Fig>
              <Fig label="Spieler">{num(players.filter((p) => p.n > 0).length)}</Fig>
              <Fig label="davon im Nether">{num(index.perDim[1])}</Fig>
              <Fig label="davon im End">{num(index.perDim[2])}</Fig>
              <Fig label="Basen">{num(bases.length)}</Fig>
              <Fig label="Tode mit Ort" hint="Tode, kurz vor denen die Position im Stream zu sehen war">{num(deaths.length)}</Fig>
            </dl>
            <WorldMap key={`${initial}|${one("tag")}|${one("tod")}|${one("basis")}|${one("x")}|${one("z")}`} endpoint="/weltkarte/daten" n={index.n} days={days} until={index.until} vods={index.vods} players={players} initial={initial} world={tiles && { ...tiles, base: "/weltkarte/kachel" }} deaths={deaths} bases={bases} focus={focus} deathsOn={one("tode") === "1"} initialDay={dayIdx >= 0 ? dayIdx : undefined} />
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
