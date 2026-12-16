import type { ComponentProps } from "react";
import type { SparkPoint } from "@/lib/players/sparkSeries";
import { packSpark } from "@/lib/ui/sparkPack";
import { SparklineChart } from "./SparklineChart";

/**
 * Kleine Verlaufskurve mit Hover (Zeitpunkt und Wert). Aus Server- und Client-Komponenten nutzbar: dünnt die Punkte
 * auf die Breite aus und schickt sie gepackt an die Zeichnung, statt hunderte Objekte ins HTML zu schreiben.
 */
export function Sparkline({ points, ...rest }: Omit<ComponentProps<typeof SparklineChart>, "data"> & { points: SparkPoint[] }) {
  return <SparklineChart {...rest} data={packSpark(points, rest.width ?? 300)} />;
}
