import { GanttHead } from "@/components/GanttHead";
import { playerHref } from "@/lib/ui/playerHref";
import Link from "next/link";
import { Play } from "lucide-react";
import { Explain } from "@/components/Explain";
import { GanttLiveSegment } from "@/components/GanttLiveSegment";
import { Head } from "@/components/Head";
import { duration, num, time } from "@/lib/ui/format";
import type { DayNav, TimelineRow } from "@/lib/stats/dayTimeline";
import { getVoiceGantt } from "@/lib/voice/voiceGantt";
import { getTrackerGaps } from "@/lib/players/sessions";

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21];
/** Mitspieler mit weniger gemeinsamer Zeit erst auf Wunsch (Spielerfilter) */
const MIN_SHARED = 10;
/** Namen im Tooltip, Rest als „und N weiteren“ */
const TIP_NAMES = 8;

type Names = Record<string, { name: string; uuid: string }>;

/**
 * Voicechat-Ansicht des Zeitstrahls: je Spieler die Gruppen des Tages (Farbe = Gruppe), dahinter blass die
 * Online-Zeit. Tooltip = Gruppe, Klick = VOD an dieser Stelle (wie die Live-Balken). Daten: lib/voice/voiceGantt.ts.
 */
export async function VoiceView({
  nav,
  now,
  online,
  names,
  player,
  all,
  allHref,
}: {
  nav: DayNav;
  now: number;
  online: TimelineRow[];
  names: Names;
  player: string | null;
  all: boolean;
  allHref: string;
}) {
  const [{ rows: allRows, groups, hasData }, allGaps] = await Promise.all([getVoiceGantt(nav.day, nav.from, Math.min(nav.to, now), player), getTrackerGaps()]);
  // Tracker-Aussetzer an diesem Tag: dort fehlt die Online-Zeit, der Voicechat kann trotzdem stimmen
  const gaps = allGaps.filter((g) => g.from < nav.to && g.to > nav.from);
  const name = (id: string) => names[id]?.name ?? id;
  const rows = player && !all ? allRows.filter((r) => r.id === player || r.shared >= MIN_SHARED) : allRows;
  const hidden = allRows.length - rows.length;
  const onlineOf = new Map(online.map((r) => [r.id, r.online]));
  const span = nav.to - nav.from;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - nav.from) / span) * 100));
  const edge = (a: number, b: number) => ((pct(a) + pct(b)) / 2 > 72 ? "right" : (pct(a) + pct(b)) / 2 < 18 ? "left" : undefined);
  const hm = (t: number) => time(new Date(t).toISOString());
  const total = allRows.reduce((s, r) => s + r.minutes, 0);
  const me = player ? allRows.find((r) => r.id === player) : null;

  return (
    <div className="box" data-tone="white" id="voicechat">
      <div className="stat-card__head">
        <h3 className="t-3">Wer war mit wem im Voicechat</h3>
        <p className="muted">
          {!hasData
            ? "Für diesen Tag gibt es keine Voicechat-Daten."
            : player
              ? me
                ? `${name(player)}: ${duration(me.minutes * 60)} in Gruppen, mit ${num(allRows.length - 1)} Spielern.`
                : `${name(player)} war an diesem Tag in keiner erkannten Gruppe.`
              : `${num(allRows.length)} Spieler in Gruppen · ${num(groups)} Gruppen · ${duration(total * 60)} zusammen.`}
          {hidden > 0 && (
            <>
              {" "}
              <Link href={allHref} scroll={false}>
                {num(hidden)} mit weniger als {MIN_SHARED} Min zeigen
              </Link>
            </>
          )}
        </p>
      </div>
      <ul className="legend" style={{ marginBottom: 12 }}>
        <li>
          <i className="legend__voice" /> in einer Gruppe, Farbe = Gruppe (bleibt, solange es ungefähr dieselbe ist)
        </li>
        {player && (
          <li>
            <i className="legend__voice" style={{ opacity: 0.3 }} /> ohne {name(player)}
          </li>
        )}
        <li>
          <i className="legend__presence" /> auf dem Server
        </li>
        {gaps.length > 0 && (
          <li>
            <i className="legend__nodata" /> keine Serverdaten (Tracker-Aussetzer)
          </li>
        )}
      </ul>
      {rows.length > 0 && (
        <div className="gantt" role="table" aria-label="Voicechat-Gruppen pro Spieler">
          <GanttHead hours={HOURS} sum={player ? `mit ${name(player)}` : "im Voicechat"} />
          {rows.map((r) => (
            <div className="gantt__row" role="row" key={r.id} data-me={r.id === player || undefined}>
              <Link className="gantt__name" href={playerHref(r.id)} role="rowheader">
                <Head id={r.id} uuid={names[r.id]?.uuid ?? ""} name={name(r.id)} size={24} decorative />
                <span>{name(r.id)}</span>
              </Link>
              <div className="gantt__track" role="cell">
                {gaps.map((g, k) => (
                  <span key={`g${k}`} className="gantt__nodata" style={{ left: `${pct(g.from)}%`, width: `${Math.max(0.3, pct(g.to) - pct(g.from))}%` }} aria-hidden="true" />
                ))}
                {(onlineOf.get(r.id) ?? []).map(([a, b], k) => (
                  <span key={`o${k}`} className="gantt__presence" style={{ left: `${pct(a)}%`, width: `${Math.max(0.3, pct(b) - pct(a))}%` }} aria-hidden="true" />
                ))}
                {r.bars.map((v, k) => {
                  const tip = `${name(r.id)} · ${hm(v.a)}–${hm(v.b)} · ${duration((v.b - v.a) / 1000)} · ${v.with.length ? `mit ${v.with.slice(0, TIP_NAMES).map(name).join(", ")}${v.with.length > TIP_NAMES ? ` und ${v.with.length - TIP_NAMES} weiteren` : ""}` : "Gruppe"}${v.dim ? ` · ohne ${name(player!)}` : ""}`;
                  return (
                    <GanttLiveSegment
                      key={`v${k}`}
                      className="gantt__voice"
                      vod={v.vod ? { kind: "twitch", id: v.vod } : null}
                      player={r.id}
                      startOffset={v.vod ? v.offset : null}
                      start={v.a}
                      end={v.b}
                      style={{ left: `${pct(v.a)}%`, width: `${Math.max(0.3, pct(v.b) - pct(v.a))}%`, background: v.color, opacity: v.dim ? 0.3 : undefined }}
                      edge={edge(v.a, v.b)}
                      tip={tip}
                    />
                  );
                })}
              </div>
              <span className="gantt__sum num" role="cell">
                {duration((player && r.id !== player ? r.shared : r.minutes) * 60)}
                {player && r.id !== player && <small className="gantt__afk-sum">{duration(r.minutes * 60)} insgesamt</small>}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="muted" style={{ fontSize: "0.875rem", marginTop: 8 }}>
        <Play size={14} aria-hidden style={{ verticalAlign: -2 }} /> Klick auf einen Balken öffnet das VOD{" "}
        <Explain label="Woher die Daten kommen">
          Aus der Gruppenliste im Bild der gescannten Streams, darum nur, was ein Streamer im Bild hatte, und nur Zeit, in der der Spieler laut Tracker auf dem
          Server war (bei Tracker-Aussetzern lässt sich das nicht prüfen).
        </Explain>{" "}
        · <Link href="/voicechat">Mehr zum Voicechat</Link> ·{" "}
        <Link href={`/treffpunkt?tag=${nav.day}${player ? `&spieler=${encodeURIComponent(player)}` : ""}`}>Diesen Tag im Treffpunkt abspielen</Link>
      </p>
    </div>
  );
}
