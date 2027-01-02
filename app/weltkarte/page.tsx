import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Explain } from "@/components/Explain";
import { House, MapPin, Skull } from "lucide-react";
import { PageHead } from "@/components/PageHead";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerMultiNav } from "@/components/PlayerMultiNav";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { dayKey, dayStart, isValidDay, shiftDay } from "@/lib/core/days";
import { dMonthFmt } from "@/lib/ui/dateFormats";
import { publicWorld } from "@/lib/world/worldMap";
import { getWorldMarks } from "@/lib/world/worldMarks";
import { getWorldTravel } from "@/lib/world/worldTravel";
import type { MarkSel, Mode } from "./worldDraw";
import { LAYER_KEYS, type LayerKey } from "./layers";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { territoriesAt } from "@/lib/preview/territories";
import { BUILDINGS, buildingCenter } from "@/lib/world/buildings";
import { WorldMap } from "./WorldMap";
import "./weltkarte.css";
import "../unterwegs/unterwegs.css";
import { currentPrefix, getPrefixHistory } from "@/lib/players/prefixHistory";

export const metadata: Metadata = {
  title: "Weltkarte",
  description: "Wo auf Craft Attack 14 gespielt wurde: Heatmap, Wege und Zeitraffer aus den Koordinaten in den Streams, für Oberwelt, Nether und End – dazu Gebiete, Bauplätze und Baustellen.",
};

/** Ganzes Bauwerk im Bild: je größer der Umriss, desto weiter weg */
function buildingFocus(i: number) {
  const { poly } = BUILDINGS[i];
  const size = (o: number) => Math.max(...poly.filter((_, k) => k % 2 === o)) - Math.min(...poly.filter((_, k) => k % 2 === o));
  const [x, z] = buildingCenter(BUILDINGS[i]);
  return { x, z, dim: 0, k: Math.max(0.3, Math.min(1.5, 260 / Math.max(size(0), size(1)))) };
}

