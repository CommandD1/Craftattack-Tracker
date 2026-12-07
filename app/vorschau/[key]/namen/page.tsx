import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { num } from "@/lib/ui/format";
import { previewGate } from "@/lib/preview/preview";
import { getNamesPage } from "@/lib/players/playerNamesPage";
import { NamesTable } from "./NamesTable";

export const metadata: Metadata = { title: "Namen und Spitznamen" };

async function Inner(props: PageProps<"/vorschau/[key]/namen">) {
  const root = await previewGate(props.params);
  const data = await getNamesPage();
  return (
    <>
      <PageHead eyebrow={<>Vorschau · <Link href={`${root}/short-clips`}>Clips → Shorts</Link> · <Link href={`${root}/fan-pruefung`}>Fan-Kanäle</Link></>} title="Namen und Spitznamen">
        <p className="lead">
          Woran die Teilnehmer in Titeln erkannt werden (Fan-Uploads, die CraftAttack-Prüfung der eigenen Uploads; daraus folgen die Streamer im Ton-Abgleich).
          Spieler-ID, Profilname (craftattack.one), Ingame-Name (Minecraft, aus dem Feed von craftattack.one; fett, wenn er vom Profilnamen abweicht) und Twitch-Login gelten immer; ein Klick auf den Ingame-Namen ändert ihn (ersetzt den aus dem Feed). Automatische Kurzformen lassen sich abschalten, Spitznamen und Abkürzungen hier eintragen.
          Passt ein Wort auf zwei Spieler, zählt es für keinen. Änderungen gelten sofort hier und innerhalb von 2 Minuten für die {num(data.titles.length)} gespeicherten
          Fan-Titel.
        </p>
      </PageHead>
      <Section>
        <NamesTable data={data} endpoint={`${root}/namen/daten`} />
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/namen">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Namen und Spitznamen" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
