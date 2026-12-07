import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { ChatReview } from "@/app/vorschau/[key]/chat/ChatReview";
import { bundleHead, loadChatReview, type ChatKind } from "@/lib/preview/chatReview";

const ART: Record<string, ChatKind> = { fortschritt: "advancement", fortschritte: "advancement", chat: "chat", tod: "death", beitritt: "join", verlassen: "leave", wegpunkt: "waypoint" };
import { previewGate } from "@/lib/preview/preview";

export const metadata: Metadata = { title: "Ingame-Chat aufräumen" };

async function Inner(props: PageProps<"/vorschau/[key]/chat">) {
  const root = await previewGate(props.params);
  const [data, sp] = await Promise.all([loadChatReview(), props.searchParams]);
  const initialKind = typeof sp.art === "string" ? ART[sp.art] : undefined;
  return (
    <>
      <PageHead eyebrow="Vorschau · Rückblick-Video" title="Ingame-Chat aufräumen">
        <p className="lead">
          Der VOD-Scan liest den Ingame-Chat per Texterkennung. Der Chat ist serverweit gleich, deshalb steht dieselbe Zeile
          in vielen Streams gleichzeitig – jede Lesung mit anderen Fehlern. Lesungen eines Ereignisses sind hier
          zusammengefasst. Übrig sind Ereignisse, bei denen der Spieler nicht sicher ist, gebündelt nach dem gelesenen
          Namen: eine Wahl gilt für alle Ereignisse mit diesem Namen, auch für künftige Scans. Einzelne Ereignisse lassen
          sich darunter abweichend zuordnen. Wie gut die Erkennung insgesamt ist: <Link href={`${root}/chat/qualitaet`}>Chat-Qualität</Link>; alle gelesenen Namen je Spieler: <Link href={`${root}/chat/namen`}>Ingame-Namen</Link>.
        </p>
      </PageHead>
      <Section>
        {data ? (
          <ChatReview
            made={data.made}
            stats={data.stats}
            players={data.players}
            bundles={data.bundles.map(bundleHead)}
            endpoint={`${root}/chat/daten`}
            initialKind={initialKind}
          />
        ) : (
          <p>Noch keine Daten vom Scan.</p>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/chat">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Ingame-Chat aufräumen" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
