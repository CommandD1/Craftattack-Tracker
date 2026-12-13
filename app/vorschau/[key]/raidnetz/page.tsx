import { redirect } from "next/navigation";
import { Suspense } from "react";
import { previewGate } from "@/lib/preview/preview";

/** Seit der Veröffentlichung unter /raids */
async function Go({ params }: { params: Promise<{ key: string }> }) {
  await previewGate(params);
  redirect("/raids#netz");
  return null;
}

export default function Page(props: PageProps<"/vorschau/[key]/raidnetz">) {
  return (
    <Suspense fallback={null}>
      <Go params={props.params} />
    </Suspense>
  );
}
