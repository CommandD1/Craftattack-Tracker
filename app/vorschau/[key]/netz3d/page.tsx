import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview/preview";
import { CommunityExplorer } from "@/app/verbindungen/CommunityExplorer";
import { getDailyNetwork } from "@/lib/community/connections";
import { packDaily } from "@/lib/community/dailyNetwork";
import { seasonResolution } from "@/lib/community/explorerFilter";
import { SETTINGS_DEFAULTS } from "@/lib/community/communitySettings";
import { caModeOf } from "@/lib/players/onlineSpans";
import "./netz3d.css";

export const metadata: Metadata = { title: "Netz in 3D" };

/**
 * Netz in 3D (Vorschau): der Explorer von /verbindungen mit derselben Seitenleiste (Zeitraum, Daten, Verteilung,
 * Filter, Gruppen; im Browser gespeichert und mit /verbindungen geteilt), das Hauptbild als drehbarer Raum.
 */
async function Inner(props: PageProps<"/vorschau/[key]/netz3d">) {
  await connection();
  const [, sp] = await Promise.all([previewGate(props.params), props.searchParams]);
  const ca = caModeOf(sp);
  const [all, cur] = await Promise.all([getDailyNetwork(), getDailyNetwork(ca)]);
  const focus = typeof sp.spieler === "string" && all.nodes.some((n) => n.id === sp.spieler) ? sp.spieler : "";
  const groups = sp.gruppen === "1" ? true : sp.gruppen === "0" ? false : null;
  return (
    <>
      <PageHead eyebrow="Vorschau" title="Netz in 3D" tone="amethyst">
        <p className="lead">Die Verbindungen von /verbindungen als Raum zum Drehen.</p>
      </PageHead>
      <Section tone="paper">
        <CommunityExplorer
          nodes={all.nodes}
          initialDaily={packDaily(cur.daily)}
          initialResolution={seasonResolution(all.nodes, cur.daily, SETTINGS_DEFAULTS)}
          initialView="netz"
          initialCa={ca}
          initialFocus={focus}
          initialGroups={groups}
          variant="3d"
        />
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/netz3d">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
