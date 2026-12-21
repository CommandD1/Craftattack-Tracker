import { MonitorPlay, Scissors, Timer } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import { StreamZuVideo } from "../auswertungen";
import { Kopf, LiveVergleich, loadYoutube, StreamVods, VideoStreams } from "../teile";

export const metadata: Metadata = {
  title: "YouTube und Twitch-Streams",
  description: "CraftAttack-14-Streams auf YouTube: hochgeladene Twitch-Streams, aus welchem Stream ein Video stammt, wie schnell es erscheint, Live-Zeit auf beiden Plattformen.",
};

async function Streams({ searchParams }: PageProps<"/youtube/streams">) {
  const v = await loadYoutube(searchParams, "/youtube/streams");
  return (
    <>
      <Kopf v={v} title="Streams" lead="Was von den Twitch-Streams auf YouTube landet." kinds={[{ icon: MonitorPlay, label: "Stream-VODs", hint: "Hochgeladene Streams zum Nachschauen" }, { icon: Scissors, label: "Geschnittene Videos", hint: "Aus welchem Stream ein Video stammt" }, { icon: Timer, label: "Wie schnell", hint: "Zeit vom Stream bis zum Upload" }]} />
      <StreamVods v={v} />
      <StreamZuVideo v={v} />
      <VideoStreams v={v} />
      <LiveVergleich v={v} />
    </>
  );
}

export default function Page(props: PageProps<"/youtube/streams">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="YouTube" title="Streams" />}>
      <Streams {...props} />
    </Suspense>
  );
}
