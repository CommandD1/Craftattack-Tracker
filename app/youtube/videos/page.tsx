import { CalendarClock, Flame, List, ThumbsUp } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import { Section } from "@/components/Section";
import { getYoutubeWeek } from "@/lib/youtube/youtubeAnalyses";
import { FORMATS } from "@/lib/youtube/youtubeFormat";
import type { YtFormat } from "@/lib/youtube/youtubePage";
import { GeradeGeschaut, Interaktion, UploadZeit } from "../auswertungen";
import { Kopf, loadYoutube, Scatter, TopVideos } from "../teile";

export const metadata: Metadata = {
  title: "YouTube-Videos",
  description: "Alle CraftAttack-14-Uploads auf YouTube: was gerade geschaut wird, wann Uploads besser laufen, Likes und Kommentare.",
};

async function Videos({ searchParams }: PageProps<"/youtube/videos">) {
  // erst loadYoutube (ruft connection()), sonst liest der Cache Date.now() beim Vorab-Rendern
  const v = await loadYoutube(searchParams, "/youtube/videos");
  const [week, sp] = await Promise.all([getYoutubeWeek(), searchParams]);
  const art: YtFormat | "alle" = FORMATS.find((f) => f.key === sp.art)?.key ?? "alle";
  return (
    <>
      <Kopf v={v} title="Videos" lead="Alle CraftAttack-Uploads einzeln." kinds={[{ icon: Flame, label: "Gerade geschaut" }, { icon: CalendarClock, label: "Beste Zeit", hint: "Wann Uploads besser laufen" }, { icon: ThumbsUp, label: "Likes und Kommentare" }, { icon: List, label: "Vollständige Liste" }]} />
      <GeradeGeschaut v={v} week={week} />
      <UploadZeit v={v} />
      <Interaktion v={v} />
      <TopVideos v={v} art={art} page={Number(sp.seite) || 1} />
      <Section id="yt-laenge" title="Länge und Aufrufe" tone="paper">
        <p className="yt-lead">Jeder Punkt ein Upload.{v.player ? ` Die von ${v.name(v.player)} sind hervorgehoben.` : ""}</p>
        <Scatter videos={v.all} mark={v.player} name={v.name} />
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/youtube/videos">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="YouTube" title="Videos" />}>
      <Videos {...props} />
    </Suspense>
  );
}
