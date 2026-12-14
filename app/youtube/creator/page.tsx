import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import { SubsSection } from "../SubsSection";
import { Bonus, CreatorTabelle, Einnahmen, Kopf, loadYoutube } from "../teile";

export const metadata: Metadata = {
  title: "YouTube-Creator",
  description: "Die CraftAttack-14-Teilnehmer auf YouTube: Aufrufe je Creator, Abozuwachs, geschätzte Einnahmen und ob sich CraftAttack gelohnt hat.",
};

async function Creator({ searchParams }: PageProps<"/youtube/creator">) {
  const v = await loadYoutube(searchParams, "/youtube/creator");
  return (
    <>
      <Kopf v={v} title="Creator" lead="Die Teilnehmer als YouTuber: Aufrufe je Creator, Abozuwachs, geschätzte Werbeeinnahmen und ob CraftAttack mehr Aufrufe bringt als ihre übrigen Uploads." />
      <CreatorTabelle v={v} />
      <SubsSection subs={v.subsHist} channels={v.data.channels} players={v.creators} player={v.player} who={(id) => v.who(id)} name={v.name} />
      <Einnahmen v={v} />
      <Bonus v={v} />
    </>
  );
}

export default function Page(props: PageProps<"/youtube/creator">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="YouTube" title="Creator" />}>
      <Creator {...props} />
    </Suspense>
  );
}
