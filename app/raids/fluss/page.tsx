import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { DayPicker } from "@/components/DayPicker";
import { getEventDays } from "@/lib/players/activeDays";
import { loadTracker } from "@/lib/core/data";
import { getDb } from "@/lib/core/db";
import { connection } from "next/server";
import { dayBounds, getDayLanes, getDays } from "@/lib/viewers/viewerMigration";
import { VOICE_COLORS } from "@/lib/voice/voiceGantt";
import { num } from "@/lib/ui/format";
import "./raidfluss.css";

export const metadata: Metadata = { title: "Raid-Fluss" };

const clock = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/* Maße des Graphen (viewBox) */
const W = 1400;
const LEFT = 24;
const RIGHT = 20;
const TOP = 40;
const GAP = 40;
/** Bänder ohne Raid erst ab so vielen Zuschauerstunden am Tag */
const MIN_HOURS = 100;
/** Zwei Streams teilen sich eine Zeile, wenn so viele 5-Minuten-Abschnitte dazwischen frei sind (1 Stunde) */
const ROW_PAD = 12;

type Raid = { at: number; from: string | null; login: string; to: string; viewers: number };

async function loadRaids(a: number, b: number): Promise<Raid[]> {
  const r = await (await getDb()).query<{ at: Date; player: string | null; value: number | null; target: string | null; login: string | null }>(
    `SELECT at, player, value, meta->>'raidTargetPlayerId' AS target, meta->>'raidLogin' AS login FROM events
      WHERE type = 'raid' AND at >= $1 AND at < $2 ORDER BY at`,
    [new Date(a), new Date(b)],
  );
  return r.rows.flatMap((e) => (e.target ? [{ at: e.at.getTime(), from: e.player, login: e.login ?? e.player ?? "?", to: e.target, viewers: e.value ?? 0 }] : []));
}

/**
 * Raid-Fluss eines Tages: jeder Streamer ein Band, Dicke = Zuschauer (Wurzel, damit kleine Streams sichtbar bleiben),
 * Raids als Bänder von einem Stream in den anderen, gleich dick wie die Zuschauer, die sie mitbringen. Raids von
 * außerhalb (keine Teilnehmer) kommen aus der obersten Zeile.
 */
