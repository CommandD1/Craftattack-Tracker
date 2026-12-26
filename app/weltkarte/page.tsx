import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerMultiNav } from "@/components/PlayerMultiNav";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { dayKey, dayStart, isValidDay, shiftDay } from "@/lib/core/days";
import { dMonthFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { publicWorld } from "@/lib/world/worldMap";
import { getWorldMarks } from "@/lib/world/worldMarks";
import { getWorldTravel } from "@/lib/world/worldTravel";
import type { MarkSel } from "./worldDraw";
import { LAYER_KEYS, type LayerKey } from "./layers";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { WorldMap } from "./WorldMap";
import "./weltkarte.css";
import "../unterwegs/unterwegs.css";
import { currentPrefix, getPrefixHistory } from "@/lib/players/prefixHistory";

export const metadata: Metadata = {
  title: "Weltkarte",
  description: "Wo auf Craft Attack 14 gespielt wurde: Heatmap, Wege und Zeitraffer aus den Koordinaten in den Streams, für Oberwelt, Nether und End – dazu Gebiete, Bauplätze und Baustellen.",
};

async function Inner({ searchParams }: PageProps<"/weltkarte">) {
  const [w, { state }, sp, tiles, marks] = await Promise.all([publicWorld(), loadTracker(), searchParams, loadWorldTiles(), getWorldMarks()]);
  const index = w?.index;
  const dayKeys: string[] = [];
  if (index?.n) for (let d = dayKey(index.from * 1000); dayStart(d) <= index.until * 1000; d = shiftDay(d, 1)) dayKeys.push(d);
  const players = (index?.players ?? []).map((p) => ({ ...p, name: state.players[p.id]?.name ?? p.id, uuid: state.players[p.id]?.uuid ?? null }));
  // Mehrere Spieler: `spieler=a,b`
  const chosen = typeof sp.spieler === "string" ? [...new Set(sp.spieler.split(",").map((x) => x.trim().toLowerCase()))] : [];
  const sel = chosen.filter((id) => players.some((p) => p.id === id && p.n > 0));
  const initial = sel.length === 1 ? sel[0] : undefined;
  // Tagesregler: mit Spielerwahl nur Tage, an denen einer der Gewählten Positionen hat (und ein per ?tag= gewählter Tag)
  const want = typeof sp.tag === "string" ? sp.tag : null;
  const mine = sel.length ? new Set(((await getWorldTravel())?.players ?? []).filter((p) => sel.includes(p.id)).flatMap((p) => p.berlinDays)) : null;
  const shownKeys = mine && mine.size ? dayKeys.filter((d) => mine.has(d) || d === want) : dayKeys;
  const days = shownKeys.map((d) => dayStart(d) / 1000);
  const ends = mine && mine.size ? shownKeys.map((d) => dayStart(shiftDay(d, 1)) / 1000) : undefined;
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
  // ?ebene=gebiete,baustellen: Ebenen von Anfang an (Weiterleitung von /gebiete und /baustellen)
  const layersOn = (one("ebene") ?? "").split(",").filter((k): k is LayerKey => (LAYER_KEYS as string[]).includes(k));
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
      {!index?.n ? (
        <Section tight>
          <p>Noch keine Positionen.</p>
        </Section>
      ) : (
        <>
          <Section tone="ink" tight>
            <PlayerMemory value={sel[0] ?? null} known={pick.map((p) => p.id)} />
            <div className="pick-row">
              <PlayerMultiNav players={pick} selected={sel} path="/weltkarte" />
              {initial && (
                <p className="pick-row__links">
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
              <Fig tone="white" label="Positionen" href="#karte">{num(index.n)}</Fig>
              <Fig tone="white" label="Spieler" href={`/unterwegs${sel.length ? `?spieler=${encodeURIComponent(sel.join(","))}` : ""}#spieler`}>{num(players.filter((p) => p.n > 0).length)}</Fig>
              <Fig tone="white" label="Nether / End" href={`/unterwegs${sel.length ? `?spieler=${encodeURIComponent(sel.join(","))}` : ""}#spieler`} hint="Positionen im Nether bzw. im End">{`${num(index.perDim[1])} / ${num(index.perDim[2])}`}</Fig>
              <Fig tone="white" label="Basen · Tode mit Ort" href={`/unterwegs${sel.length ? `?spieler=${encodeURIComponent(sel.join(","))}` : ""}#karte`} hint="Tode mit Ort: kurz vor dem Tod war die Position im Stream zu sehen">{`${num(bases.length)} · ${num(deaths.length)}`}</Fig>
            </dl>
          </Section>
          <Section tight anchor="karte">
            <WorldMap key={`${sel.join(",")}|${one("tag")}|${one("tod")}|${one("basis")}|${one("x")}|${one("z")}`} endpoint="/weltkarte/daten" n={index.n} days={days} ends={ends} until={index.until} vods={index.vods} players={players} initial={sel} world={tiles && { ...tiles, base: "/weltkarte/kachel" }} deaths={deaths} bases={bases} focus={focus} deathsOn={one("tode") === "1"} initialDay={dayIdx >= 0 ? dayIdx : undefined} layersOn={layersOn} />
          </Section>
        </>
      )}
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
