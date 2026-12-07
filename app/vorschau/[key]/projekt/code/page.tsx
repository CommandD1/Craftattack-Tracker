import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview";
import { CodeGraph } from "./CodeGraph";
import "./code.css";

export const metadata: Metadata = { title: "Code-Netz" };

async function Inner(props: PageProps<"/vorschau/[key]/projekt/code">) {
  const root = await previewGate(props.params);
  return (
    <>
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">
            Vorschau · <a href={`${root}/projekt`}>Das Projekt</a>
          </p>
          <h1 className="t-1">Code-Netz</h1>
          <p className="lead">
            Jeder Punkt ist ein Stück des echten Codes: Funktionen, Objekte, Seiten, Tabellen, Dateien und externe Dienste. Linien zeigen, wer wen aufruft, liest oder
            schreibt. Klick einen Punkt an oder such nach einem Namen.
          </p>
        </div>
      </section>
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
