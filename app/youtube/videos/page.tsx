import { CalendarClock, Flame, List } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import { Section } from "@/components/Section";
import { pageTab, PageTabs, tabHref } from "@/components/PageTabs";
import { getYoutubeWeek } from "@/lib/youtube/youtubeAnalyses";
import { FORMATS } from "@/lib/youtube/youtubeFormat";
import type { YtFormat } from "@/lib/youtube/youtubePage";
import { GeradeGeschaut, UploadZeit } from "../auswertungen";
import { Kopf, loadYoutube, Scatter, TopVideos } from "../teile";

export const metadata: Metadata = {
  title: "YouTube-Videos",
  description: "Alle CraftAttack-14-Uploads auf YouTube: was gerade geschaut wird und wann Uploads besser laufen.",
};

const TABS = [
  { key: "uploads", label: "Uploads", icon: List, hint: "Alle Uploads, nach Art gefiltert", anchors: ["yt-top"] },
  { key: "geschaut", label: "Gerade geschaut", icon: Flame, hint: "Welche Uploads gerade neue Aufrufe bekommen", anchors: ["yt-woche"] },
  { key: "erfolg", label: "Was läuft", icon: CalendarClock, hint: "Wann und wie lang Uploads besser laufen", anchors: ["yt-zeit", "yt-laenge"] },
] as const;

async function Videos({ searchParams }: PageProps<"/youtube/videos">) {
  // erst loadYoutube (ruft connection()), sonst liest der Cache Date.now() beim Vorab-Rendern
  const v = await loadYoutube(searchParams, "/youtube/videos");
  const sp = await searchParams;
  const tab = pageTab(TABS, sp.ansicht);
  const week = tab === "geschaut" ? await getYoutubeWeek() : null;
  const art: YtFormat | "alle" = FORMATS.find((f) => f.key === sp.art)?.key ?? "alle";
  return (
    <>
      <Kopf v={v} title="Videos" lead="Alle CraftAttack-Uploads einzeln." pickBase={tabHref("/youtube/videos", TABS, tab)} />
      <Section tone="paper" tight>
        <PageTabs path="/youtube/videos" tabs={TABS} value={tab} keep={{ spieler: v.player }} />
      </Section>
      {tab === "uploads" && <TopVideos v={v} art={art} page={Number(sp.seite) || 1} />}
      {week && <GeradeGeschaut v={v} week={week} />}
      {tab === "erfolg" && (
        <>
          <UploadZeit v={v} />
          <Section id="yt-laenge" title="Länge und Aufrufe" tone="paper">
            <p className="yt-lead">Jeder Punkt ein Upload.{v.player ? ` Die von ${v.name(v.player)} sind hervorgehoben.` : ""}</p>
            <Scatter videos={v.all} mark={v.player} name={v.name} />
          </Section>
        </>
      )}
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
