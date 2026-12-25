import { Suspense } from "react";
import type { Metadata } from "next";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { PlayerMultiNav } from "@/components/PlayerMultiNav";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { CELL, getBuildSites } from "@/lib/preview/buildSites";
import { num } from "@/lib/ui/format";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { BuildMap, type Site } from "./BuildMap";
import { MINE, MINE_RATIO, RESOURCE, resourceOf } from "@/lib/preview/buildSitesShared";
import "@/app/weltkarte/weltkarte.css";
import "./baustellen.css";

export const metadata: Metadata = { title: "Baustellen-Karte" };

/** Baustelle = Fläche SITE × SITE Blöcke */
const SITE = 128;
const SITES = 12;
/** Abbaugebiet: Fläche MINE × MINE Blöcke, mindestens MINE_MIN abgebaut (mit Ort), gebaut höchstens MINE_RATIO davon */
const MINE_MIN = 2000;
/** Farm oder Abbaustelle: an so vielen Tagen abgebaut (je mindestens 50); aus den Zählern allein nicht zu unterscheiden */
const FARM_DAYS = 6;
/** Darunter (mittlere Höhe beim Abbau): Bergbau unter Tage */
const DEEP_Y = 45;
/** Blockart aus den Top 10 erst ab so vielen bekannten Blöcken im Gebiet */
const KNOWN_MIN = 100;
/** Fundorte je Ressource und Dimension */
const SOURCES = 3;
/** Fundort: gebaut höchstens so viel im Verhältnis zum Abbau */
const SOURCE_RATIO = 0.3;
/** … und mindestens diesem Anteil am Abbau im Gebiet */
const KNOWN_SHARE = 0.03;

