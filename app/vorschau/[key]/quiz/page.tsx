import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { getQuizPool } from "@/lib/preview/quiz";
import { Quiz } from "./Quiz";
import "./quiz.css";

export const metadata: Metadata = { title: "Quiz", robots: { index: false } };

async function Inner(props: PageProps<"/vorschau/[key]/quiz">) {
  const [, { state }] = await Promise.all([previewGate(props.params), loadTracker()]);
  const pool = await getQuizPool(state.players);
  return <Quiz pool={pool} />;
}

export default function Page(props: PageProps<"/vorschau/[key]/quiz">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Quiz" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
