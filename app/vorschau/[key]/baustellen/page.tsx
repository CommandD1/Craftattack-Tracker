import { redirect } from "next/navigation";
import { Suspense } from "react";
import { previewGate } from "@/lib/preview/preview";

/** Seit der Veröffentlichung unter /weltkarte?ebene=baustellen */
async function Go({ params }: { params: Promise<{ key: string }> }) {
  await previewGate(params);
  redirect("/weltkarte?ebene=baustellen#karte");
  return null;
}

export default function Page(props: PageProps<"/vorschau/[key]/baustellen">) {
  return (
    <Suspense fallback={null}>
      <Go params={props.params} />
    </Suspense>
  );
}