async function Inner({ params, searchParams }: PageProps<"/vorschau/[key]/baustellen">) {
  const base = await previewGate(params);
  const [data, { state }, sp, tiles] = await Promise.all([getBuildSites(), loadTracker(), searchParams, loadWorldTiles()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const chosen = typeof sp.spieler === "string" ? [...new Set(sp.spieler.split(",").map((x) => x.trim().toLowerCase()))] : [];
  const head = (
    <PageHead eyebrow="Vorschau" title="Baustellen-Karte">
      <p className="lead">
        Wo gebaut und abgebaut wird.{" "}
        <Explain label="Wie das berechnet wird">
          Der Zuwachs von „Blöcke platziert“ und „abgebaut“ (etwa alle 5 Minuten gemessen) wird auf die Positionen verteilt, an denen der Spieler in der Zeit stand. Die Positionen
          stammen aus den Minimap-Koordinaten in den Streams, also nur, während jemand live war und die Koordinaten zu sehen waren. Raster 32 × 32 Blöcke. Welche Blöcke abgebaut wurden, kommt aus den Top 10 „abgebaut“ der Spieler (seit 21.10.): deren Zuwachs je Blockart wird genauso verteilt; Blockarten außerhalb der Top 10 fehlen.
        </Explain>
      </p>
    </PageHead>
  );
  if (!data?.cells.length)
    return (
      <>
        {head}
        <Section tight>
          <p>Noch keine Daten.</p>
        </Section>
      </>
    );
  const sel = chosen.filter((id) => data.players.includes(id));
  const want = sel.length ? new Set(sel.map((id) => data.players.indexOf(id))) : null;

  // Über die Spieler zusammenfassen: [Tag, Dimension, Zelle x, Zelle z, gebaut, abgebaut]
  const agg = new Map<string, [number, number, number, number, number, number]>();
  // Baustellen: Fläche je Dimension über die ganze Staffel, mit Spielern und Tagen
  const area = new Map<string, { dim: number; ax: number; az: number; placed: number; broken: number; who: Map<number, number>; d0: number; d1: number; sx: number; sz: number; w: number }>();
  const perPlayer = new Map<number, [number, number]>();
  const c = data.cells;
  const mine = new Map<string, { key: string; dim: number; placed: number; broken: number; yb: number; days: Map<number, number>; who: Map<number, number>; sx: number; sz: number }>();
  for (let i = 0; i < c.length; i += 8) {
    const [d, dm, cx, cz, pi, p, b, y] = [c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4], c[i + 5], c[i + 6], c[i + 7]];
    if (want && !want.has(pi)) continue;
    const k = `${d},${dm},${cx},${cz}`;
    const e = agg.get(k) ?? agg.set(k, [d, dm, cx, cz, 0, 0]).get(k)!;
    e[4] += p;
    e[5] += b;
    const ax = Math.floor((cx * CELL) / SITE), az = Math.floor((cz * CELL) / SITE), ak = `${dm},${ax},${az}`;
    const a = area.get(ak) ?? area.set(ak, { dim: dm, ax, az, placed: 0, broken: 0, who: new Map(), d0: d, d1: d, sx: 0, sz: 0, w: 0 }).get(ak)!;
    a.placed += p;
    a.broken += b;
    a.who.set(pi, (a.who.get(pi) ?? 0) + p + b / 10);
    if (p) [a.d0, a.d1] = [Math.min(a.d0, d), Math.max(a.d1, d)];
    a.sx += (cx * CELL + CELL / 2) * (p + 1);
    a.sz += (cz * CELL + CELL / 2) * (p + 1);
    a.w += p + 1;
    const mk = `${dm},${Math.floor((cx * CELL) / MINE)},${Math.floor((cz * CELL) / MINE)}`;
    const mm = mine.get(mk) ?? mine.set(mk, { key: mk, dim: dm, placed: 0, broken: 0, yb: 0, days: new Map(), who: new Map(), sx: 0, sz: 0 }).get(mk)!;
    mm.placed += p;
    mm.broken += b;
    mm.yb += y * b;
    mm.sx += (cx * CELL + CELL / 2) * b;
    mm.sz += (cz * CELL + CELL / 2) * b;
    if (b) mm.days.set(d, (mm.days.get(d) ?? 0) + b);
    if (b) mm.who.set(pi, (mm.who.get(pi) ?? 0) + b);
    const pp = perPlayer.get(pi) ?? perPlayer.set(pi, [0, 0]).get(pi)!;
    pp[0] += p;
    pp[1] += b;
  }
  const cells = [...agg.values()].flat();
  const sites: Site[] = [...area.values()]
    .filter((a) => a.placed > 0)
    .sort((x, y) => y.placed - x.placed)
    .slice(0, SITES * 3)
    .map((a) => ({
      x: Math.round(a.sx / a.w),
      z: Math.round(a.sz / a.w),
      dim: a.dim,
      placed: Math.round(a.placed),
      broken: Math.round(a.broken),
      who: [...a.who].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([pi, v]) => [data.players[pi], Math.round(v)] as [string, number]),
      from: data.days[a.d0],
      to: data.days[a.d1],
    }));
  // je Dimension höchstens SITES
  const shownSites = [0, 1, 2].flatMap((dm) => sites.filter((s) => s.dim === dm).slice(0, SITES));
  // Blockarten je Gebiet (aus den Top 10) und daraus die Art der Ressource
  const areaBlocks = new Map<string, [string, number][]>();
  for (let i = 0; i < data.mineBlocks.length; i += 5) {
    const mb = data.mineBlocks, key = `${mb[i]},${mb[i + 1]},${mb[i + 2]}`;
    (areaBlocks.get(key) ?? areaBlocks.set(key, []).get(key)!).push([data.blocks[mb[i + 3]], mb[i + 4]]);
  }
  const kinds: Record<string, number> = {};
  for (const [key, bl] of areaBlocks) {
    bl.sort((a, b) => b[1] - a[1]);
    // zu wenig bekannt (viel Abbau vor dem 21.10. oder außerhalb der Top 10): keine Aussage
    const known = bl.reduce((a, [, n]) => a + n, 0);
    if (known < KNOWN_MIN || known < (mine.get(key)?.broken ?? 0) * KNOWN_SHARE) continue;
    const g = resourceOf(bl);
    if (g >= 0) kinds[key] = g;
  }
  // Abbaugebiete: viel abgebaut, kaum gebaut; Art aus den Blockarten, sonst aus Dimension, Tiefe und wie oft
  const mines: Site[] = [0, 1, 2].flatMap((dm) =>
    [...mine.values()]
      .filter((m) => m.dim === dm && m.broken >= MINE_MIN && m.placed <= m.broken * MINE_RATIO)
      .sort((x, y) => y.broken - x.broken)
      .slice(0, SITES)
      .map((m) => {
        const area = m.key, bl = areaBlocks.get(area) ?? [], g = kinds[area];
        const y = Math.round(m.yb / m.broken), dayList = [...m.days].filter(([, v]) => v >= 50).map(([d]) => d).sort((a, b) => a - b);
        // Nether auf Höhe 8–22: dort liegt Antiker Schutt (Netherit)
        const guess =
          dm === 1
            ? y >= 8 && y <= 22
              ? "Netherit-Suche"
              : "Nether-Abbau"
            : dm === 2
              ? "Abbau im End"
              : y < DEEP_Y
                ? "Bergbau"
                : dayList.length >= FARM_DAYS
                  ? "Farm oder Abbaustelle"
                  : "Rohstoffe an der Oberfläche";
        const kind = g !== undefined ? RESOURCE[g].label : `${guess} (geschätzt)`;
        return {
          x: Math.round(m.sx / m.broken),
          z: Math.round(m.sz / m.broken),
          dim: dm,
          placed: Math.round(m.placed),
          broken: Math.round(m.broken),
          who: [...m.who].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([pi, v]) => [data.players[pi], Math.round(v)] as [string, number]),
          from: data.days[dayList[0] ?? 0],
          to: data.days[dayList.at(-1) ?? 0],
          kind,
          days: dayList.length,
          y,
          blocks: bl.slice(0, 4).map(([k, n]) => [k, data.blockNames[k] ?? k, n] as [string, string, number]),
        };
      }),
  );
  // Fundorte: je Ressource die Gebiete mit den meisten Blöcken dieser Art (aus den Top 10)
  const sources: Site[] = [0, 1, 2].flatMap((dm) =>
    RESOURCE.flatMap((r, g) =>
      [...areaBlocks]
        // ohne Bauplätze: dort wird gebaut, nicht Rohstoff geholt
        .filter(([key]) => kinds[key] === g && key.startsWith(`${dm},`) && (mine.get(key)?.placed ?? 0) <= (mine.get(key)?.broken ?? 0) * SOURCE_RATIO)
        .map(([key, bl]) => ({ key, bl: bl.filter(([b]) => r.test(b)), m: mine.get(key) }))
        .map((a) => ({ ...a, n: a.bl.reduce((s, [, v]) => s + v, 0) }))
        .sort((a, b) => b.n - a.n)
        .slice(0, SOURCES)
        .map(({ key, bl, m, n }) => {
          const [, mx, mz] = key.split(",").map(Number), at = m && m.broken > 0;
          const dayList = m ? [...m.days].filter(([, v]) => v >= 50).map(([d]) => d).sort((a, b) => a - b) : [];
          return {
            x: at ? Math.round(m.sx / m.broken) : mx * MINE + MINE / 2,
            z: at ? Math.round(m.sz / m.broken) : mz * MINE + MINE / 2,
            dim: dm,
            placed: m ? Math.round(m.placed) : 0,
            // ganzer Abbau im Gebiet (mit Ort); die Blockarten darunter zeigen die Ressource
            broken: at ? Math.round(m.broken) : n,
            who: m ? [...m.who].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([pi, v]) => [data.players[pi], Math.round(v)] as [string, number]) : [],
            from: data.days[dayList[0] ?? 0],
            to: data.days[dayList.at(-1) ?? 0],
            kind: r.label,
            y: at ? Math.round(m.yb / m.broken) : undefined,
            blocks: bl.slice(0, 4).map(([k, v]) => [k, data.blockNames[k] ?? k, v] as [string, string, number]),
          };
        }),
    ),
  );
  const names = Object.fromEntries([...new Set([...shownSites, ...mines, ...sources].flatMap((s) => s.who.map(([id]) => id)))].map((id) => [id, name(id)]));
  const pick = data.players.map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const sum = [...perPlayer.values()].reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
  const pct = (x: [number, number]) => `${Math.round((x[1] / Math.max(1, x[0])) * 100)} %`;
  const builder = [...perPlayer].sort((a, b) => b[1][0] - a[1][0])[0];

  return (
    <>
      {head}
      <Section tone="ink" tight>
        <div className="pick-row">
          <PlayerMultiNav players={pick} selected={sel} path={`${base}/baustellen`} />
        </div>
        <dl className="grid st-figs">
          <Fig tone="white" label="Gebaut mit Ort" hint="Platzierte Blöcke, die einer Position zugeordnet werden konnten">{num(Math.round(sum[0]))}</Fig>
          <Fig tone="white" label="Abgebaut mit Ort">{num(Math.round(sum[1]))}</Fig>
          <Fig tone="white" label="Davon mit Ort" hint={`Anteil aller platzierten bzw. abgebauten Blöcke der Staffel (seit 20.10. bzw. 10.10.), für die es Koordinaten gibt`}>{`${pct(data.cover.placed)} / ${pct(data.cover.broken)}`}</Fig>
          {builder && !sel.length && <Fig tone="white" label="Baut am meisten" hint="Mit Ort, also während Koordinaten im Stream zu sehen waren">{name(data.players[builder[0]])}</Fig>}
        </dl>
      </Section>
      <Section tight>
        <BuildMap cell={CELL} days={data.days} cells={cells} sites={shownSites} mines={mines} sources={sources} kinds={kinds} names={names} endpoint={`${base}/baustellen/feld`} players={sel} world={tiles && { one: tiles.one, eight: tiles.eight, under: tiles.under, base: "/weltkarte/kachel" }} />
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/baustellen">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Baustellen-Karte" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
