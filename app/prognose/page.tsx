import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Crown, Dices, Target } from "lucide-react";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { Chance, ForecastCards, forecastIcon, forecastValue, Move, type Person } from "@/components/ForecastCards";
import { Head } from "@/components/Head";
import { Icon } from "@/components/Icons";
import { PageHead } from "@/components/PageHead";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Section } from "@/components/Section";
import { ItemPicker } from "@/components/ItemPicker";
import { TopicLabel } from "@/components/TopicLabel";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { getForecast } from "@/lib/stats/forecast";
import { itemForecast, restForecast } from "@/lib/stats/forecastList";
import { FORECAST_KEYS, FORECAST_LABEL, FORECAST_MAIN, type ForecastKey, type PlayerForecast, type Quant } from "@/lib/stats/forecastModel";
import { LEADERBOARDS, LEADERBOARD_GROUPS, LEADERBOARD_KEYS, itemBoardMeta, itemOptions, parseItemParam, type TopCategory } from "@/lib/stats/leaderboards";
import { listRows } from "@/lib/stats/leaderboardRows";
import { forecastDate } from "@/lib/stats/forecastText";
import { dmTimeFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import type { ExtraStatKey } from "@/lib/players/playerStats";
import "./prognose.css";

export const metadata: Metadata = {
  title: "Prognose",
  description: "Wer überholt wen, und wann? Eine Simulation der nächsten 60 Tage für jede Rangliste.",
};

const isKey = (v: unknown): v is ForecastKey => FORECAST_KEYS.includes(v as ForecastKey);
/** Vielfalt-Listen der Bestenliste (Gesamtwert ohne eigene Top 10), Prognose wie dort erst beim Öffnen */
type RestKey = `rest-${TopCategory}`;
const isRest = (v: unknown): v is RestKey => typeof v === "string" && v.startsWith("rest-") && v in LEADERBOARDS;
/** Wählbare Listen in der Reihenfolge und Gruppierung der Bestenliste */
const CHOICES = LEADERBOARD_KEYS.filter((k) => isKey(k) || isRest(k)) as (ForecastKey | RestKey)[];
const happens = (q: Quant | null | undefined): q is Quant => Boolean(q && q.p >= 0.05 && q.mid >= 0);

/** Zeitleiste über die Prognose-Tage: grünes Gesicht = den überholt er, rotes = der überholt ihn; Strich = wahrscheinlicher Bereich */
function Lane({ f, horizon, people, href }: { f: PlayerForecast; horizon: number; people: Record<string, Person>; href: (id: string) => string }) {
  const at = (d: number) => ((d + 0.5) / horizon) * 100;
  const mark = (dir: "up" | "down", q: Quant | null, who: string | null) => {
    if (!happens(q) || !who) return null;
    const p = people[who];
    const tip = `${dir === "up" ? "Überholt" : "Wird überholt von"} ${p?.name ?? who}: ${Math.round(q.p * 100)} %`;
    return (
      <>
        <span className={`pg-span pg-span--${dir}`} style={{ left: `${at(q.lo)}%`, width: `${at(q.hi) - at(q.lo)}%` }} />
        <Link href={href(who)} className={`pg-mark pg-mark--${dir}`} style={{ left: `${at(q.mid)}%`, opacity: 0.45 + 0.55 * q.p }} title={tip}>
          <Head id={who} uuid={p?.uuid} name={p?.name ?? who} size={22} decorative />
          <i>{dir === "up" ? "▲" : "▼"}</i>
        </Link>
      </>
    );
  };
  return (
    <div className="pg-lane">
      <span className="pg-lane__tick" style={{ left: `${at(6.5)}%` }} />
      <span className="pg-lane__tick" style={{ left: `${at(29.5)}%` }} />
      {f.rank > 1 && mark("up", f.up, f.upWho)}
      {mark("down", f.down, f.downWho)}
    </div>
  );
}

async function Inner({ searchParams }: PageProps<"/prognose">) {
  const { state, now } = await loadTracker();
  const [{ value: fc, at }, sp] = await Promise.all([getForecast(), searchParams]);
  const people: Record<string, Person> = Object.fromEntries(Object.values(state.players).map((p) => [p.id, { name: p.name, uuid: p.uuid ?? undefined }]));
  const name = (id: string) => people[id]?.name ?? id;
  // Gewählte Liste: Wert der großen Prognose, Vielfalt (`wert=rest-…`) oder ein einzelnes Item (`wert=top&item=…`)
  const item = sp.wert === "top" ? parseItemParam(typeof sp.item === "string" ? sp.item : undefined) : null;
  const rest = !item && isRest(sp.wert) ? sp.wert : null;
  const key: ForecastKey = !item && !rest && isKey(sp.wert) ? sp.wert : "playtimeSeconds";
  const wert = item ? `top&item=${encodeURIComponent(`${item.category}|${item.key}`)}` : (rest ?? key);
  const options = item ? itemOptions(Object.values(state.players)) : null;
  const itemName = item ? (options![item.category]?.find((o) => o.key === item.key)?.name ?? item.key) : "";
  const meta = item ? itemBoardMeta(item.category, itemName) : rest ? LEADERBOARDS[rest] : null;
  // Einzel-Listen: aktuelle Werte wie auf der Bestenliste, Prognose erst jetzt (eine Stunde zwischengespeichert)
  const listKey = item ? ("top" as const) : rest;
  const list = listKey ? await listRows(listKey, item, state, now) : null;
  const cur = list?.rows ?? [];
  const curValue = new Map(cur.map((r) => [r.id, r.value]));
  const lf = item ? await itemForecast(item.category, item.key, curValue).catch(() => null) : rest ? await restForecast(rest.slice("rest-".length) as TopCategory, curValue).catch(() => null) : null;
  const forecastOf = (id: string): PlayerForecast | undefined => (listKey ? lf?.players[id] : fc.players[id]?.[key]);
  const ids = Object.keys(fc.players).filter((id) => people[id]);
  const pick = [...ids].sort((a, b) => name(a).localeCompare(name(b), "de")).map((id) => ({ id, name: name(id), uuid: people[id].uuid }));
  const sel = typeof sp.spieler === "string" && fc.players[sp.spieler] && people[sp.spieler] ? sp.spieler : null;
  const toPlayer = (id: string) => `/prognose?wert=${wert}&spieler=${encodeURIComponent(id)}`;
  const withSel = (h: string) => `${h}${sel ? `&spieler=${encodeURIComponent(sel)}` : ""}`;
  const base = (k: ForecastKey | RestKey) => withSel(`/prognose?wert=${k}`);
  const boardIds = listKey ? Object.keys(lf?.players ?? {}).filter((id) => people[id]) : ids;
  const board = boardIds
    .map((id) => ({ id, f: forecastOf(id) }))
    .filter((r): r is { id: string; f: PlayerForecast } => Boolean(r.f))
    .sort((a, b) => a.f.rank - b.f.rank || name(a.id).localeCompare(name(b.id), "de"));
  const title = meta ? meta.title : FORECAST_LABEL[key];
  const leader = board[0];
  // Rennen um Platz 1: der Erste mit der Chance, vorne zu bleiben, und alle mit Chance, Erster zu werden
  const race = [
    ...(leader ? [{ id: leader.id, p: 1 - (leader.f.down?.p ?? 0) }] : []),
    ...board.filter((r) => r.f.top && r.f.top.p >= 0.02).map((r) => ({ id: r.id, p: r.f.top!.p })),
  ].sort((a, b) => b.p - a.p);
  const acc = fc.accuracy;
  const better = acc ? 1 - FORECAST_MAIN.reduce((s, k) => s + (acc.vsNaive[k] ?? 1), 0) / FORECAST_MAIN.length : null;
  const I = Icon[(meta ? meta.icon : forecastIcon(key)) as keyof typeof Icon];

  return (
    <>
      <PageHead eyebrow="Spieler" title="Prognose">
        <p className="lead">
          Wer überholt wen, und wann? {num(fc.runs)} Simulationen der nächsten {fc.horizon} Tage.
        </p>
        <p className="muted">
          Stand {dmTimeFmt.format(at)} Uhr · <Link href="#modell">Wie gut ist das?</Link>
        </p>
      </PageHead>

      <Section tone="ink" tight>
        <PlayerMemory value={sel} known={pick.map((p) => p.id)} />
        <div className="pick-row">
          <PlayerPickNav players={pick} value={sel} base={`/prognose?wert=${wert}`} label="Spieler" />
          {sel && <Link href={playerHref(sel)}>Spielerseite</Link>}
        </div>
        {sel ? (
          <ForecastCards forecast={fc.players[sel]} day0={fc.day0} people={people} href={toPlayer} link={(k) => `${base(k)}#rangliste`} />
        ) : (
          <p className="pg-hint">Spieler wählen: ▲ wen er überholt · ▼ wer ihn überholt · Krone = wird Erster</p>
        )}
      </Section>

      <Section title={title} id="rangliste" tone="white">
        {/* Auswahl wie auf der Bestenliste: Rubriken, darunter einzelne Blöcke, Mobs und Tiere */}
        <div className="ev-filters pg-pick">
          {LEADERBOARD_GROUPS.map((g) => {
            const keys = CHOICES.filter((k) => LEADERBOARDS[k].group === g.key);
            if (keys.length === 0) return null;
            return (
              <div key={g.key} className="ev-filters__row">
                <p className="eyebrow">
                  <TopicLabel t={g} />
                </p>
                <ul className="filters" aria-label={`Listen: ${g.label}`}>
                  {keys.map((k) => (
                    <li key={k}>
                      <Link className="tag" data-tone="white" aria-current={!item && k === (rest ?? key) ? "true" : undefined} href={`${base(k)}#rangliste`} scroll={false} title={LEADERBOARDS[k].sub}>
                        <span className="swatch" data-tone={LEADERBOARDS[k].tone} aria-hidden="true" />
                        {LEADERBOARDS[k].title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          <div className="ev-filters__row">
            <p className="eyebrow">Einzeln</p>
            <ItemPicker options={options ?? itemOptions(Object.values(state.players))} selected={item ? [`${item.category}|${item.key}`] : []} hrefPrefix={`/prognose?${sel ? `spieler=${encodeURIComponent(sel)}&` : ""}wert=top&item=`} initialCategory={item?.category} />
          </div>
        </div>
        {listKey && !lf && <p className="muted">Für diese Liste gibt es noch zu wenig Verlauf für eine Prognose.</p>}

        <div className="pg-race">
          <h3 className="t-3">
            <Crown size={20} aria-hidden /> Erster in {fc.horizon} Tagen
          </h3>
          {race.slice(0, 6).map((r) => (
            <Link key={r.id} href={toPlayer(r.id)} className="pg-race__row">
              <Head id={r.id} uuid={people[r.id]?.uuid} name={name(r.id)} size={28} decorative />
              <span className="pg-race__name">
                {name(r.id)}
                {r.id === leader?.id && <Crown size={14} aria-label="jetzt Erster" />}
              </span>
              <Chance p={r.p} tone="top" />
            </Link>
          ))}
        </div>

        <div className="pg-board">
          <div className="pg-board__head">
            <span>#</span>
            <span>
              <I width={16} height={16} aria-hidden />
            </span>
            <span className="pg-axis">
              <span style={{ left: "0%" }}>heute</span>
              <span style={{ left: `${(7 / fc.horizon) * 100}%` }}>{forecastDate(fc.day0, 7)}</span>
              <span style={{ left: `${(30 / fc.horizon) * 100}%` }}>{forecastDate(fc.day0, 30)}</span>
              <span style={{ right: 0 }}>{forecastDate(fc.day0, fc.horizon)}</span>
            </span>
            <span title="Platz in 30 Tagen">in 30 T.</span>
          </div>
          <ShowMore height={720} label="Spieler">
            {board.map(({ id, f }) => {
              const sp = state.players[id];
              const v = listKey ? curValue.get(id) : (FORECAST_MAIN as readonly string[]).includes(key) ? sp?.stats[key as (typeof FORECAST_MAIN)[number]] : sp?.detail?.stats[key as ExtraStatKey];
              return (
                <div key={id} className={`pg-board__row${id === sel ? " is-sel" : ""}`}>
                  <span className="pg-board__rank">{f.rank === 1 ? <Crown size={16} aria-label="1" /> : num(f.rank)}</span>
                  <Link href={toPlayer(id)} className="pg-board__who" title={typeof v === "number" ? `${name(id)}: ${list ? list.fmt(v) : forecastValue(key, v)}` : name(id)}>
                    <Head id={id} uuid={people[id]?.uuid} name={name(id)} size={24} decorative />
                    <span>{name(id)}</span>
                  </Link>
                  <Lane f={f} horizon={fc.horizon} people={people} href={toPlayer} />
                  <Move from={f.rank} to={f.rank30[1]} />
                </div>
              );
            })}
          </ShowMore>
        </div>
      </Section>

      <Section title="Wie gut ist das?" id="modell" tone="paper">
        <div className="pg-steps">
          <div>
            <Dices size={28} aria-hidden />
            <span>
              <b>{num(fc.runs)}×</b> die Zukunft durchgespielt
            </span>
          </div>
          <div>
            <CalendarDays size={28} aria-hidden />
            <span>echte Spieltage als Vorlage, neue zählen mehr</span>
          </div>
          <div>
            <Target size={28} aria-hidden />
            <span>
              täglich am echten Verlauf geprüft{" "}
              <Explain label="Wie gerechnet und geprüft wird">
                Für jeden Spieler wird je Tag einer seiner Spieltage der letzten sechs Wochen gezogen, mit allen Zuwächsen zusammen (Halbwertszeit{" "}
                {fc.params.half} Tage). Spielen alle gerade mehr oder weniger, wird das eine Woche lang fortgesetzt. Geprüft wird, indem das Modell von vier
                früheren Tagen aus die nächsten 7 Tage vorhersagt. Unbekannt bleibt, wer plötzlich aufhört oder Urlaub macht.
              </Explain>
            </span>
          </div>
        </div>
        {acc && (
          <>
            <dl className="grid st-figs">
              <Fig tone="white" label="genauer als „wie letzte Woche“" hint="Mittlerer Fehler nach 7 Tagen, verglichen mit einfachem Fortschreiben">
                {better === null ? "–" : `${Math.round(better * 100)} %`}
              </Fig>
              <Fig tone="white" label="im Bereich" hint="So oft lag der echte Stand nach 7 Tagen im Bereich der Prognose (Ziel 80 %)">{`${Math.round(acc.coverage * 100)} %`}</Fig>
              <Fig tone="white" label="geprüfte Vorhersagen">{num(acc.cases)}</Fig>
            </dl>
            <div className="pg-acc">
              {FORECAST_KEYS.filter((k) => acc.vsNaive[k] !== undefined).map((k) => {
                const KI = Icon[forecastIcon(k)];
                const g = Math.max(0, 1 - acc.vsNaive[k]);
                return (
                  <div key={k} title={`${FORECAST_LABEL[k]}: Fehler ${Math.round(g * 100)} % kleiner als einfaches Fortschreiben`}>
                    <KI width={18} height={18} aria-label={FORECAST_LABEL[k]} />
                    <span className="pg-bar pg-bar--up">
                      <span style={{ width: `${Math.min(100, Math.max(3, Math.round(g * 200)))}%` }} />
                      <em>{Math.round(g * 100)} %</em>
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/prognose">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Spieler" title="Prognose" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
