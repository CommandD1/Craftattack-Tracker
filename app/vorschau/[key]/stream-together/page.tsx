import { redirect } from "next/navigation";
import { Suspense } from "react";
import { previewGate } from "@/lib/preview/preview";

/** Seit der Veröffentlichung unter /twitch/gemeinsam */
async function Go({ params }: { params: Promise<{ key: string }> }) {
  await previewGate(params);
  redirect("/twitch/gemeinsam");
  return null;
}

export default function Page(props: PageProps<"/vorschau/[key]/stream-together">) {
  return (
    <Suspense fallback={null}>
      <Go params={props.params} />
    </Suspense>
  );
}
