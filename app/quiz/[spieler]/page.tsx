import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { getState } from "@/lib/core/store";
import type { PlayerState } from "@/lib/core/types";
import { buildPlayerQuiz } from "@/lib/quiz/playerQuiz";
import { PlayerQuiz } from "./PlayerQuiz";
import "../quiz.css";

/**
 * Quiz über einen Spieler (/quiz/<spieler>): gedacht für den Streamer selbst, der seine Zahlen schätzt. Jeder Aufruf
 * baut eine neue Runde (scripts/cached-server.mjs speichert die Seite nicht). Fragen: lib/quiz/playerQuiz.ts.
 */

/** Spieler über ID, Profilname oder Twitch-Namen, ohne Groß-/Kleinschreibung */
function findPlayer(players: Record<string, PlayerState>, raw: string): PlayerState | undefined {
  const k = decodeURIComponent(raw).toLowerCase();
  return players[k] ?? Object.values(players).find((p) => p.name.toLowerCase() === k || p.twitchLogin?.toLowerCase() === k);
}

export async function generateMetadata({ params }: PageProps<"/quiz/[spieler]">): Promise<Metadata> {
  await connection();
  const { spieler } = await params;
  const p = findPlayer((await getState()).players, spieler);
  // Jede Runde ist neu gemischt und wird nicht zwischengespeichert: nicht in Suchmaschinen
  return { title: p ? `Quiz: ${p.name}` : "Quiz", description: p ? `Wie gut kennt ${p.name} die eigenen CraftAttack-Zahlen?` : undefined, robots: { index: false } };
}

async function Inner({ params }: { params: PageProps<"/quiz/[spieler]">["params"] }) {
  const { spieler } = await params;
  const { state } = await loadTracker();
  const p = findPlayer(state.players, spieler);
  if (!p) notFound();
  const questions = await buildPlayerQuiz(p.id, state.players);
  return <PlayerQuiz player={{ id: p.id, name: p.name, uuid: p.uuid }} questions={questions} />;
}

export default function Page({ params }: PageProps<"/quiz/[spieler]">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Quiz" title="Wie gut kennst du dich?" figs={0} />}>
      <Inner params={params} />
    </Suspense>
  );
}
