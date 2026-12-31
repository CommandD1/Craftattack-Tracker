"use client";

import { useUrlState } from "@/lib/ui/useUrlState";
import Link from "next/link";
import { useState } from "react";
import { Head } from "@/components/Head";
import { Icon } from "@/components/Icons";
import { Seg } from "@/components/Seg";
import type { TeamBoardData, TeamRow } from "@/lib/community/teamBoard";
import { basisFor, PLAYTIME, showValue, teamValue, type Basis } from "@/lib/community/teamValue";
import { EXTRA_STAT_KEYS, EXTRA_STATS, FORMATTERS } from "@/lib/players/playerStats";
import { BOARD_ORDER } from "@/lib/stats/boards";
import { dec, percent } from "@/lib/ui/format";
import { utcDmFmt } from "@/lib/ui/dateFormats";
import { BOARD_ICON, type IconName } from "@/lib/ui/iconNames";
import { playerHref } from "@/lib/ui/playerHref";
import { TeamChart, type ChartLine } from "./TeamChart";
import { ActivityCard, HoursCard, LinksCard, TeamLabel } from "./TeamCards";
import "./team.css";

const LABEL = { playtimeSeconds: "Spielzeit", diamonds: "Diabank", deaths: "Tode", blocksBroken: "Blöcke abgebaut", mobsKilled: "Mobs getötet", distance: "Strecke", totemsUsed: "Totems", damageDealt: "Schaden", foodEaten: "Essen" } as const;
const BASIS = [
  { key: "kopf", label: "Je Kopf", hint: "Durchschnitt der Mitglieder: macht große und kleine Gruppen vergleichbar" },
  { key: "stunde", label: "Je Spielstunde", hint: "Alles zusammen geteilt durch die gemeinsame Spielzeit" },
  { key: "summe", label: "Zusammen", hint: "Summe aller Mitglieder: große Gruppen liegen vorn" },
] as const;
const TOP = 8;
/** Farben: eigene Gruppe und bis zu zwei zum Vergleich */
const COLOR = ["var(--tm-0)", "var(--tm-1)", "var(--tm-2)"];

/** Eine Kennzahl: alle Gruppen als Striche auf einer Linie, die eigene hervorgehoben */
function Strip({ values, own, colors, label, show, teams }: { values: number[]; own: number; colors: Map<number, string>; label: string; show: (v: number) => string; teams: TeamRow[] }) {
  const max = Math.max(...values, 1e-9);
  const rank = values.filter((v) => v > values[own]).length + 1;
  return (
    <>
      <span className="tm-row__name">{label}</span>
      <span className="tm-strip">
        {values.map((v, i) => (
          <i key={teams[i].key} title={`${teams[i].label}: ${show(v)}`} data-on={colors.has(i) || undefined} data-own={i === own || undefined} style={{ left: `${(v / max) * 100}%`, background: colors.get(i) }} />
        ))}
      </span>
      <b className="num">{show(values[own])}</b>
      <span className="tm-rank num" title={`Platz ${rank} von ${values.length}`}>
        {rank}.
      </span>
    </>
  );
}

