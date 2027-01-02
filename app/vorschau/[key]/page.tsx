import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview/preview";
import { PREVIEW_PAGES, type PreviewStatus } from "@/lib/preview/previewPages";

export const metadata: Metadata = { title: "Übersicht" };

const GROUPS: [PreviewStatus, string][] = [
  ["offen", "Könnte öffentlich werden"],
  ["versteckt", "Bleibt versteckt"],
  ["werkzeug", "Werkzeuge"],
];

async function Inner({ params }: { params: Promise<{ key: string }> }) {
  const root = await previewGate(params);
  return (
    <>
      <PageHead eyebrow="Vorschau" title="Alle Vorschauen" />
      {GROUPS.map(([status, title]) => (
        <Section key={status} id={status} title={title} tight>
          <ul className="vs-list">
            {PREVIEW_PAGES.filter((p) => p.status === status).map((p) => (
              <li key={p.path}>
                <Link href={`${root}/${p.path}`} prefetch={false}>
                  <strong>{p.title}</strong>
                  <span>{p.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Alle Vorschauen" />}>
      <Inner params={props.params} />
    </Suspense>
  );
}
