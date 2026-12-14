import Link from "next/link";
import { ChevronsDown, ChevronsUp, Crown } from "lucide-react";
import { Head } from "@/components/Head";
import { BOARD_ICON, Icon } from "@/components/Icons";
import { FORECAST_KEYS, FORECAST_LABEL, type ForecastKey, type PlayerForecast, type Quant } from "@/lib/stats/forecastModel";
import { EXTRA_STATS, FORMATTERS, type ExtraStatKey } from "@/lib/players/playerStats";
import { boardValue } from "@/lib/ui/format";
import type { BoardKey } from "@/lib/core/types";
import { forecastDate } from "@/lib/stats/forecastText";
import { num } from "@/lib/ui/format";
import "@/app/prognose/prognose.css";

/**
 * Prognose als Karten, eine je Rangliste: Platz, ▲ wen er als Nächstes überholt (Gesicht + Datum), ▼ wer ihn überholt,
 * Krone = Chance auf Platz 1. Wenig Text, Wahrscheinlichkeit als Balken. Profil und /prognose.
 */

export type Person = { name: string; uuid?: string };

/** Wahrscheinlichkeit als kurzer Balken (Breite = Chance) */
export function Chance({ p, tone }: { p: number; tone: "up" | "down" | "top" }) {
  return (
    <span className={`pg-bar pg-bar--${tone}`} title={`${Math.round(p * 100)} % der Simulationen`}>
      <span style={{ width: `${Math.max(4, Math.round(p * 100))}%` }} />
      <em>{Math.round(p * 100)} %</em>
    </span>
  );
}

const isExtra = (k: ForecastKey): k is ForecastKey & ExtraStatKey => k in EXTRA_STATS;
/** Symbol eines Prognose-Werts (Rangliste oder Zusatzwert), Name für `Icon[…]` */
export const forecastIcon = (k: ForecastKey) => (isExtra(k) ? EXTRA_STATS[k].icon : BOARD_ICON[k as BoardKey]);
/** Wert in der Schreibweise der Bestenliste */
export const forecastValue = (k: ForecastKey, v: number) => (isExtra(k) ? FORMATTERS[EXTRA_STATS[k].format](v) : boardValue(k, v));

const happens = (q: Quant | null | undefined): q is Quant => Boolean(q && q.p >= 0.05 && q.mid >= 0);

function Line({ dir, q, who, day0, people, href }: { dir: "up" | "down"; q: Quant | null; who: string | null; day0: string; people: Record<string, Person>; href: (id: string) => string }) {
  const Arrow = dir === "up" ? ChevronsUp : ChevronsDown;
  const label = dir === "up" ? "Überholt als Nächstes" : "Wird überholt von";
  if (!happens(q))
    return (
      <div className={`pg-line pg-line--${dir} is-none`} title={`${label}: nicht in 60 Tagen`}>
        <Arrow size={18} aria-label={label} />
        <span className="pg-line__none">–</span>
      </div>
    );
  const p = who ? people[who] : undefined;
  return (
    <div className={`pg-line pg-line--${dir}`}>
      <Arrow size={18} aria-label={label} />
      {who && (
        <Link href={href(who)} className="pg-face" title={`${label}: ${p?.name ?? who}`}>
          <Head id={who} uuid={p?.uuid} name={p?.name ?? who} size={24} />
        </Link>
      )}
      <b className="pg-date" title={q.lo !== q.hi ? `wahrscheinlich ${forecastDate(day0, q.lo)} bis ${forecastDate(day0, q.hi)}` : undefined}>
        {q.mid === 0 ? "heute" : forecastDate(day0, q.mid)}
      </b>
      <Chance p={q.p} tone={dir} />
    </div>
  );
}

