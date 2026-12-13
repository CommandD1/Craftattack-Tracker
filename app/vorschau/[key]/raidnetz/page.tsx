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
import { layoutPieces } from "./anordnung";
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
  const [res, sessions] = await Promise.all([
    db.query<{ at: Date; player: string; value: number | null; target: string; login: string | null }>(
      `SELECT at, player, value, meta->>'raidTargetPlayerId' AS target, meta->>'raidLogin' AS login FROM events
        WHERE type = 'raid' AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL ORDER BY at`,
    ),
    getLiveSessions(),
  ]);
  const raids = res.rows
    .filter((r) => r.player !== r.target)
    .map((r) => ({ at: r.at.getTime(), from: r.player, to: r.target, viewers: r.value ?? 0, login: r.login ?? r.player }));

  // Streamer (Farbe fest je Streamer, Zeilen gibt es je Stream)
  const ids = [...new Set(raids.flatMap((r) => [r.from, r.to]))];
  const pIdx = new Map(ids.map((id, i) => [id, i]));
  const name = (id: string) => state.players[id]?.name ?? raids.find((r) => r.from === id)?.login ?? id;

  // Streams je Spieler, damit Knoten desselben Streams verbunden werden können
  const now = Date.now();
  const streams = new Map<string, [number, number][]>();
  for (const s of sessions) {
    if (!pIdx.has(s.player)) continue;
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

  // Stücke: ein Stream eines Streamers (ohne erkannten Stream: der einzelne Knoten)
  const pieceKey = new Map<string, number>();
  const pieces: { a: number; b: number; player: number }[] = [];
  const pieceOf = (id: string, t: number) => {
    const st = streamOf(id, t);
    const k = st < 0 ? `${id}|t${t}` : `${id}|${st}`;
    let i = pieceKey.get(k);
    if (i === undefined) {
      i = pieces.push({ a: t, b: t, player: pIdx.get(id)! }) - 1;
      pieceKey.set(k, i);
    }
    pieces[i].a = Math.min(pieces[i].a, t);
    pieces[i].b = Math.max(pieces[i].b, t);
    return i;
  };
  // Knoten: [Zeit, Stück]; Raid: [Knoten von, Knoten zu, Zuschauer]
  const nodes: [number, number][] = [];
  const edges: [number, number, number][] = [];
  for (const r of raids) {
    const a = nodes.push([r.at, pieceOf(r.from, r.at)]) - 1;
    const b = nodes.push([r.at, pieceOf(r.to, r.at)]) - 1;
    edges.push([a, b, r.viewers]);
  }
  const { row, rows, crossings } = layoutPieces(
    pieces,
    edges.map(([a, b, v]) => [nodes[a][1], nodes[b][1], 1 + Math.sqrt(v) / 30, nodes[a][0]]),
  );
  // Stream-Kanten: Knoten desselben Stücks der Zeit nach
  const groups = new Map<number, number[]>();
  nodes.forEach(([, p], i) => groups.set(p, [...(groups.get(p) ?? []), i]));
  const links: [number, number][] = [];
  for (const list of groups.values()) {
    list.sort((x, y) => nodes[x][0] - nodes[y][0]);
    for (let i = 1; i < list.length; i++) if (nodes[list[i]][0] > nodes[list[i - 1]][0]) links.push([list[i - 1], list[i]]);
  }

  const data: RaidNetzData = {
    players: ids.map((id, i) => ({ id, name: name(id), color: VOICE_COLORS[i % VOICE_COLORS.length] })),
    pieces: pieces.map((p, i) => [row[i], p.player]),
    rows,
    nodes,
    raids: edges,
    links,
  };

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Raid-Netz">
        <p className="lead">
          Alle Raids der Staffel auf einer Zeitleiste. Jeder Raid hat zwei Knoten, einen beim Raider (Ring) und einen beim Geraideten (Punkt), verbunden durch eine lila Kante,
          so dick wie die Zuschauer, die er mitbringt. Knoten, die zum selben Stream gehören, sind in der Farbe des Streamers verbunden. Jeder Stream ist ein Stück auf einer Zeile; Stücke auf derselben Zeile überschneiden sich nie, kein Raid geht durch einen anderen Stream, und wer sich raidet, liegt nah beieinander. Zeilen, die im gezeigten Zeitraum leer sind, werden ausgeblendet. Ein Streamer kann deshalb über die Staffel auf verschiedenen Zeilen auftauchen. Namen erscheinen beim Überfahren. Mausrad zoomt die Zeit, mit
          Umschalt die Zeilen, Ziehen verschiebt. Ein Klick auf einen Knoten hebt alle Streams des Streamers hervor, ein Klick auf einen Raid öffnet den Moment im Treffpunkt.
        </p>
      </PageHead>
      <Section tight>
        {raids.length ? <RaidNetz data={data} /> : <p>Noch keine Raids.</p>}
        {crossings > 0 && (
          <p className="rn__note">
            {crossings} von {raids.length} Raids ließen sich nicht ohne Kreuzung mit einem anderen Stream legen.
          </p>
        )}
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
