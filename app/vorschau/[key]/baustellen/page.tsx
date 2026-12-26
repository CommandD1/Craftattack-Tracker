import { redirect } from "next/navigation";
import { Suspense } from "react";
import { previewGate } from "@/lib/preview/preview";

/** Seit der Veröffentlichung unter /baustellen */
async function Go({ params }: { params: Promise<{ key: string }> }) {
  await previewGate(params);
  redirect("/baustellen");
  return null;
}

export default function Page(props: PageProps<"/vorschau/[key]/baustellen">) {
  return (
    <Suspense fallback={null}>
      <Go params={props.params} />
    </Suspense>
  );
}
