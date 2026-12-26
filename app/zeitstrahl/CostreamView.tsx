import { GanttHead } from "@/components/GanttHead";
import { playerHref } from "@/lib/ui/playerHref";
import Link from "next/link";
import { Play } from "lucide-react";
import { Explain } from "@/components/Explain";
import { GanttLiveSegment, type LiveVod } from "@/components/GanttLiveSegment";
import { Head } from "@/components/Head";
import { duration, num, time } from "@/lib/ui/format";
import type { DayNav, TimelineRow } from "@/lib/stats/dayTimeline";
import { getCostreamSpans } from "@/lib/twitch/costreamPairs";
import { loadAllSessions } from "@/lib/players/sessions";
import { caSpans, onlineIndex } from "@/lib/players/onlineSpans";
import { findVodAt } from "@/lib/twitch/twitch";

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21];

type Names = Record<string, { name: string; uuid: string }>;
type Bar = { a: number; b: number; with: string[]; color: string; dim: boolean; est: boolean; vod: LiveVod | null; offset: number | null };

/** Feste Farbe je Runde (alle Beteiligten), damit dieselbe Runde in jeder Zeile gleich aussieht */
function colorOf(ids: string[]): string {
  let h = 0;
  for (const c of ids.join("|")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 62% 52%)`;
}

/**
 * Zeitstrahl, Ansicht „Gemeinsam live“: je Spieler die Zeit, in der er mit anderen über Twitch „Gemeinsam streamen“
 * live war (lib/twitch/costreamPairs.ts). Farbe = Runde, Tooltip = mit wem, Klick = VOD. Blass dahinter: live.
 * `ca`: nur die Zeit, in der mindestens einer der beiden auf CraftAttack war (Schätzung nur aus solchen Clips); sonst alles.
 */
export async function CostreamView({
  nav,
  now,
  online,
  names,
  logins,
  player,
  ca,
}: {
  nav: DayNav;
  now: number;
  online: TimelineRow[];
  names: Names;
  logins: Record<string, string | undefined>;
  player: string | null;
  ca: boolean;
}) {
  const to = Math.min(nav.to, now);
  const all = (await getCostreamSpans(ca ? "ca" : "alle")).filter((s) => s.from < to && s.to > nav.from && names[s.a] && names[s.b]);
  const idx = ca ? onlineIndex(await loadAllSessions(), now) : null;
  const spans = idx ? all.flatMap((s) => caSpans(idx, "einer", s.a, s.b, s.from, s.to).map(([from, b]) => ({ ...s, from, to: b }))) : all;
  // Je Spieler: Abschnitte mit gleicher Runde zusammenlegen (Grenzen aller Paar-Abschnitte, dazwischen die Partner)
  const per = new Map<string, { from: number; to: number; o: string; est: boolean }[]>();
  for (const s of spans) {
    const a = Math.max(s.from, nav.from), b = Math.min(s.to, to);
    for (const [x, o] of [[s.a, s.b], [s.b, s.a]]) (per.get(x) ?? per.set(x, []).get(x)!).push({ from: a, to: b, o, est: Boolean(s.estimated) });
  }
  const rows = await Promise.all(
    [...per].map(async ([id, list]) => {
      const cuts = [...new Set(list.flatMap((l) => [l.from, l.to]))].sort((x, y) => x - y);
      const bars: Omit<Bar, "vod" | "offset">[] = [];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const a = cuts[i], b = cuts[i + 1];
        const here = list.filter((l) => l.from <= a && l.to >= b);
        const w = [...new Set(here.map((l) => l.o))].sort();
        if (!w.length) continue;
        const est = here.every((l) => l.est);
        const last = bars[bars.length - 1];
        if (last && last.b === a && last.with.join() === w.join() && last.est === est) last.b = b;
        else bars.push({ a, b, with: w, est, color: colorOf([id, ...w].sort()), dim: Boolean(player && id !== player && !w.includes(player)) });
      }
      const login = logins[id];
      const withVod: Bar[] = await Promise.all(
        bars.map(async (v) => {
          const tw = login ? await findVodAt(login, v.a).catch(() => null) : null;
          return { ...v, vod: tw ? ({ kind: "twitch", id: tw.vodId } as LiveVod) : null, offset: tw ? tw.offset : null };
        }),
      );
      const seconds = bars.reduce((s, v) => s + (v.b - v.a) / 1000, 0);
      const shared = player ? bars.filter((v) => v.with.includes(player)).reduce((s, v) => s + (v.b - v.a) / 1000, 0) : 0;
      return { id, bars: withVod, seconds, shared };
    }),
  );
  const shown = rows
    .filter((r) => !player || r.id === player || r.shared > 0)
    .sort((x, y) => Number(y.id === player) - Number(x.id === player) || (player ? y.shared - x.shared : 0) || y.seconds - x.seconds);
  const name = (id: string) => names[id]?.name ?? id;
  const liveOf = new Map(online.map((r) => [r.id, r.live]));
  const span = nav.to - nav.from;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - nav.from) / span) * 100));
  const edge = (a: number, b: number) => ((pct(a) + pct(b)) / 2 > 72 ? "right" : (pct(a) + pct(b)) / 2 < 18 ? "left" : undefined);
  const hm = (t: number) => time(new Date(t).toISOString());
  const me = player ? rows.find((r) => r.id === player) : null;

  return (
    <div className="box" data-tone="white" id="gemeinsam">
      <div className="stat-card__head">
        <h3 className="t-3">Wer mit wem live war</h3>
        <p className="muted">
          {!rows.length
            ? "An diesem Tag hat niemand gemeinsam gestreamt."
            : player
              ? me
                ? `${name(player)}: ${duration(me.seconds)} gemeinsam live, mit ${num(shown.length - 1)} Spielern.`
                : `${name(player)} hat an diesem Tag nicht gemeinsam gestreamt.`
              : `${num(rows.length)} Spieler · ${duration(rows.reduce((s, r) => s + r.seconds, 0))} gemeinsam live (je Spieler).`}
        </p>
      </div>
      <ul className="legend" style={{ marginBottom: 12 }}>
        <li>
          <i className="legend__voice" /> gemeinsam live, Farbe = Runde
        </li>
        <li title={`Vor dem 13.11.: aus Clips geschätzt (wer in einem Clip mitstreamt; Wechsel in der Mitte zwischen zwei Clips${ca ? "; nur Clips, bei denen jemand auf CraftAttack online war" : ""})`}>
          <i className="legend__voice legend__est" /> aus Clips geschätzt
        </li>
        <li>
          <i className="legend__live" /> live
        </li>
      </ul>
      {shown.length > 0 && (
        <div className="gantt" role="table" aria-label="Gemeinsam gestreamt pro Spieler">
          <GanttHead hours={HOURS} sum={player ? `mit ${name(player)}` : "gemeinsam"} />
          {shown.map((r) => (
            <div className="gantt__row" role="row" key={r.id} data-me={r.id === player || undefined}>
              <Link className="gantt__name" href={playerHref(r.id)} role="rowheader">
                <Head id={r.id} uuid={names[r.id]?.uuid ?? ""} name={name(r.id)} size={24} decorative />
                <span>{name(r.id)}</span>
              </Link>
              <div className="gantt__track" role="cell">
                {(liveOf.get(r.id) ?? []).map(([a, b], k) => (
                  <span key={`l${k}`} className="gantt__presence gantt__presence--live" style={{ left: `${pct(a)}%`, width: `${Math.max(0.3, pct(b) - pct(a))}%` }} aria-hidden="true" />
                ))}
                {r.bars.map((v, k) => (
                  <GanttLiveSegment
                    key={`c${k}`}
                    className={`gantt__voice${v.est ? " gantt__voice--est" : ""}`}
                    vod={v.vod}
                    player={r.id}
                    startOffset={v.offset}
                    start={v.a}
                    end={v.b}
                    style={{ left: `${pct(v.a)}%`, width: `${Math.max(0.3, pct(v.b) - pct(v.a))}%`, background: v.color, opacity: v.dim ? 0.3 : undefined }}
                    edge={edge(v.a, v.b)}
                    tip={`${name(r.id)} · ${hm(v.a)}–${hm(v.b)} · ${duration((v.b - v.a) / 1000)} · mit ${v.with.map(name).join(", ")}${v.est ? " · aus Clips geschätzt" : ""}`}
                  />
                ))}
              </div>
              <span className="gantt__sum num" role="cell">
                {duration(player && r.id !== player ? r.shared : r.seconds)}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="muted" style={{ fontSize: "0.875rem", marginTop: 8 }}>
        <Play size={14} aria-hidden style={{ verticalAlign: -2 }} /> Klick auf einen Balken öffnet das VOD{" "}
        <Explain label="Woher die Daten kommen">
          Twitch zeigt bei „Gemeinsam streamen“ (Stream Together), wer zusammen live ist; der Tracker liest das seit 13.11.2026 jede Minute mit. Davor ist es aus
          Clips geschätzt (schraffiert): Jeder Clip verrät, wer in dem Moment mitgestreamt hat; zwischen zwei Clips wechselt der Zustand in der Mitte. Es zählen nur Clips, bei denen jemand darauf gerade auf CraftAttack online war. Gezählt
          wird nur die Zeit, in der beide wirklich live waren.
        </Explain>
      </p>
    </div>
  );
}
