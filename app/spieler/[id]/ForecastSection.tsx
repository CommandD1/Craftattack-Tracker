import Link from "next/link";
import { Explain } from "@/components/Explain";
import { Fold } from "@/components/Fold";
import { Section } from "@/components/Section";
import { getForecast } from "@/lib/stats/forecast";
import { FORECAST_KEYS, FORECAST_LABEL } from "@/lib/stats/forecastModel";
import { chance, when } from "@/lib/stats/forecastText";
import { num } from "@/lib/ui/format";
import { type Params, ctxFor } from "./context";
import "@/app/prognose/prognose.css";

/** Prognose je Rangliste (lib/stats/forecast.ts): nächster Platz, Platz 1, Gefahr; alles Weitere auf /prognose */
export async function ForecastSection({ params }: { params: Params }) {
  const { id, state, p } = await ctxFor(params);
  if (!p) return null;
  const { value: fc } = await getForecast();
  const mine = fc.players[id];
  if (!mine) return null;
  const name = (x: string) => state.players[x]?.name ?? x;
  const rows = FORECAST_KEYS.flatMap((k) => {
    const f = mine[k];
    if (!f) return [];
    const up = f.rank > 1 ? when(f.up, fc.day0) : null;
    // Auf Platz 2 ist der nächste Platz schon Platz 1
    const top = f.rank > 2 ? when(f.top, fc.day0) : null;
    const down = when(f.down, fc.day0);
    return [{ k, f, up, top, down }];
  });
  return (
    <Section labelledBy="prognose-h" tone="white" tight>
      <Fold
        id="profil.prognose"
        titleId="prognose-h"
        title={
          <>
            Prognose{" "}
            <Explain label="Wie die Prognose entsteht">
              Eine Simulation spielt die nächsten {fc.horizon} Tage {num(fc.runs)}-mal durch, für alle Spieler gleichzeitig, jeweils nach dem, wie viel und wie
              sie zuletzt gespielt haben. Angegeben ist der wahrscheinlichste Tag und wie oft es in der Simulation überhaupt passiert.
            </Explain>
          </>
        }
      >
        <ul className="pg-list">
          {rows.map(({ k, f, up, top, down }) => (
            <li key={k}>
              <b>
                {FORECAST_LABEL[k]}: Platz {num(f.rank)}
              </b>
              {f.rank === 1 ? (
                <span>Erster{down ? ` · verliert Platz 1 ${down.text} (${chance(down.p)})${f.downWho ? ` an ${name(f.downWho)}` : ""}` : " und bleibt es wohl"}</span>
              ) : (
                <>
                  <span>{up ? `Platz ${num(f.rank - 1)} ${up.text} (${chance(up.p)})${f.upWho ? `, vor ${name(f.upWho)}` : ""}` : "kein Aufstieg in Sicht"}</span>
                  {top && <span className="muted">· Platz 1 {top.text} ({chance(top.p)})</span>}
                  {down && down.p >= 0.3 && <span className="muted">· wird {down.text} überholt ({chance(down.p)})</span>}
                </>
              )}
            </li>
          ))}
        </ul>
        <p className="pg-more">
          <Link href={`/prognose?spieler=${encodeURIComponent(id)}`}>Alle Prognosen mit Bereichen</Link>
        </p>
      </Fold>
    </Section>
  );
}
