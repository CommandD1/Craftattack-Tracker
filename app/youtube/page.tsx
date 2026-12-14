import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import { AufrufeJeTag, Formate, Kanaele, Kennzahlen, Kopf, loadYoutube, Namen, TopVideos, Verlauf } from "./teile";

export const metadata: Metadata = {
  title: "YouTube",
  description: "CraftAttack 14 auf YouTube: Uploads, Aufrufe, Formate und wer wen in Titeln nennt – gesamt oder je Spieler.",
};

/** Reiter „Übersicht“; Videos, Streams und Creator sind eigene Reiter (lib/ui/hubs.ts), Abschnitte in ./teile.tsx */
async function Youtube({ searchParams }: PageProps<"/youtube">) {
  const v = await loadYoutube(searchParams, "/youtube");
  return (
    <>
      <Kopf v={v} />
      <Kennzahlen v={v} />
      <Kanaele v={v} />
      <Verlauf v={v} />
      <AufrufeJeTag v={v} />
      <TopVideos v={v} />
      <Formate v={v} />
      <Namen v={v} />
    </>
  );
}

export default function Page(props: PageProps<"/youtube">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="YouTube" title="YouTube" />}>
      <Youtube {...props} />
    </Suspense>
  );
}