export function ForecastCard({ k, f, day0, people, href, link }: { k: ForecastKey; f: PlayerForecast; day0: string; people: Record<string, Person>; href: (id: string) => string; link?: string }) {
  const I = Icon[forecastIcon(k)];
  const first = f.rank === 1;
  const title = (
    <>
      <I width={18} height={18} aria-hidden /> {FORECAST_LABEL[k]}
    </>
  );
  return (
    <article className={`pg-card${first ? " is-first" : ""}`}>
      <header>
        {link ? <Link href={link}>{title}</Link> : <span>{title}</span>}
        <b className="pg-rank" title="Platz jetzt">
          {first ? <Crown size={20} aria-label="Erster" /> : `#${num(f.rank)}`}
        </b>
      </header>
      {!first && <Line dir="up" q={f.up} who={f.upWho} day0={day0} people={people} href={href} />}
      {f.below && <Line dir="down" q={f.down} who={f.downWho} day0={day0} people={people} href={href} />}
      {!first && happens(f.top) && f.rank > 2 && (
        <div className="pg-line pg-line--top" title="Wird Erster">
          <Crown size={18} aria-label="Wird Erster" />
          <b className="pg-date">{forecastDate(day0, f.top.mid)}</b>
          <Chance p={f.top.p} tone="top" />
        </div>
      )}
      <footer title="Platz in 30 Tagen (wahrscheinlich)">
        <span className="muted">30 Tage</span>
        <Move from={f.rank} to={f.rank30[1]} />
      </footer>
    </article>
  );
}

/** „#7 → #3“ farbig */
export function Move({ from, to }: { from: number; to: number }) {
  const cls = to < from ? "is-up" : to > from ? "is-down" : "";
  return (
    <b className={`pg-move ${cls}`}>
      #{num(to)}
      {to !== from && <small>{to < from ? ` ▲${num(from - to)}` : ` ▼${num(to - from)}`}</small>}
    </b>
  );
}

export function ForecastCards({ forecast, day0, people, href, link, keys = FORECAST_KEYS }: { forecast: Partial<Record<ForecastKey, PlayerForecast>>; day0: string; people: Record<string, Person>; href: (id: string) => string; link?: (k: ForecastKey) => string; keys?: readonly ForecastKey[] }) {
  return (
    <div className="pg-cards">
      {keys.map((k) => {
        const f = forecast[k];
        return f ? <ForecastCard key={k} k={k} f={f} day0={day0} people={people} href={href} link={link?.(k)} /> : null;
      })}
    </div>
  );
}

/**
 * Bestenliste: nächste Bewegung als kleines Zeichen – ▲ Datum, an dem er wahrscheinlich einen Platz aufsteigt, sonst
 * ▼ Datum, an dem er wahrscheinlich einen verliert (je ab 30 % der Simulationen); nichts, wenn beides unwahrscheinlich ist.
 */
export function ForecastMark({ f, day0, people, link }: { f: PlayerForecast | undefined; day0: string; people: Record<string, Person>; link: string }) {
  if (!f) return null;
  const likely = (q: Quant | null): q is Quant => Boolean(q && q.p >= 0.3 && q.mid >= 0);
  const up = f.rank > 1 && likely(f.up) ? f.up : null;
  const down = !up && likely(f.down) ? f.down : null;
  const q = up ?? down;
  if (!q) return null;
  const who = up ? f.upWho : f.downWho;
  const name = who ? (people[who]?.name ?? who) : null;
  const when = q.mid === 0 ? "heute" : forecastDate(day0, q.mid);
  const tip = `Prognose: ${up ? `überholt${name ? ` ${name}` : ""}` : `wird${name ? ` von ${name}` : ""} überholt`} um den ${when} (${Math.round(q.p * 100)} %)`;
  return (
    <Link href={link} className={`pg-mini pg-mini--${up ? "up" : "down"}`} title={tip}>
      {up ? <ChevronsUp size={14} aria-label="steigt auf" /> : <ChevronsDown size={14} aria-label="fällt zurück" />}
      {when}
    </Link>
  );
}
