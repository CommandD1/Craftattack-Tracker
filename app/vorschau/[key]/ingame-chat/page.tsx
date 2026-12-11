import { redirect } from "next/navigation";
import { previewGate } from "@/lib/preview/preview";

/** Seit der Veröffentlichung unter /ingame-chat */
export default async function Page(props: PageProps<"/vorschau/[key]/ingame-chat">) {
  await previewGate(props.params);
  redirect("/ingame-chat");
}
