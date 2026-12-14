import Link from "next/link";
import { Explain } from "@/components/Explain";
import { Fold } from "@/components/Fold";
import { ForecastCards, type Person } from "@/components/ForecastCards";
import { Section } from "@/components/Section";
import { getForecast } from "@/lib/stats/forecast";
import { FORECAST_MAIN } from "@/lib/stats/forecastModel";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import { type Params, ctxFor } from "./context";

/** Prognose je Rangliste als Karten (lib/stats/forecast.ts); alles Weitere auf /prognose */
export async function ForecastSection({ params }: { params: Params }) {
  const { id, state, p } = await ctxFor(params);
  if (!p) return null;
  const { value: fc } = await getForecast();
  const mine = fc.players[id];
  if (!mine) return null;
  const people: Record<string, Person> = {};
  for (const f of Object.values(mine))
    for (const x of [f?.upWho, f?.downWho]) if (x && state.players[x]) people[x] = { name: state.players[x].name, uuid: state.players[x].uuid ?? undefined };
  return (
    <Section labelledBy="prognose-h" tone="white" tight>
      <Fold
        id="profil.prognose"
        titleId="prognose-h"
        title={
          <>
            Prognose{" "}
            <Explain label="Wie die Prognose entsteht">
              {num(fc.runs)} Simulationen der nächsten {fc.horizon} Tage, nach dem, wie alle zuletzt gespielt haben. ▲ = überholt als Nächstes, ▼ = wird
              überholt von, Krone = wird Erster. Balken = wie oft es in den Simulationen passiert.
            </Explain>
          </>
        }
      >
        <ForecastCards keys={FORECAST_MAIN} forecast={mine} day0={fc.day0} people={people} href={playerHref} link={(k) => `/prognose?wert=${k}&spieler=${encodeURIComponent(id)}#rangliste`} />
        <p className="pg-more">
          <Link href={`/prognose?spieler=${encodeURIComponent(id)}`}>Zur Prognose-Seite</Link>
        </p>
      </Fold>
    </Section>
  );
}
