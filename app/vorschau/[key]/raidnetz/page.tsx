import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { getDb } from "@/lib/core/db";
import { previewGate } from "@/lib/preview/preview";
import { getLiveSessions } from "@/lib/players/liveSessions";
import { VOICE_COLORS } from "@/lib/voice/voiceGantt";
import { RaidNetz, type RaidNetzData } from "./RaidNetz";
import "./raidnetz.css";

export const metadata: Metadata = { title: "Raid-Netz" };

/** Ein Raid gehört zum Stream, der ihn umschließt; so viel Spielraum am Rand (Stream-Ende kommt oft kurz nach dem Raid) */
const SLACK = 15 * 60_000;

/**
 * Raid-Netz der ganzen Staffel: jeder Raid sind zwei Knoten (Raider und Geraideter zur selben Zeit) und eine Kante
 * dazwischen; Knoten desselben Streams sind der Zeit nach verbunden. Die Zeitleiste lässt sich zoomen und schieben.
 */
async function Inner(props: PageProps<"/vorschau/[key]/raidnetz">) {
  const [, { state }] = await Promise.all([previewGate(props.params), loadTracker()]);
  const db = await getDb();
  const [rows, sessions] = await Promise.all([
    db.query<{ at: Date; player: string; value: number | null; target: string; login: string | null }>(
      `SELECT at, player, value, meta->>'raidTargetPlayerId' AS target, meta->>'raidLogin' AS login FROM events
        WHERE type = 'raid' AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL ORDER BY at`,
    ),
    getLiveSessions(),
  ]);
  const raids = rows.rows
    .filter((r) => r.player !== r.target)
    .map((r) => ({ at: r.at.getTime(), from: r.player, to: r.target, viewers: r.value ?? 0, login: r.login ?? r.player }));

  // Zeilen: alle, die an einem Raid beteiligt sind
  const ids = [...new Set(raids.flatMap((r) => [r.from, r.to]))];
  const name = (id: string) => state.players[id]?.name ?? raids.find((r) => r.from === id)?.login ?? id;
  const firstAt = new Map<string, number>();
  for (const r of raids) for (const id of [r.from, r.to]) if (!firstAt.has(id)) firstAt.set(id, r.at);
  let order = [...ids].sort((x, y) => firstAt.get(x)! - firstAt.get(y)!);
  // wer sich oft raidet, rückt zusammen (Schwerpunkt der Raid-Partner), damit die Kanten kurz bleiben
  for (let it = 0; it < 60; it++) {
    const pos = new Map(order.map((id, i) => [id, i]));
    const sum = new Map(order.map((id, i) => [id, [i * 0.5, 0.5]]));
    for (const r of raids) {
      const w = 1 + Math.sqrt(r.viewers) / 30;
      const f = sum.get(r.from)!;
      const t = sum.get(r.to)!;
      f[0] += pos.get(r.to)! * w;
      f[1] += w;
      t[0] += pos.get(r.from)! * w;
      t[1] += w;
    }
    const key = (id: string) => sum.get(id)![0] / sum.get(id)![1];
    order = [...order].sort((x, y) => key(x) - key(y));
  }
  // danach Nachbarn tauschen, solange die gewichtete Länge aller Raid-Kanten sinkt
  const idx = new Map(order.map((id, i) => [id, i]));
  const wt = new Map<string, number>();
  for (const r of raids) {
    const [x, y] = [idx.get(r.from)!, idx.get(r.to)!].sort((p, q) => p - q);
    wt.set(`${x}|${y}`, (wt.get(`${x}|${y}`) ?? 0) + 1 + Math.sqrt(r.viewers) / 30);
  }
  const pairs = [...wt].map(([k, w]) => [...k.split("|").map(Number), w]);
  const near: [number, number][][] = order.map(() => []);
  for (const [x, y, w] of pairs) {
    near[x].push([y, w]);
    near[y].push([x, w]);
  }
  const at = order.map((_, i) => i); // Knoten → Platz
  const cost = (v: number) => near[v].reduce((s, [u, w]) => s + w * Math.abs(at[v] - at[u]), 0);
  const slot = order.map((_, i) => i); // Platz → Knoten
  for (let pass = 0; pass < 200; pass++) {
    let better = false;
    for (let p = 0; p + 1 < slot.length; p++) {
      const [u, v] = [slot[p], slot[p + 1]];
      const before = cost(u) + cost(v);
      [at[u], at[v]] = [p + 1, p];
      if (cost(u) + cost(v) < before - 1e-9) {
        [slot[p], slot[p + 1]] = [v, u];
        better = true;
      } else [at[u], at[v]] = [p, p + 1];
    }
    if (!better) break;
  }
  order = slot.map((i) => order[i]);
  const lane = new Map(order.map((id, i) => [id, i]));

  // Streams je Spieler, damit Knoten desselben Streams verbunden werden können
  const now = Date.now();
  const streams = new Map<string, [number, number][]>();
  for (const s of sessions) {
    if (!lane.has(s.player)) continue;
    const list = streams.get(s.player) ?? [];
    list.push([Date.parse(s.start), s.end ? Date.parse(s.end) : now]);
    streams.set(s.player, list);
  }
  const streamOf = (id: string, t: number) => {
    const list = streams.get(id) ?? [];
    let best = -1;
    let bestD = Infinity;
    list.forEach(([a, b], i) => {
      const d = t < a ? a - t : t > b ? t - b : 0;
      if (d <= SLACK && d < bestD) [best, bestD] = [i, d];
    });
    return best;
  };

  // Knoten: [Zeit, Zeile, Stream-Nr. (-1 = unbekannt)]; Raid: [Knoten von, Knoten zu, Zuschauer]
  const nodes: [number, number, number][] = [];
  const edges: [number, number, number][] = [];
  for (const r of raids) {
    const a = nodes.push([r.at, lane.get(r.from)!, streamOf(r.from, r.at)]) - 1;
    const b = nodes.push([r.at, lane.get(r.to)!, streamOf(r.to, r.at)]) - 1;
    edges.push([a, b, r.viewers]);
  }
  // Stream-Kanten: Knoten desselben Streams der Zeit nach
  const groups = new Map<string, number[]>();
  nodes.forEach(([, l, s], i) => {
    if (s < 0) return;
    const k = `${l}|${s}`;
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });
  const links: [number, number][] = [];
  for (const list of groups.values()) {
    list.sort((x, y) => nodes[x][0] - nodes[y][0]);
    for (let i = 1; i < list.length; i++) links.push([list[i - 1], list[i]]);
  }

  const data: RaidNetzData = {
    lanes: order.map((id, i) => ({ id, name: name(id), color: VOICE_COLORS[i % VOICE_COLORS.length], player: !!state.players[id] })),
    nodes,
    raids: edges,
    links,
  };

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Raid-Netz">
        <p className="lead">
          Alle Raids der Staffel auf einer Zeitleiste. Jeder Raid hat zwei Knoten, einen beim Raider (Ring) und einen beim Geraideten (Punkt), verbunden durch eine lila Kante,
          so dick wie die Zuschauer, die er mitbringt. Knoten, die zum selben Stream gehören, sind in der Farbe des Streamers verbunden. Mausrad zoomt die Zeit, mit
          Umschalt die Zeilen, Ziehen verschiebt. Ein Klick auf einen Knoten hebt den Streamer hervor, ein Klick auf einen Raid öffnet den Moment im Treffpunkt.
        </p>
      </PageHead>
      <Section tight>
        {raids.length ? <RaidNetz data={data} /> : <p>Noch keine Raids.</p>}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/raidnetz">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Raid-Netz" />}>
      <Inner {...props} />
    </Suspense>
  );
}
