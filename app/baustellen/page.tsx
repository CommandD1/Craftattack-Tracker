import { redirect } from "next/navigation";
import { Suspense } from "react";

/** Seit 26.12. eine Ebene der Weltkarte; ?spieler= bleibt erhalten */
async function Go({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams({ ebene: "baustellen" });
  if (typeof sp.spieler === "string") q.set("spieler", sp.spieler);
  redirect(`/weltkarte?${q}#karte`);
  return null;
}

export default function Page(props: PageProps<"/baustellen">) {
  return (
    <Suspense fallback={null}>
      <Go searchParams={props.searchParams} />
    </Suspense>
  );
}
