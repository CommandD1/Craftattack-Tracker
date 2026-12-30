import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { Explain } from "@/components/Explain";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Head } from "@/components/Head";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { getCommutes } from "@/lib/preview/commutes";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { CommuteMap, type MapEdge, type MapNode, type MapSeg } from "./CommuteMap";
import "./pendel.css";

export const metadata: Metadata = { title: "Pendelströme" };

/** Raster, auf das die Wege gelegt werden (Blöcke); gleiche Abschnitte vieler Reisen werden so ein Strang */
const GRID = 40;
/** Ohne Spielerwahl: Abschnitte erst ab so vielen Reisen, höchstens so viele */
const MIN_SEG = 3;
const MAX_SEG = 3000;
/** Verbindungen (Luftlinie) ohne Spielerwahl */
const TOP_EDGES = 80;

async function Inner(props: PageProps<"/vorschau/[key]/pendel">) {
  const root = await previewGate(props.params);
  const [sp, { state }, data, tiles] = await Promise.all([props.searchParams, loadTracker(), getCommutes(), loadWorldTiles()]);
  if (!data) return <p>Keine Koordinaten.</p>;
  const base = `${root}/pendel`;
  const name = (id: string) => state.players[id]?.name ?? id;
  const walkers = new Map<string, number>();
  for (const t of data.trips) walkers.set(t.p, (walkers.get(t.p) ?? 0) + 1);
  const me = typeof sp.spieler === "string" && walkers.has(sp.spieler) ? sp.spieler : null;
  const trips = me ? data.trips.filter((t) => t.p === me) : data.trips;

  // Wege: Abschnitte auf das Raster gelegt, je Reise einmal gezählt
  const q = (v: number) => Math.round(v / GRID);
  const segs = new Map<string, MapSeg>();
  const edges = new Map<string, MapEdge & { whoM: Map<string, number> }>();
  for (const t of trips) {
    const r = t.route, seen = new Set<string>();
    let nether = false;
    for (let i = 3; i < r.length; i += 3) {
      const a: [number, number] = [q(r[i - 3]), q(r[i - 2])], b: [number, number] = [q(r[i]), q(r[i + 1])];
      if (a[0] === b[0] && a[1] === b[1]) continue;
      const nh = r[i - 1] === 1 || r[i + 2] === 1;
      nether ||= nh;
      const [u, v] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a];
      const k = `${u[0]}|${u[1]}|${v[0]}|${v[1]}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const s = segs.get(k) ?? segs.set(k, [u[0] * GRID, u[1] * GRID, v[0] * GRID, v[1] * GRID, 0, 0]).get(k)!;
      s[4]++;
      if (nh) s[5]++;
    }
    const [a, b] = t.a < t.b ? [t.a, t.b] : [t.b, t.a];
    const k = `${a}|${b}`;
    const e = edges.get(k) ?? edges.set(k, { a, b, trips: 0, nether: 0, who: [], whoM: new Map() }).get(k)!;
    e.trips++;
    if (nether) e.nether++;
    e.whoM.set(t.p, (e.whoM.get(t.p) ?? 0) + 1);
  }
  const segList = [...segs.values()].filter((s) => me || s[4] >= MIN_SEG).sort((x, y) => y[4] - x[4]).slice(0, MAX_SEG);
  const edgeList = [...edges.values()]
    .map(({ whoM, ...e }) => ({ ...e, who: [...whoM].sort((x, y) => y[1] - x[1]).slice(0, 6) }))
    .sort((x, y) => y.trips - x.trips)
    .slice(0, me ? 200 : TOP_EDGES);
  const used = new Set(edgeList.flatMap((e) => [e.a, e.b]));
  // Basen mit Kopf auch ohne Reise zeigen, wenn kein Spieler gewählt ist
  const nodes: MapNode[] = data.nodes.map((n, i) => ({
    x: n.x,
    z: n.z,
    kind: n.kind,
    label: n.label,
    heads: n.owners.slice(0, 2).map((id) => ({ id, uuid: state.players[id]?.uuid ?? null })),
    show: used.has(i) || (!me && n.kind === "base" && n.owners.length > 0),
  }));
  const portals = me ? [] : data.portals.slice(0, 40);
  const names = Object.fromEntries([...new Set(edgeList.flatMap((e) => e.who.map(([p]) => p)))].map((id) => [id, name(id)]));
  const pick = [...walkers.keys()].map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid ?? undefined, alias: state.players[id]?.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const netherTrips = edgeList.reduce((s, e) => s + e.nether, 0);
  const total = trips.length;

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Pendelströme" tone="grass">
        <p className="lead">Welche Wege zwischen Basen und Treffpunkten wirklich genommen werden.</p>
      </PageHead>
      <Section tone="paper">
        <div className="pd-bar">
          <PlayerPickNav players={pick} value={me} base={base} />
          <Link href={`${root}/trampelpfade`} className="btn btn--small" prefetch={false}>
            Trampelpfade
          </Link>
        </div>
        <CommuteMap nodes={nodes} segs={segList} edges={edgeList} portals={portals} names={names} tiles={tiles?.eight ?? []} tileBase="/weltkarte/kachel" v={tiles?.v ?? 0} />
        <Explain>
          {total.toLocaleString("de-DE")} Reisen{me ? ` von ${name(me)}` : ""}, {netherTrips.toLocaleString("de-DE")} davon durch den Nether. Reise = an einem Ort
          (höchstens 96 Blöcke entfernt), danach am anderen, ohne Lücke über 20 Min. und ohne längeren Halt dazwischen. Wege = die Koordinaten
          dazwischen (etwa jede Minute), Nether ×8 auf die Oberwelt gelegt. Orte: Basen und Orte von Gustafs Karte aus der Servertour, sonst
          der häufigste Ort eines Spielers, Plätze vieler Spieler und Halte, an denen mehrere Spieler unterwegs standen. Nur, solange jemand
          mit Koordinatenanzeige live war.
        </Explain>
      </Section>
      <Section tone="paper" title="Häufigste Reisen">
        <ol className="pd-list">
          {edgeList.slice(0, 20).map((e) => (
            <li key={`${e.a}-${e.b}`}>
              <b>{data.nodes[e.a].label}</b> ↔ <b>{data.nodes[e.b].label}</b>
              <span>
                {e.trips} × {e.nether ? `· ${Math.round((e.nether / e.trips) * 100)} % Nether ` : ""}
                {!me &&
                  e.who.slice(0, 4).map(([p]) => <Head key={p} id={p} uuid={state.players[p]?.uuid} name={name(p)} size={18} />)}
              </span>
            </li>
          ))}
        </ol>
      </Section>
      {portals.length > 0 && (
        <Section tone="paper" title="Nether-Portale">
          <ol className="pd-list">
            {portals.slice(0, 12).map((o) => (
              <li key={`${o.x}|${o.z}`}>
                <b>{o.label}</b>
                <span>
                  {o.uses} × benutzt · {o.players} Spieler · {o.x} / {o.z}
                </span>
              </li>
            ))}
          </ol>
        </Section>
      )}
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