async function Inner({ searchParams }: PageProps<"/weltkarte">) {
  const [w, { state }, sp, tiles, marks, terrAt] = await Promise.all([publicWorld(), loadTracker(), searchParams, loadWorldTiles(), getWorldMarks(), territoriesAt()]);
  const index = w?.index;
  const dayKeys: string[] = [];
  if (index?.n) for (let d = dayKey(index.from * 1000); dayStart(d) <= index.until * 1000; d = shiftDay(d, 1)) dayKeys.push(d);
  const players = (index?.players ?? []).map((p) => ({ ...p, name: state.players[p.id]?.name ?? p.id, uuid: state.players[p.id]?.uuid ?? null }));
  // Spieler ohne Positionen, aber mit Basis aus der Servertour: hinten anhängen (die Punkte zählen nur die vorderen)
  for (const b of marks?.bases ?? []) if (!players.some((p) => p.id === b.p) && state.players[b.p]) players.push({ id: b.p, n: 0, name: state.players[b.p].name, uuid: state.players[b.p].uuid ?? null });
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
  const bases = (marks?.bases ?? []).flatMap((b) => (idx.has(b.p) ? [{ pl: idx.get(b.p)!, x: b.x, z: b.z, hours: b.hours, days: b.days, tour: b.src === "tour", note: b.note, pf: pfOf(b.p) }] : []));
  // Angesteuerte Stelle: ?tod=<Ereignis>, ?basis=<Spieler>, ?bauwerk=<id> oder ?x=&z=(&dim=)
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const di = one("tod") ? deaths.findIndex((d) => d.id === one("tod")) : -1;
  const bi = one("basis") ? bases.findIndex((b) => players[b.pl].id === one("basis")) : -1;
  const wi = one("bauwerk") ? BUILDINGS.findIndex((b) => b.id === one("bauwerk")) : -1;
  const fx = Number(one("x")), fz = Number(one("z"));
  const focus: { x: number; z: number; dim: number; k?: number; sel?: MarkSel } | undefined =
    di >= 0
      ? { x: deaths[di].x, z: deaths[di].z, dim: deaths[di].dim, sel: { kind: "tod", i: di } }
      : bi >= 0
        ? { x: bases[bi].x, z: bases[bi].z, dim: 0, sel: { kind: "basis", i: bi } }
        : wi >= 0
          ? buildingFocus(wi)
          : Number.isFinite(fx) && Number.isFinite(fz) && one("x") && one("z")
          ? { x: fx, z: fz, dim: [0, 1, 2].includes(Number(one("dim"))) ? Number(one("dim")) : 0 }
          : undefined;
  // ?tag=YYYY-MM-DD: nur diesen Tag zeigen (Links von Zeitstrahl, Treffen, Ingame-Chat)
  // ?ebene=gebiete,baustellen: Ebenen von Anfang an (Weiterleitung von /gebiete und /baustellen)
  const layersOn = (one("ebene") ?? "").split(",").filter((k): k is LayerKey => (LAYER_KEYS as string[]).includes(k));
  if (wi >= 0 && !layersOn.includes("bauwerke")) layersOn.push("bauwerke");
  // ?ansicht=heat,ways,lapse (oder „keine“) und ?dim=1|2: von der Karte selbst in die Adresse geschrieben
  const viewsOn = one("ansicht") ? (one("ansicht")!.split(",").filter((k) => ["heat", "ways", "lapse"].includes(k)) as Mode[]) : undefined;
  const initialDim = [1, 2].includes(Number(one("dim"))) ? Number(one("dim")) : undefined;
  // ?zeit=von_bis schreibt die Karte selbst und geht vor ?tag=
  const [za, zb] = (one("zeit") ?? "").split("_");
  const range = isValidDay(za) && isValidDay(zb) ? [shownKeys.findIndex((d) => d >= za), shownKeys.findLastIndex((d) => d <= zb)] : isValidDay(want ?? undefined) ? [shownKeys.indexOf(want!), shownKeys.indexOf(want!)] : [-1, -1];
  const initialRange: [number, number] | undefined = range[0] >= 0 && range[1] >= range[0] ? [range[0], range[1]] : undefined;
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
            Gelesen aus der Koordinatenanzeige unter der Minimap in den Stream-Aufnahmen, etwa einmal pro Minute. Zu sehen sind nur Spieler, die ihre Koordinaten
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
          {/* Spielerwahl hell direkt über der Karte wie auf den anderen Seiten (früher dunkles Band) */}
          <Section tight anchor="karte">
            <PlayerMemory value={sel[0] ?? null} known={pick.map((p) => p.id)} />
            <div className="pick-row">
              <PlayerMultiNav players={pick} selected={sel} path="/weltkarte" />
              {initial && (
                <p className="pick-row__links wm-picklinks">
                  {bases.some((b) => players[b.pl].id === initial) && (
                    <Link href={`/weltkarte?spieler=${encodeURIComponent(initial)}&basis=${encodeURIComponent(initial)}`} title="Basis auf der Karte zeigen" aria-label="Basis zeigen"><House size={18} aria-hidden /></Link>
                  )}
                  <Link href={`/unterwegs?spieler=${encodeURIComponent(initial)}`} title="Orte und Treffen" aria-label="Orte und Treffen"><MapPin size={18} aria-hidden /></Link>
                  {deaths.some((d) => players[d.pl].id === initial) && (
                    <Link href={`/tode?spieler=${encodeURIComponent(initial)}`} title="Tode" aria-label="Tode"><Skull size={18} aria-hidden /></Link>
                  )}
                </p>
              )}
            </div>
            <WorldMap key={`${sel.join(",")}|${one("tag")}|${one("tod")}|${one("basis")}|${one("x")}|${one("z")}`} endpoint={`/weltkarte/daten?v=${Date.parse(index.at)}`} n={index.n} days={days} ends={ends} until={index.until} vods={index.vods} players={players} initial={sel} world={tiles && { ...tiles, base: "/weltkarte/kachel" }} deaths={deaths} bases={bases} focus={focus} deathsOn={one("tode") === "1"} initialRange={initialRange} building={wi} basesOn={one("basen") ? one("basen") === "1" : undefined} landOn={one("land") !== "0"} layersOn={layersOn} viewsOn={viewsOn} initialDim={initialDim} terrDay={terrAt && terrAt / 1000 < index.until - 86_400 ? dMonthFmt.format(terrAt) : undefined} />
          </Section>
        </>
      )}
    </>
  );
}

export default function Page(props: PageProps<"/weltkarte">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Server" title="Weltkarte" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
