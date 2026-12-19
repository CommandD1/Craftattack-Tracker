import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview/preview";
import { loadPrefixData, loadPrefixLabels } from "@/lib/preview/prefixes";
import { dmTimeFmt } from "@/lib/ui/dateFormats";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PrefixEditor } from "./PrefixEditor";
import "./praefixe.css";

export const metadata: Metadata = { title: "Ingame-Präfixe" };

async function Inner(props: PageProps<"/vorschau/[key]/praefixe">) {
  const root = await previewGate(props.params);
  const [data, labels] = await Promise.all([loadPrefixData(), loadPrefixLabels()]);
  return (
    <div className="pf">
      <PageHead eyebrow="Vorschau · Ingame-Chat" title="Ingame-Präfixe">
        <p className="lead">
          Wer trug wann welches <code>[Präfix]</code> vor dem Namen? Oben die echten Präfixe mit Farbe festlegen, darunter verlesene Schreibweisen zuordnen,
          unten den Verlauf je Spieler prüfen und Zeiträume von Hand setzen. ▶ und Klick auf ein Tagesfeld öffnen die Stelle im Twitch-VOD, um die Farbe zu vergleichen (VODs älter als ~60 Tage sind gelöscht). Alles speichert sofort.
          {data ? ` Lesungen bis ${dmTimeFmt.format(new Date(data.made))} Uhr.` : ""}
        </p>
      </PageHead>
      <Section>
        {!data ? (
          <p>Noch keine Daten (~/craftattack-stats: node scripts/chat/export-chat-prefixes.mjs).</p>
        ) : (
          <PrefixEditor data={data} initial={labels} endpoint={`${root}/praefixe/daten`} />
        )}
      </Section>
    </div>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/praefixe">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
