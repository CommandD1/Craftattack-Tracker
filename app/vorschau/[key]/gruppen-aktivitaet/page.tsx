import { redirect } from "next/navigation";
import { Suspense } from "react";
import { previewGate } from "@/lib/preview/preview";

/** Seit der Veröffentlichung unter /verbindungen/aktivitaet */
async function Go({ params }: { params: Promise<{ key: string }> }) {
  await previewGate(params);
  redirect("/verbindungen/aktivitaet");
  return null;
}

export default function Page(props: PageProps<"/vorschau/[key]/gruppen-aktivitaet">) {
  return (
    <Suspense fallback={null}>
      <Go params={props.params} />
    </Suspense>
  );
}
