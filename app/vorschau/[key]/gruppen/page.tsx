import { redirect } from "next/navigation";
import { Suspense } from "react";
import { previewGate } from "@/lib/preview/preview";

/** Seit der Veröffentlichung unter /verbindungen/entwicklung */
async function Go({ params }: { params: Promise<{ key: string }> }) {
  await previewGate(params);
  redirect("/verbindungen/entwicklung");
  return null;
}

export default function Page(props: PageProps<"/vorschau/[key]/gruppen">) {
  return (
    <Suspense fallback={null}>
      <Go params={props.params} />
    </Suspense>
  );
}
