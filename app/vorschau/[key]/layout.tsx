import type { Metadata } from "next";
import { LayoutGrid } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { previewGate } from "@/lib/preview/preview";
import "@/components/detail/detail.css";

// Versteckte Vorschau neuer Funktionen: nicht verlinkt, nicht in Suchmaschinen, kein Referrer nach außen
export const metadata: Metadata = {
  title: { default: "Vorschau", template: "%s · Vorschau" },
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

async function All({ params }: { params: Promise<{ key: string }> }) {
  return (
    <Link className="vs-all" href={await previewGate(params)} prefetch={false}>
      <LayoutGrid size={14} aria-hidden /> Alle Vorschauen
    </Link>
  );
}

export default function VorschauLayout({ children, params }: LayoutProps<"/vorschau/[key]">) {
  return (
    <div className="vs">
      <Suspense fallback={null}>
        <All params={params} />
      </Suspense>
      {children}
    </div>
  );
}