/** Auswertung einer Gruppe im Vergleich: Kennzahlen, Verlauf, Beiträge, Verbindungen und Zeiten */
export function TeamBoard({ d, others }: { d: TeamBoardData; /** z. B. „Clans“ */ others: string }) {
  // Auswahl in der Adresse, damit ein geteilter Link dieselbe Ansicht zeigt
  const [metricKey, setMetricKey] = useUrlState("kennzahl", BOARD_ORDER[0], BOARD_ORDER);
  const metric = Math.max(0, BOARD_ORDER.indexOf(metricKey));
  const setMetric = (i: number) => setMetricKey(BOARD_ORDER[i]);
  const [chosen, setChosen] = useUrlState<Basis>("basis", "kopf", ["kopf", "stunde", "summe"]);
  const [mode, setMode] = useUrlState<"gruppen" | "mitglieder">("ansicht", "gruppen", ["gruppen", "mitglieder"]);
  // Hervorgehobene Vergleichsgruppen; anfangs die zwei größten. Die Farbe gehört zur Gruppe: beim Abwählen der einen
  // behält die andere ihre
  const [slots, setSlots] = useState<(number | null)[]>(() => {
    const big = d.teams.map((_, i) => i).filter((i) => i !== d.own).sort((a, b) => d.teams[b].size - d.teams[a].size);
    return [big[0] ?? null, big[1] ?? null];
  });
  const [all, setAll] = useState(false);
  const own = d.teams[d.own];
  const last = d.days.length - 1;
  const key = BOARD_ORDER[metric];
  const basis = basisFor(key, chosen);
  const at = (t: TeamRow, k: number, day: number, b: Basis) => teamValue(t.sums[k][day], t.size, t.sums[PLAYTIME][day], b);

  const colors = new Map<number, string>([[d.own, COLOR[0]]]);
  slots.forEach((t, i) => t != null && colors.set(t, COLOR[i + 1]));
  const toggle = (i: number) => {
    const has = slots.indexOf(i);
    const place = has >= 0 ? has : slots[0] == null ? 0 : 1;
    setSlots(slots.map((t, k) => (k === place ? (has >= 0 ? null : i) : t)));
  };

  // Je Spielstunde braucht auch die Spielzeit aller
  const first = Math.max(d.from[metric], basis === "stunde" ? d.from[PLAYTIME] : 0);
  const days = d.days.map((_, i) => i).filter((i) => i >= first);
  const steps = d.steps.flatMap((day, j) => (day >= first ? [{ day, j }] : []));
  const value = (v: number) => showValue(key, v);
  // Je Mitglied: „zusammen“ gibt es nicht, dort gilt der eigene Stand
  const memberBasis: Basis = basis === "stunde" ? "stunde" : "kopf";
  const lines: ChartLine[] =
    mode === "gruppen"
      ? d.teams.map((t, i) => ({ key: t.key, label: t.label, color: colors.get(i) ?? null, main: i === d.own, x: days, y: days.map((day) => at(t, metric, day, basis)) }))
      : [
          ...d.members.map((m) => ({ key: m.id, label: m.name, color: null, main: false, x: steps.map((s) => s.day), y: steps.map(({ j }) => teamValue(m.line[metric][j], 1, m.line[PLAYTIME][j], memberBasis)) })),
          { key: "avg", label: "Durchschnitt", color: COLOR[0], main: true, x: days, y: days.map((day) => at(own, metric, day, memberBasis)) },
        ];

  const total = own.sums[metric][last] || 1;
  const parts = [...d.members].sort((a, b) => b.now[metric] - a.now[metric]);
  const most = parts[0]?.now[metric] || 1;

  return (
    <div className="tm">
      <div className="tm-controls">
        <Seg label="Rechnen" items={BASIS} value={chosen} onPick={setChosen} />
        <div className="tm-pick" role="group" aria-label={`Bis zu zwei ${others} zum Vergleich hervorheben`}>
          {d.teams.map((t, i) => (
            <button key={t.key} type="button" disabled={i === d.own} aria-pressed={colors.has(i)} onClick={() => toggle(i)} title={i === d.own ? t.label : `${t.label} ${colors.has(i) ? "nicht mehr hervorheben" : "hervorheben"} · ${t.size} Mitglieder`}>
              {colors.has(i) && <i style={{ background: colors.get(i) }} />}
              <TeamLabel t={t} />
            </button>
          ))}
        </div>
      </div>

      <div className="tm-main">
        <ul className="tm-rows">
          {BOARD_ORDER.map((k, i) => (
            <li key={k}>
              <button type="button" className="tm-row" aria-pressed={i === metric} onClick={() => setMetric(i)}>
                {Icon[BOARD_ICON[k]]({ width: 18, height: 18 })}
                <Strip values={d.teams.map((t) => at(t, i, last, basisFor(k, chosen)))} own={d.own} colors={colors} label={LABEL[k]} show={(v) => showValue(k, v)} teams={d.teams} />
              </button>
            </li>
          ))}
        </ul>

        <div className="tm-chart">
          <div className="tm-chart__top">
            <h3>
              {LABEL[key]} <small>{mode === "mitglieder" ? (memberBasis === "stunde" ? "je Spielstunde" : "je Mitglied") : BASIS.find((b) => b.key === basis)!.label.toLowerCase()}</small>
            </h3>
            <Seg
              label="Linien"
              items={[
                { key: "gruppen", label: others, hint: `Eine Linie je Gruppe, ${own.label} hervorgehoben` },
                { key: "mitglieder", label: "Mitglieder", hint: "Eine Linie je Mitglied, dazu der Durchschnitt" },
              ]}
              value={mode}
              onPick={setMode}
            />
          </div>
          <TeamChart key={mode} days={d.days} first={first} lines={lines} metric={key} band={mode === "mitglieder" && d.members.length >= 6} />
          {first > 0 && <p className="tm-note">Ab {utcDmFmt.format(new Date(`${d.days[first]}T00:00:00Z`))}: vorher nur für die Top 10 bekannt</p>}
        </div>
      </div>

      <h3>Wer trägt wie viel bei? <small>{LABEL[key]}</small></h3>
      <ol className="tm-parts">
        {parts.slice(0, all ? undefined : TOP).map((m) => (
          <li key={m.id}>
            <Link href={playerHref(m.id)} prefetch={false}>
              <Head id={m.id} uuid={m.uuid} name={m.name} size={22} src={44} decorative /> <span>{m.name}</span>
            </Link>
            <span className="tm-bar">
              <i style={{ width: `${(Math.max(0, m.now[metric]) / most) * 100}%` }} />
            </span>
            <b className="num">{value(m.now[metric])}</b>
            <span className="num muted">{percent(m.now[metric] / total)}</span>
          </li>
        ))}
      </ol>
      {parts.length > TOP && (
        <button type="button" className="linkbtn" onClick={() => setAll(!all)}>
          {all ? "Weniger zeigen" : `Alle ${parts.length} zeigen`}
        </button>
      )}

      <div className="tm-cards">
        {d.links && <LinksCard d={d} links={d.links} />}
        <ActivityCard d={d} />
        <HoursCard d={d} />
      </div>

      <details className="tm-more">
        <summary>Mehr Kennzahlen</summary>
        <ul className="tm-rows tm-rows--more">
          {EXTRA_STAT_KEYS.map((k, i) => {
            const meta = EXTRA_STATS[k];
            const show = (v: number) => (meta.format === "num" && v < 100 ? dec(v, v < 10 ? 2 : 1) : FORMATTERS[meta.format](v));
            return (
              <li key={k} className="tm-row">
                {Icon[meta.icon as IconName]({ width: 18, height: 18 })}
                <Strip values={d.teams.map((t) => teamValue(t.extra[i], t.size, t.sums[PLAYTIME][last], chosen))} own={d.own} colors={colors} label={meta.label} show={show} teams={d.teams} />
              </li>
            );
          })}
        </ul>
      </details>
      <details className="tm-more">
        <summary>Als Tabelle</summary>
        <div className="tm-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{others}</th>
                <th scope="col">Mitglieder</th>
                {BOARD_ORDER.map((k) => (
                  <th scope="col" key={k}>
                    {LABEL[k]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.teams.map((t, i) => (
                <tr key={t.key} data-own={i === d.own || undefined}>
                  <th scope="row">
                    <Link href={t.href} prefetch={false}>
                      <TeamLabel t={t} />
                    </Link>
                  </th>
                  <td className="num">{t.size}</td>
                  {BOARD_ORDER.map((k, j) => (
                    <td className="num" key={k}>
                      {showValue(k, at(t, j, last, basisFor(k, chosen)))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
