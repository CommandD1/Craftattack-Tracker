import { Suspense } from "react";
import type { Metadata } from "next";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { loadTerritories, type Claim } from "@/lib/preview/territories";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { TerritoryMap } from "./TerritoryMap";
import "@/app/weltkarte/weltkarte.css";
import "./gebiete.css";

export const metadata: Metadata = { title: "Gebiete" };

/** Bauplatz gilt als „wie geplant“, wenn einer der Eingetragenen dort mindestens so viele Verweil-Punkte hat (sonst „andere“, wenn jemand anderes so viele hat) */
const OWN_MIN = 30;

type Verdict = "plan" | "other" | "empty";
const VERDICT: Record<Verdict, string> = { plan: "Wie geplant", other: "Andere zogen ein", empty: "Blieb leer" };

async function Inner({ params }: PageProps<"/vorschau/[key]/gebiete">) {
  await previewGate(params);
  const [data, { state }, tiles] = await Promise.all([loadTerritories(), loadTracker(), loadWorldTiles()]);
  const head = (
    <PageHead eyebrow="Vorschau" title="Gebiete">
      <p className="lead">
        Wer wo wohnt – und was vor dem Start geplant war.{" "}
        <Explain label="Wie das berechnet wird">
          Gebiet: 64 × 64-Felder, in denen ein Spieler an mindestens 2 Tagen verweilt (Minimap-Koordinaten aus den Streams, höchstens 24 Blöcke Bewegung in 150 s, also keine Durchreise) und
          mindestens die Hälfte aller Verweil-Punkte im Feld stellt. Spawn ausgenommen. Spieler ohne Koordinaten im Stream fehlen; ihre bekannten Orte sind rot markiert. Geplant: die vor dem
          Start eingezeichneten Bauplätze (Stream-Bild vom 10.10.), über die Landschaft auf Weltkoordinaten gelegt; Ränder auf etwa ±20 Blöcke genau.
        </Explain>
      </p>
    </PageHead>
  );
  if (!data?.cells.length)
    return (
      <>
        {head}
        <Section tight>
          <p>Noch keine Daten.</p>
        </Section>
      </>
    );
  const name = (id: string) => state.players[id]?.name ?? id;
  const ids = new Set([...data.cells.map(([, , p]) => p), ...data.regions.flatMap((r) => [r.p, ...r.w.map(([id]) => id)]), ...data.claims.flatMap((c) => c.real.map(([id]) => id))]);
  const names = Object.fromEntries([...ids].map((id) => [id, name(id)]));
  const verdict = (c: Claim): Verdict => (c.real.some(([id, n]) => c.who.includes(id) && n >= OWN_MIN) ? "plan" : c.real.some(([id, n]) => !c.who.includes(id) && n >= OWN_MIN) ? "other" : "empty");
  const groups = (["plan", "other", "empty"] as Verdict[]).map((v) => [v, data.claims.filter((c) => verdict(c) === v).sort((a, b) => b.real.reduce((s, r) => s + r[1], 0) - a.real.reduce((s, r) => s + r[1], 0))] as const);
  const players = new Set(data.cells.map(([, , p]) => p)).size;

  return (
    <>
      {head}
      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig tone="white" label="Gebiete">{String(data.regions.length)}</Fig>
          <Fig tone="white" label="Spieler mit Gebiet">{String(players)}</Fig>
          <Fig tone="white" label="Geplante Bauplätze" hint="Auf der Karte vom 10.10.">{String(data.claims.length)}</Fig>
          <Fig tone="white" label="Wie geplant" hint={`Einer der Eingetragenen verweilt dort (mindestens ${OWN_MIN} Punkte)`}>{String(groups[0][1].length)}</Fig>
        </dl>
      </Section>
      <Section tight>
        <TerritoryMap data={data} names={names} world={tiles && { one: tiles.one, eight: tiles.eight, under: tiles.under, base: "/weltkarte/kachel" }} />
      </Section>
      <Section tight>
        <div className="gt-plan">
          {groups.map(([v, list]) => (
            <div key={v} className={`gt-plan__col gt-plan__col--${v}`}>
              <h3 className="t-3">
                {VERDICT[v]} <span>{list.length}</span>
              </h3>
              <ul>
                {list.map((c) => (
                  <li key={c.n}>
                    <b>{c.n}</b>
                    {c.real.length > 0 && (
                      <span title="Wer dort tatsächlich verweilt (Punkte / Tage)">
                        {c.real.slice(0, 3).map(([id, n, d]) => (
                          <span key={id} className={c.who.includes(id) ? "gt-own" : undefined} title={`${n} Punkte an ${d} Tagen`}>
                            {name(id)}
                          </span>
                        ))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/gebiete">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Gebiete" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
