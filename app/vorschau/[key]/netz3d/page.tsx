import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview/preview";
import { getNet3d } from "@/lib/preview/net3d";
import { Net3dView } from "./Net3dView";
import "./netz3d.css";

export const metadata: Metadata = { title: "Netz in 3D" };

async function Inner(props: PageProps<"/vorschau/[key]/netz3d">) {
  await previewGate(props.params);
  const data = await getNet3d();
  return (
    <>
      <PageHead eyebrow="Vorschau" title="Netz in 3D" tone="amethyst">
        <p className="lead">Die Verbindungen und Gruppen von /verbindungen als Raum zum Drehen.</p>
      </PageHead>
      <Section tone="paper">{data.nodes.length === 0 ? <p>Noch keine Daten.</p> : <Net3dView data={data} />}</Section>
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
