import { PageHead } from "@/components/PageHead";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview/preview";
import { CodeGraph } from "./CodeGraph";
import "./code.css";

export const metadata: Metadata = { title: "Code-Netz" };

async function Inner(props: PageProps<"/vorschau/[key]/projekt/code">) {
  const root = await previewGate(props.params);
  return (
    <>
      <PageHead eyebrow={<>Vorschau · <a href={`${root}/projekt`}>Das Projekt</a></>} title="Code-Netz">
        <p className="lead">
          Der echte Code in drei Stufen: erst die Bereiche, dann der Ablauf einer einzelnen Seite von der Adresse bis zur Tabelle, zuletzt das ganze Netz mit jeder Funktion.
        </p>
      </PageHead>
      <CodeGraph endpoint={`${root}/projekt/code/daten`} />
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/projekt/code">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Code-Netz" />}>
      <Inner {...props} />
    </Suspense>
  );
}
