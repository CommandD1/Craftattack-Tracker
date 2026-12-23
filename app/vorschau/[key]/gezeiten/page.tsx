import { Suspense } from "react";
import type { Metadata } from "next";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { getViewerTides } from "@/lib/preview/viewerTides";
import { num } from "@/lib/ui/format";
import { Tides } from "./Tides";
import "./gezeiten.css";

export const metadata: Metadata = { title: "Zuschauer-Gezeiten" };

async function Inner({ params }: PageProps<"/vorschau/[key]/gezeiten">) {
  await previewGate(params);
  const [data, { state }] = await Promise.all([getViewerTides(), loadTracker()]);
  const head = (
    <PageHead eyebrow="Vorschau" title="Zuschauer-Gezeiten">
      <p className="lead">
        Wer wann wie viele Zuschauer auf den Server brachte.{" "}
        <Explain label="Wie das berechnet wird">
          Gleichzeitige Zuschauer aller Streams, die auf dem Server live waren, als Stundenmittel. Jede Schicht ist ein Streamer; einzeln die 16 stärksten des gewählten
          Zeitraums, der Rest grau. Weiße Bögen sind die größten Raids zwischen Spielern.
        </Explain>
      </p>
    </PageHead>
  );
  if (!data)
    return (
      <>
        {head}
        <Section tight>
          <p>Noch keine Daten.</p>
        </Section>
      </>
    );
  const name = (id: string) => state.players[id]?.name ?? id;
  const layers = data.layers.map((l) => ({ ...l, name: name(l.id) }));
  const total = layers.reduce((a, l) => a + l.total, 0);
  // Stunde mit den meisten Zuschauern
  const perHour = new Float64Array(data.hours);
  for (const l of layers) for (let i = 0; i < l.s.length; i += 2) perHour[l.s[i]] += l.s[i + 1];
  let peak = 0, peakAt = 0;
  perHour.forEach((s, h) => {
    if (s > peak) [peak, peakAt] = [s, h];
  });
  const peakFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  const raidsIn = data.raids.length;
  return (
    <>
      {head}
      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig tone="white" label="Zuschauerstunden" hint="Auf dem Server, alle Streams zusammen">{num(total)}</Fig>
          <Fig tone="white" label="Stärkste Stunde" hint={peakFmt.format(data.start + peakAt * 3600_000)}>{num(Math.round(peak))}</Fig>
          <Fig tone="white" label="Größte Schicht" hint={`${num(layers[0].total)} Zuschauerstunden`}>{layers[0].name}</Fig>
          <Fig tone="white" label="Raids zwischen Spielern">{num(raidsIn)}</Fig>
        </dl>
      </Section>
      <Section tight>
        <Tides start={data.start} hours={data.hours} layers={layers} raids={data.raids} />
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/gezeiten">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Zuschauer-Gezeiten" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
