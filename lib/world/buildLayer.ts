import "server-only";
import { CELL, getBuildSites } from "../preview/buildSites";
import { createSwrCache } from "../core/swrCache";
import { publicWorld } from "./worldMap";
import { BUILD_CATS, MINE, MINE_RATIO, RESOURCE, catOf, resourceOf } from "../preview/buildSitesShared";

/**
 * Ebene „Baustellen“ der Weltkarte (/weltkarte?ebene=baustellen, früher eigene Seite /baustellen): aus den Zellen
 * von lib/preview/buildSites.ts je Ansicht zusammengefasst (Tag, Dimension, Zelle), dazu größte Baustellen,
 * Abbaugebiete und Fundorte je Ressource. Wird erst geladen, wenn die Ebene eingeschaltet wird (Route /weltkarte/ebene).
 */
export type Site = { x: number; z: number; dim: number; placed: number; broken: number; who: [string, number][]; from: string; to: string; kind?: string; days?: number; y?: number; blocks?: [string, string, number][]; cat?: number };
export interface BuildLayer {
  cell: number;
  days: string[];
  /** je Eintrag 8 Zahlen: Tag-Index, Dimension, Zelle x, Zelle z, gebaut, abgebaut, mittlere Höhe beim Bauen, beim Abbau */
  cells: number[];
  /** größte Baustellen (meiste gebaut, Höhe beim Bauen) */
  sites: Site[];
  mines: Site[];
  sources: Site[];
  /**
   * Anteile der Kategorien (BUILD_CATS) je Gebiet „dim,mx,mz“ (MINE Blöcke) aus den Top 10: Paare [Kategorie, Anteil
   * in Promille], gebaut und abgebaut je für sich 1000. Fehlt eine Seite, ist ihre Art unbekannt.
   */
  cats: Record<string, number[]>;
  /** gebaut / abgebaut mit Ort über alle (gewählten) Spieler */
  sum: [number, number];
}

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

/** Ergebnis je Datenstand und Spielerauswahl (die Rechnung dauert etwa eine halbe Sekunde) */
const swr = createSwrCache("world/buildLayer", { maxEntries: 6, idleMs: 60 * 60_000 });

export async function loadBuildLayer(chosen: string[]): Promise<BuildLayer | null> {
  const w = await publicWorld();
  if (!w) return null;
  return swr(`${w.index.until}:${w.index.n}|${[...chosen].sort().join(",")}`, 60 * 60_000, () => computeBuildLayer(chosen));
}

