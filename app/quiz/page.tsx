import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { getQuizPool } from "@/lib/quiz/quiz";
import { Quiz } from "./Quiz";
import "./quiz.css";

/** Quiz über CraftAttack 14 aus den Daten des Trackers (Fragen: lib/quiz/quiz.ts, Ablauf: ./Quiz.tsx) */
export const metadata: Metadata = {
  title: "Quiz",
  description: "Wie gut kennst du CraftAttack 14? Fragen zu Spielern, Streams, Toden, Fortschritten und mehr – aus echten Daten.",
};

async function Inner() {
  const { state } = await loadTracker();
  const pool = await getQuizPool(state.players);
  return <Quiz pool={pool} />;
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Community" title="Quiz" figs={0} />}>
      <Inner />
    </Suspense>
  );
}
