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
          Gleichzeitige Zuschauer aller Streams, die auf dem Server live waren, als Stundenmittel. Jede Schicht ist eine Stream-Sitzung, bunt die 16 stärksten Streamer des
          gewählten Zeitraums, der Rest grau. Die Sitzungen liegen so, dass Raider und Ziel beim Raid aneinandergrenzen: Ein Raid ist ein Band mit Farbverlauf von der
          einen in die andere Schicht.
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
  const totals = data.totals;
  const names = Object.fromEntries(Object.keys(totals).map((id) => [id, state.players[id]?.name ?? id]));
  const total = Object.values(totals).reduce((x, y) => x + y, 0);
  const perHour = new Float64Array(data.hours);
  for (const pc of data.pieces) pc.v.forEach((v, i) => (perHour[pc.a + i] += v));
  let peak = 0, peakAt = 0;
  perHour.forEach((s, h) => {
    if (s > peak) [peak, peakAt] = [s, h];
  });
  const best = Object.entries(totals).sort((x, y) => y[1] - x[1])[0];
  const peakFmt = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  const fit = data.raids.length - data.blocked;
  return (
    <>
      {head}
      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig tone="white" label="Zuschauerstunden" hint="Auf dem Server, alle Streams zusammen">{num(total)}</Fig>
          <Fig tone="white" label="Stärkste Stunde" hint={peakFmt.format(data.start + peakAt * 3600_000)}>{num(Math.round(peak))}</Fig>
          <Fig tone="white" label="Meiste Zuschauer" hint={`${num(best[1])} Zuschauerstunden`}>{names[best[0]]}</Fig>
          <Fig tone="white" label="Raids als Übergang" hint={`Raider und Ziel beide live auf dem Server: ${num(data.raids.length)} der ${num(data.allRaids)} Raids zwischen Spielern; ${num(fit)} davon grenzen beim Raid lückenlos aneinander`}>{`${num(fit)} / ${num(data.raids.length)}`}</Fig>
        </dl>
      </Section>
      <Section tight>
        <Tides start={data.start} hours={data.hours} pieces={data.pieces} totals={totals} names={names} raids={data.raids} />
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