async function computeBuildLayer(chosen: string[]): Promise<BuildLayer | null> {
  const data = await getBuildSites();
  if (!data?.cells.length) return null;
  const sel = chosen.filter((id) => data.players.includes(id));
  const want = sel.length ? new Set(sel.map((id) => data.players.indexOf(id))) : null;

  // Über die Spieler zusammenfassen: [Tag, Dimension, Zelle x, Zelle z, gebaut, abgebaut]
  // dazu Summen Höhe × gebaut und Höhe × abgebaut
  const agg = new Map<string, [number, number, number, number, number, number, number, number]>();
  // Baustellen: Fläche je Dimension über die ganze Staffel, mit Spielern und Tagen
  const area = new Map<string, { dim: number; ax: number; az: number; placed: number; broken: number; who: Map<number, number>; whoB: Map<number, number>; d0: number; d1: number; b0: number; b1: number; sx: number; sz: number; w: number; bx: number; bz: number; yp: number; yb: number }>();
  const perPlayer = new Map<number, [number, number]>();
  const c = data.cells;
  const mine = new Map<string, { key: string; dim: number; placed: number; broken: number; yb: number; days: Map<number, number>; who: Map<number, number>; sx: number; sz: number }>();
  for (let i = 0; i < c.length; i += 9) {
    const [d, dm, cx, cz, pi, p, b, y, yP] = [c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4], c[i + 5], c[i + 6], c[i + 7], c[i + 8]];
    if (want && !want.has(pi)) continue;
    const k = `${d},${dm},${cx},${cz}`;
    const e = agg.get(k) ?? agg.set(k, [d, dm, cx, cz, 0, 0, 0, 0]).get(k)!;
    e[4] += p;
    e[5] += b;
    e[6] += yP * p;
    e[7] += y * b;
    const ax = Math.floor((cx * CELL) / SITE), az = Math.floor((cz * CELL) / SITE), ak = `${dm},${ax},${az}`;
    const a = area.get(ak) ?? area.set(ak, { dim: dm, ax, az, placed: 0, broken: 0, who: new Map(), whoB: new Map(), d0: d, d1: d, b0: d, b1: d, sx: 0, sz: 0, w: 0, bx: 0, bz: 0, yp: 0, yb: 0 }).get(ak)!;
    a.placed += p;
    a.broken += b;
    a.yp += yP * p;
    a.yb += y * b;
    a.who.set(pi, (a.who.get(pi) ?? 0) + p + b / 10);
    if (b) a.whoB.set(pi, (a.whoB.get(pi) ?? 0) + b);
    if (p) [a.d0, a.d1] = [Math.min(a.d0, d), Math.max(a.d1, d)];
    if (b) [a.b0, a.b1] = [Math.min(a.b0, d), Math.max(a.b1, d)];
    a.bx += (cx * CELL + CELL / 2) * b;
    a.bz += (cz * CELL + CELL / 2) * b;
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
  const cells = [...agg.values()].flatMap(([d, dm, cx, cz, p, b, yp, yb]) => [d, dm, cx, cz, Math.round(p), Math.round(b), p > 0 ? Math.round(yp / p) : 0, b > 0 ? Math.round(yb / b) : 0]);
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
      y: Math.round(a.yp / a.placed),
    }));
  // je Dimension höchstens SITES
  const shownSites = [0, 1, 2].flatMap((dm) => sites.filter((s) => s.dim === dm).slice(0, SITES));
  // Blockarten je Gebiet (aus den Top 10) und daraus die Art der Ressource
  const byArea = (mb: number[]) => {
    const m = new Map<string, [string, number][]>();
    for (let i = 0; i < mb.length; i += 5) {
      const key = `${mb[i]},${mb[i + 1]},${mb[i + 2]}`;
      (m.get(key) ?? m.set(key, []).get(key)!).push([data.blocks[mb[i + 3]], mb[i + 4]]);
    }
    return m;
  };
  const areaBlocks = byArea(data.mineBlocks), areaPlaced = byArea(data.placeBlocks);
  // Kategorien je Gebiet: nur wenn genug Blöcke bekannt sind (Top 10 erst seit 21.10., sonst „Art unbekannt“)
  const cats: Record<string, number[]> = {};
  for (const [side, src] of [["p", areaPlaced], ["b", areaBlocks]] as const)
    for (const [key, bl] of src) {
      const known = bl.reduce((a, [, n]) => a + n, 0), m = mine.get(key);
      if (!m || known < KNOWN_MIN || known < (side === "p" ? m.placed : m.broken) * KNOWN_SHARE) continue;
      const sum = new Map<number, number>();
      for (const [b, n] of bl) sum.set(catOf(side, b), (sum.get(catOf(side, b)) ?? 0) + n);
      const out = (cats[key] ??= []);
      for (const [ci, n] of sum) if (n * 1000 >= known) out.push(ci, Math.round((n / known) * 1000));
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
            cat: BUILD_CATS.findIndex((c) => c.key === `b-${r.key}`),
            y: at ? Math.round(m.yb / m.broken) : undefined,
            blocks: bl.slice(0, 4).map(([k, v]) => [k, data.blockNames[k] ?? k, v] as [string, string, number]),
          };
        }),
    ),
  );
  const sum = [...perPlayer.values()].reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]) as [number, number];
  return { cell: CELL, days: data.days, cells, sites: shownSites, mines, sources, cats, sum };
}