async function Inner(props: PageProps<"/raids/fluss">) {
  await connection();
  const [sp, { state }] = await Promise.all([props.searchParams, loadTracker()]);
  // Nur Tage mit Raids
  const raidDays = new Set((await getEventDays(["raid"])).all);
  const viewerDays = [...(await getDays())].sort();
  const withRaids = viewerDays.filter((d) => raidDays.has(d));
  const days = withRaids.length ? withRaids : viewerDays;
  const want = typeof sp.tag === "string" && days.includes(sp.tag) ? sp.tag : null;
  // ohne Wahl: der Tag mit den meisten Raids unter Teilnehmern
  let day = want;
  if (!day) {
    const all = await loadRaids(dayBounds(days[0])[0], dayBounds(days.at(-1)!)[1]);
    const per = new Map<string, number>();
    for (const r of all) if (r.from) per.set(dayKeyOf(r.at), (per.get(dayKeyOf(r.at)) ?? 0) + 1);
    day = [...per].sort((x, y) => y[1] - x[1])[0]?.[0] ?? days.at(-1)!;
  }
  const [a, b] = dayBounds(day);
  const [{ times, lanes: all }, raids] = await Promise.all([getDayLanes(day), loadRaids(a, b)]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const involved = new Set(raids.flatMap((r) => (r.from ? [r.from, r.to] : [r.to])));
  const first = (v: number[]) => v.findIndex((x) => x > 0);
  const last = (v: number[]) => v.length - 1 - [...v].reverse().findIndex((x) => x > 0);
  let lanes = all
    .filter((l) => state.players[l.id] && (l.hours >= MIN_HOURS || involved.has(l.id)))
    .sort((x, y) => first(x.values) - first(y.values) || y.hours - x.hours);
  // Reihenfolge: wer sich raidet, rückt zusammen (Schwerpunkt der Raid-Partner, gewichtet nach Zuschauern), damit die
  // Raid-Bänder kurz bleiben; Start ist die Reihenfolge des Live-Gehens
  const ids = new Set(lanes.map((l) => l.id));
  const links = raids.filter((r) => r.from && ids.has(r.from) && ids.has(r.to) && r.from !== r.to);
  for (let it = 0; it < 40; it++) {
    const pos = new Map(lanes.map((l, i) => [l.id, i]));
    const score = new Map(lanes.map((l, i) => [l.id, [i, 1]]));
    for (const r of links) {
      const w = Math.sqrt(r.viewers) / 10;
      const f = score.get(r.from!)!;
      const t = score.get(r.to)!;
      f[0] += pos.get(r.to)! * w;
      f[1] += w;
      t[0] += pos.get(r.from!)! * w;
      t[1] += w;
    }
    const key = (id: string) => score.get(id)![0] / score.get(id)![1];
    lanes = [...lanes].sort((x, y) => key(x.id) - key(y.id));
  }
  // Zeilen teilen: in dieser Reihenfolge in die erste Zeile, in der zeitlich Platz ist
  const rowsUsed: [number, number][][] = [];
  const row = new Map<string, number>();
  for (const l of lanes) {
    const a0 = first(l.values) - ROW_PAD;
    const b0 = last(l.values) + ROW_PAD;
    let r = rowsUsed.findIndex((list) => list.every(([x, y]) => b0 < x || a0 > y));
    if (r < 0) r = rowsUsed.push([]) - 1;
    rowsUsed[r].push([first(l.values), last(l.values)]);
    row.set(l.id, r);
  }
  const shown = raids.filter((r) => row.has(r.to));
  const outside = shown.some((r) => !r.from || !row.has(r.from));
  const y0 = TOP + (outside ? GAP * 1.4 : 0);
  const laneY = (i: number) => y0 + i * GAP + GAP / 2;
  const H = y0 + rowsUsed.length * GAP + 30;
  const X = (t: number) => LEFT + ((t - a) / (b - a)) * (W - LEFT - RIGHT);
  const peak = Math.max(1, ...lanes.flatMap((l) => l.values), ...shown.map((r) => r.viewers));
  const K = (GAP * 2.2) / Math.sqrt(peak);
  const thick = (v: number) => K * Math.sqrt(Math.max(0, v));
  const step = times.length > 1 ? times[1] - times[0] : 300_000;

  const band = (l: (typeof lanes)[number]) => {
    const y = laneY(row.get(l.id)!);
    const parts: string[] = [];
    let run: [number, number][] = [];
    const flush = () => {
      if (run.length) {
        const top = run.map(([x, h]) => `${x.toFixed(1)},${(y - h / 2).toFixed(1)}`);
        const bot = [...run].reverse().map(([x, h]) => `${x.toFixed(1)},${(y + h / 2).toFixed(1)}`);
        parts.push(`M${top.join("L")}L${bot.join("L")}Z`);
      }
      run = [];
    };
    l.values.forEach((v, k) => {
      if (v <= 0) return flush();
      if (!run.length) run.push([X(times[k]), 0]);
      run.push([X(times[k] + step / 2), thick(v)]);
      if (!(l.values[k + 1] > 0)) run.push([X(times[k] + step), 0]);
    });
    flush();
    return parts.join("");
  };
  const peakOf = (l: (typeof lanes)[number]) => Math.max(...l.values);
  const hrefs = Object.fromEntries(days.map((d) => [d, `/raids/fluss?tag=${d}`]));
  const ticks = Array.from({ length: 9 }, (_, i) => a + (i * (b - a)) / 8);

  return (
    <>
      <PageHead eyebrow="Twitch · Raids" title="Raid-Fluss">
        <p className="lead">
          Ein Tag Twitch als Fluss: Jeder Streamer ist ein Band, so dick wie seine Zuschauer gerade (Wurzel, damit auch kleine Streams zu sehen sind).
          Jeder Raid fließt als lila Band von einem Stream in den anderen, so dick wie die Zuschauer, die er mitbringt. Raids von außerhalb kommen von oben. Wer sich raidet, steht nah beieinander; Streams, die sich zeitlich nicht überschneiden, teilen sich eine Zeile.
        </p>
      </PageHead>
      <Section tight>
        <DayPicker hrefs={hrefs} day={day} />
        {lanes.length === 0 ? (
          <p>Keine Zuschauerdaten für diesen Tag.</p>
        ) : (
          <div className="rf">
            <svg className="rf__svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Raid-Fluss am ${day}: ${lanes.length} Streams, ${shown.length} Raids`}>
              {ticks.map((t) => (
                <g key={t} className="rf__tick">
                  <line x1={X(t)} x2={X(t)} y1={TOP - 14} y2={H - 24} />
                  <text x={X(t)} y={TOP - 20} textAnchor="middle">
                    {clock.format(t)}
                  </text>
                </g>
              ))}
              {outside && (
                <text className="rf__label rf__label--out" x={LEFT} y={TOP + GAP * 0.2}>
                  von außerhalb
                </text>
              )}
              {rowsUsed.map((_, r) => (
                <line key={r} className="rf__lane" x1={LEFT} x2={W - RIGHT} y1={laneY(r)} y2={laneY(r)} />
              ))}
              {lanes.map((l, i) => {
                const col = VOICE_COLORS[i % VOICE_COLORS.length];
                const k = first(l.values);
                const y = laneY(row.get(l.id)!);
                // Name am Anfang des Bands, darüber
                const h = Math.max(...l.values.slice(k, k + 6).map(thick));
                return (
                  <g key={l.id}>
                    <title>{`${name(l.id)} · Spitze ${num(peakOf(l))} Zuschauer · ${num(l.hours)} Zuschauerstunden`}</title>
                    <path d={band(l)} fill={col} fillOpacity={0.55} stroke={col} strokeWidth={1} />
                    <text className="rf__label" x={X(times[k]) + 2} y={y - Math.min(h / 2, GAP * 0.9) - 4}>
                      {name(l.id)}
                    </text>
                  </g>
                );
              })}
              {shown.map((r, j) => {
                const x = X(r.at);
                const yf = r.from && row.has(r.from) ? laneY(row.get(r.from)!) : TOP + GAP * 0.5;
                const yt = laneY(row.get(r.to)!);
                const w = Math.max(1.5, thick(r.viewers));
                const dx = Math.min(60, 12 + Math.abs(yt - yf) * 0.15);
                return (
                  <g key={j} className="rf__raid">
                    <title>{`${clock.format(r.at)} Uhr · Raid ${r.from ? name(r.from) : r.login} → ${name(r.to)} · ${num(r.viewers)} Zuschauer`}</title>
                    <path d={`M${x - dx},${yf} C${x},${yf} ${x},${yt} ${x + dx},${yt}`} strokeWidth={w} />
                    {(!r.from || !row.has(r.from)) && r.viewers >= 1000 && (
                      <text className="rf__ext" x={x} y={TOP + GAP * 0.5 - 8} textAnchor="middle">
                        {r.login}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
        {shown.length > 0 && (
          <div className="yt-scroll">
            <table className="rf__table">
              <thead>
                <tr>
                  <th>Uhrzeit</th>
                  <th>Von</th>
                  <th>Zu</th>
                  <th>Zuschauer</th>
                </tr>
              </thead>
              <tbody>
                {[...shown]
                  .sort((x, y) => y.viewers - x.viewers)
                  .map((r, j) => (
                    <tr key={j}>
                      <td>{clock.format(r.at)}</td>
                      <td>{r.from ? name(r.from) : `${r.login} (extern)`}</td>
                      <td>{name(r.to)}</td>
                      <td className="num">{num(r.viewers)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}

const dayFmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
const dayKeyOf = (ms: number) => dayFmt.format(new Date(ms));

export default function Page(props: PageProps<"/raids/fluss">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Twitch · Raids" title="Raid-Fluss" />}>
      <Inner {...props} />
    </Suspense>
  );
}
