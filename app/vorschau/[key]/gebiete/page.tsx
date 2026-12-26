import { redirect } from "next/navigation";
import { Suspense } from "react";
import { previewGate } from "@/lib/preview/preview";

/** Seit der Veröffentlichung unter /weltkarte?ebene=gebiete */
async function Go({ params }: { params: Promise<{ key: string }> }) {
  await previewGate(params);
  redirect("/weltkarte?ebene=gebiete#karte");
  return null;
}

export default function Page(props: PageProps<"/vorschau/[key]/gebiete">) {
  return (
    <Suspense fallback={null}>
      <Go params={props.params} />
    </Suspense>
  );
}
