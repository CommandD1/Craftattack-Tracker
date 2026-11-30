import type { ReactNode } from "react";
import { ShowMore } from "@/components/ShowMore";
import { num } from "@/lib/format";
import type { YtChannel } from "@/lib/youtubePage";
import type { YoutubeSubsData } from "@/lib/youtubeSubsView";

/** Vergleichszeitraum vor CraftAttack 14 (Durchschnitt je Monat) und die CraftAttack-Monate */
const BASE_MONTHS = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"];
const CA_MONTHS = new Set(["2026-10", "2026-11"]);
const MONTHS_SHOWN = 13;
const DAY = 86400_000;

const monthFmt = new Intl.DateTimeFormat("de-DE", { month: "short", year: "2-digit", timeZone: "UTC" });
const monthLabel = (m: string) => monthFmt.format(new Date(`${m}-15T12:00:00Z`));
const dec = (v: number, d = 1) => v.toLocaleString("de-DE", { maximumFractionDigits: d });
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${compact(Math.abs(n))}`;
const compact = (n: number) => (n >= 1e6 ? `${dec(n / 1e6, 2)} Mio.` : n >= 10_000 ? `${dec(n / 1000, 1)} Tsd.` : num(n));

interface Row {
  key: string;
  months: Map<string, number>;
  base: number | null;
  oct: number | null;
  nov: number | null;
  est: number | null;
  estDays: number;
}

/** Zuwachs je Monat einer Gruppe von Kanälen (Summe), Durchschnitt vor CraftAttack, Oktober und November */
function rowOf(key: string, ids: string[], subs: YoutubeSubsData): Row | null {
  const chans = ids.map((id) => subs.channels[id]).filter(Boolean);
  if (!chans.length) return null;
  const months = new Map<string, number>();
  for (const c of chans) for (const [m, , d] of c.months) months.set(m, (months.get(m) ?? 0) + d);
  // laufender Monat aus der Tagestabelle (nur, wenn sie am Monatsanfang beginnt)
  let nov: number | null = null;
  for (const c of chans)
    if (c.span && c.span[0][0] <= "2026-11-02" && c.span[1][0] >= "2026-11-25") nov = (nov ?? 0) + (c.span[1][1] - c.span[0][1]);
  if (nov !== null) months.set("2026-11", nov);
  const baseVals = BASE_MONTHS.map((m) => months.get(m)).filter((v): v is number => v !== undefined);
  let est: number | null = null;
  let estDays = 0;
  for (const id of ids) {
    const m = subs.measured[id];
    if (m?.estFirst && m.estLast && m.estLast[0] > m.estFirst[0]) {
      est = (est ?? 0) + (m.estLast[1] - m.estFirst[1]);
      estDays = Math.max(estDays, (m.estLast[0] - m.estFirst[0]) / DAY);
    }
  }
  return { key, months, base: baseVals.length >= 3 ? baseVals.reduce((a, b) => a + b, 0) / baseVals.length : null, oct: months.get("2026-10") ?? null, nov, est, estDays };
}

/** Zuwachs je Monat als Balken; CraftAttack-Monate farbig */
function MonthChart({ months, label }: { months: [string, number][]; label: string }) {
  const W = 1000, H = 260, top = 22, bottom = 28;
  const ch = H - top - bottom;
  const max = Math.max(1, ...months.map(([, v]) => Math.abs(v)));
  const hasNeg = months.some(([, v]) => v < 0);
  const zero = hasNeg ? top + ch / 2 : top + ch;
  const scale = (hasNeg ? ch / 2 : ch) / (max * 1.08);
  const bw = W / Math.max(1, months.length);
  return (
    <figure className="yt-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <line className="yt-chart__grid" x1={0} x2={W} y1={zero} y2={zero} />
        {months.map(([m, v], i) => {
          const h = Math.abs(v) * scale;
          const y = v >= 0 ? zero - h : zero;
          return (
            <g key={m}>
              <title>{`${monthLabel(m)}: ${signed(v)} Abos${m === "2026-11" ? " (bis Ende der Tagestabelle)" : ""}`}</title>
              <rect className={CA_MONTHS.has(m) ? "yt-chart__video" : "yt-subs__base"} x={i * bw + bw * 0.15} y={y} width={bw * 0.7} height={Math.max(1, h)} />
              <text className="yt-chart__axis" x={i * bw + bw / 2} y={v >= 0 ? y - 5 : y + h + 14} textAnchor="middle">
                {signed(v)}
              </text>
              <text className="yt-chart__axis" x={i * bw + bw / 2} y={H - 8} textAnchor="middle">
                {monthLabel(m)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="yt-legend">
        <span>
          <i className="yt-chart__video" /> CraftAttack 14 (Oktober, November)
        </span>
        <span>
          <i className="yt-subs__base" /> Monate davor
        </span>
      </figcaption>
    </figure>
  );
}

export function SubsSection({
  subs,
  channels,
  players,
  player,
  who,
  name,
}: {
  subs: YoutubeSubsData;
  channels: YtChannel[];
  /** Spieler mit Kanälen, die gezeigt werden dürfen */
  players: string[];
  player: string | null;
  who: (id: string) => ReactNode;
  name: (id: string) => string;
}) {
  if (!Object.keys(subs.channels).length) return null;
  const known = new Set(players);
  const chans = channels.filter((c) => known.has(c.player) && (!player || c.player === player));
  const madeDay = subs.made ? new Date(subs.made).toLocaleDateString("de-DE", { day: "numeric", month: "numeric", timeZone: "Europe/Berlin" }) : null;

  // Verlauf: Summe über Kanäle, die alle gezeigten Monate haben (sonst wächst die Summe nur durch neue Kanäle)
  const allMonths = [...new Set(chans.flatMap((c) => subs.channels[c.id]?.months.map((m) => m[0]) ?? []))].sort();
  const shown = [...allMonths.filter((m) => m < "2026-11").slice(-(MONTHS_SHOWN - 1)), "2026-11"];
  const full = chans.filter((c) => {
    const ms = new Set(subs.channels[c.id]?.months.map((m) => m[0]));
    return shown.filter((m) => m !== "2026-11").every((m) => ms.has(m));
  });
  const sumRow = rowOf("alle", full.map((c) => c.id), subs);
  const chart: [string, number][] = sumRow ? shown.filter((m) => sumRow.months.has(m)).map((m) => [m, sumRow.months.get(m)!]) : [];

  // Tabelle: je Spieler (alle Kanäle zusammen) bzw. in der Einzelansicht je Kanal
  const groups = player ? chans.map((c) => ({ key: c.id, label: c.title, ids: [c.id], subsNow: c.subs })) : [...new Set(chans.map((c) => c.player))].map((p) => ({ key: p, label: name(p), ids: chans.filter((c) => c.player === p).map((c) => c.id), subsNow: chans.filter((c) => c.player === p).reduce((s, c) => s + (c.subs ?? 0), 0) }));
  const rows = groups
    .map((g) => ({ g, r: rowOf(g.key, g.ids, subs) }))
    .filter((x): x is { g: (typeof groups)[number]; r: Row } => !!x.r && x.r.oct !== null)
    .sort((a, b) => (b.r.oct ?? 0) - (b.r.base ?? 0) - ((a.r.oct ?? 0) - (a.r.base ?? 0)));
  const maxOct = Math.max(1, ...rows.map((x) => Math.max(x.r.oct ?? 0, x.r.nov ?? 0, x.r.base ?? 0)));
  const showEst = rows.some((x) => x.r.est !== null && x.r.estDays >= 1);
  const estDays = Math.max(0, ...rows.map((x) => x.r.estDays));
  const up = rows.filter((x) => x.r.base !== null && (x.r.oct ?? 0) > x.r.base).length;
  const withBase = rows.filter((x) => x.r.base !== null).length;
  const missing = chans.filter((c) => !subs.channels[c.id]).map((c) => c.title);

  return (
    <section className="block" data-tone="paper" aria-labelledby="yt-abos">
      <div className="wrap">
        <h2 className="t-2" id="yt-abos">
          Abozuwachs
        </h2>
        <p className="yt-lead">
          Wie viele Abonnenten die Kanäle {player ? `von ${name(player)} ` : "der Teilnehmer "}je Monat dazubekamen, CraftAttack-Monate farbig. Vergleich: Durchschnitt April bis
          September.
          {!player && withBase > 0 && (
            <>
              {" "}
              Bei <strong>{num(up)}</strong> von {num(withBase)} Spielern lag der Oktober über diesem Schnitt.
            </>
          )}
        </p>
        {chart.length > 1 && <MonthChart months={chart} label="Abozuwachs je Monat" />}
        {!player && full.length < chans.length && (
          <p className="yt-lead muted">Verlauf aus {num(full.length)} Kanälen mit Werten für alle gezeigten Monate; die Tabelle nutzt alle {num(Object.keys(subs.channels).length)}.</p>
        )}
        {rows.length > 0 && (
          <ShowMore height={620} label={player ? "Kanäle" : "Spieler"}>
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>{player ? "Kanal" : "Spieler"}</th>
                    <th className="yt-num">Abos</th>
                    <th className="yt-num" title="Durchschnittlicher Zuwachs je Monat, April bis September 2026">Ø Apr–Sep</th>
                    <th className="yt-num">Oktober</th>
                    <th className="yt-num" title="Bis zum letzten Tag der gesicherten Tagestabelle">November</th>
                    <th className="yt-num" title="Oktober gegenüber dem Durchschnitt davor">Okt ggü. Ø</th>
                    <th aria-hidden="true" />
                    {showEst && <th className="yt-num" title={`Eigene Messung (Mixerno-Schätzung) der letzten ${dec(estDays, 0)} Tage`}>Seit 30.11.</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ g, r }) => {
                    const diff = r.base !== null && r.oct !== null ? r.oct - r.base : null;
                    return (
                      <tr key={g.key}>
                        <td>{player ? g.label : who(g.key)}</td>
                        <td className="yt-num">{g.subsNow ? compact(g.subsNow) : "–"}</td>
                        <td className="yt-num">{r.base !== null ? signed(Math.round(r.base)) : "–"}</td>
                        <td className="yt-num">
                          <strong>{r.oct !== null ? signed(r.oct) : "–"}</strong>
                        </td>
                        <td className="yt-num">{r.nov !== null ? signed(r.nov) : "–"}</td>
                        <td className="yt-num">
                          {diff !== null ? <span data-up={diff > 0 ? "" : undefined} className="yt-subs__diff">{signed(Math.round(diff))}</span> : "–"}
                        </td>
                        <td className="yt-subs__bars" title="Ø Apr–Sep (grau), Oktober (rot), November (hell)">
                          <span className="yt-bar yt-subs__b">
                            <i style={{ width: `${Math.max(0, ((r.base ?? 0) / maxOct) * 100)}%` }} />
                          </span>
                          <span className="yt-bar">
                            <i style={{ width: `${Math.max(0, ((r.oct ?? 0) / maxOct) * 100)}%` }} />
                          </span>
                          <span className="yt-bar yt-bar--short">
                            <i style={{ width: `${Math.max(0, ((r.nov ?? 0) / maxOct) * 100)}%` }} />
                          </span>
                        </td>
                        {showEst && <td className="yt-num">{r.est !== null ? signed(r.est) : "–"}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </ShowMore>
        )}
        <p className="yt-lead muted">
          Quelle bis {madeDay ?? "–"}: vidIQ (öffentliche Statistikseiten). YouTube gibt Abozahlen nur auf drei Stellen gerundet heraus – bei 2,38 Mio. Abos ändert sich die Zahl
          erst in 10.000er-Schritten, kleine Monatszuwächse großer Kanäle erscheinen deshalb als 0 oder ±10 Tsd. Seit dem 30.11. misst der Tracker selbst (stündlich offiziell,
          alle 6 Stunden zusätzlich eine Schätzung von Mixerno auf die Person genau).
          {missing.length > 0 && <> Ohne Verlauf bei vidIQ: {missing.join(", ")}.</>}
        </p>
      </div>
    </section>
  );
}
