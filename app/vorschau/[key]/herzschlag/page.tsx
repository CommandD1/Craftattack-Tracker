import { Suspense } from "react";
import { momentHref } from "@/lib/media/momentHref";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { DayPicker } from "@/components/DayPicker";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Fig } from "@/components/Fig";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { loadBeat, type Beat } from "@/lib/preview/heartbeat";
import { getStreamers } from "@/lib/viewers/viewerMigration";
import { viewerHoursByPlayer } from "@/lib/twitch/adEstimate";
import { num } from "@/lib/ui/format";
import "./herzschlag.css";

export const metadata: Metadata = { title: "Stream-Herzschlag" };

const clock = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/* Maße (viewBox) */
const W = 1400;
const L = 96;
const R = 16;
const VIEW_H = 230;
const LANE = 34;
const LANES = ["Abos", "Bits", "Clips", "Server", "Spiel", "Voicechat"] as const;
const TOP = 26;
const H = TOP + VIEW_H + 14 + LANES.length * LANE + 26;

/** Abos und Bits stehen nur im Twitch-Chat */
const NOT_READ = "Unbekannt: Der Twitch-Chat dieses Streams wurde nicht gelesen";

/** Link in die Aufnahme an dieser Stelle, wenn es ein VOD gibt */
function vodAt(beat: Beat, t: number): string | null {
  const v = beat.day.vods.find((s) => t >= s.from && t <= s.to);
  if (!v) return null;
  const s = Math.max(0, Math.round((t - v.vodStart) / 1000));
  return momentHref(v.vodId, s);
}

function Chart({ beat, name }: { beat: Beat; name: (id: string) => string }) {
  const { from, to } = beat;
  const span = Math.max(1, to - from);
  const x = (t: number) => L + ((t - from) / span) * (W - L - R);
  const maxV = Math.max(1, ...beat.day.points.map((p) => p[1]));
  const vy = (v: number) => TOP + VIEW_H - (v / maxV) * VIEW_H;
  const laneY = (i: number) => TOP + VIEW_H + 14 + i * LANE;

  // Zuschauerfläche; Lücken über 15 Min unterbrechen
  const segs: [number, number][][] = [];
  let cur: [number, number][] = [];
  for (const p of beat.day.points) {
    if (cur.length && p[0] - cur[cur.length - 1][0] > 15 * 60_000) {
      segs.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) segs.push(cur);
  const area = (s: [number, number][]) => `M${x(s[0][0])},${vy(0)} ${s.map((p) => `L${x(p[0]).toFixed(1)},${vy(p[1]).toFixed(1)}`).join(" ")} L${x(s[s.length - 1][0])},${vy(0)} Z`;

  // Stunden-Achse
  const ticks: number[] = [];
  const step = span > 14 * 3600_000 ? 2 * 3600_000 : 3600_000;
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) ticks.push(t);

  // Abos und Bits je 5 Minuten
  const bin = 5 * 60_000;
  const bins = (rows: { at: number; n: number }[]) => {
    const m = new Map<number, number>();
    for (const r of rows) m.set(Math.floor(r.at / bin) * bin, (m.get(Math.floor(r.at / bin) * bin) ?? 0) + r.n);
    return [...m];
  };
  const subBins = bins(beat.subs);
  const bitBins = bins(beat.cheers.map((c) => ({ at: c.at, n: c.bits })));
  const maxSub = Math.max(1, ...subBins.map((b) => b[1]));
  const maxBit = Math.max(1, ...bitBins.map((b) => b[1]));
  const bw = Math.max(1.5, (bin / span) * (W - L - R) - 0.5);
  const maxClip = Math.max(1, ...beat.clips.map((c) => c.views));

  const shared = beat.day.markers.filter((m) => m.kind === "shared_start" || m.kind === "shared_end");
  const sharedSpans: [number, number, string][] = [];
  for (const m of shared) if (m.kind === "shared_start") sharedSpans.push([m.at, shared.find((e) => e.kind === "shared_end" && e.at > m.at && e.other === m.other)?.at ?? to, m.other ?? ""]);

  return (
    <svg className="hb" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Stream-Herzschlag">
      {/* Raster */}
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={TOP} y2={H - 22} className="hb__grid" />
          <text x={x(t)} y={H - 6} className="hb__tick" textAnchor="middle">
            {clock.format(t)}
          </text>
        </g>
      ))}
      {/* Geteilter Chat als Hintergrund */}
      {sharedSpans.map(([a, b, o], i) => (
        <rect key={i} x={x(a)} y={TOP} width={Math.max(1, x(b) - x(a))} height={VIEW_H} className="hb__shared">
          <title>{`Geteilter Chat mit ${name(o)}: ${clock.format(a)}–${clock.format(b)}`}</title>
        </rect>
      ))}
      {/* Auffälligkeiten */}
      {beat.day.anomalies.map((a, i) => (
        <rect key={`an${i}`} x={x(a.from)} y={TOP} width={Math.max(2, x(a.to) - x(a.from))} height={VIEW_H} className={`hb__anom hb__anom--${a.kind}`}>
          <title>{`${a.kind === "hype" ? "Hype" : "Einbruch"} ${clock.format(a.from)}–${clock.format(a.to)}: ${a.change > 0 ? "+" : ""}${num(a.change)} Zuschauer (üblich ${num(a.expected)})${a.reasons.length ? ` · ${a.reasons.map((r) => (r.other ? `${r.kind} ${name(r.other)}` : r.kind)).join(", ")}` : ""}`}</title>
        </rect>
      ))}
      {segs.map((s, i) => (
        <path key={i} d={area(s)} className="hb__area" />
      ))}
      <text x={L - 8} y={vy(maxV) + 4} className="hb__axis" textAnchor="end">
        {num(maxV)}
      </text>
      <text x={L - 8} y={vy(0)} className="hb__axis" textAnchor="end">
        0
      </text>
      {/* Raids */}
      {beat.day.markers
        .filter((m) => m.kind === "raid_in" || m.kind === "raid_out")
        .map((m, i) => {
          const p = beat.day.points.reduce((best, q) => (Math.abs(q[0] - m.at) < Math.abs(best[0] - m.at) ? q : best), beat.day.points[0]);
          const inn = m.kind === "raid_in";
          return (
            <g key={`r${i}`} className={inn ? "hb__raid hb__raid--in" : "hb__raid hb__raid--out"}>
              <line x1={x(m.at)} x2={x(m.at)} y1={vy(p[1]) + (inn ? -34 : 0)} y2={vy(p[1]) + (inn ? 0 : -34)} />
              <circle cx={x(m.at)} cy={vy(p[1]) - 34} r={5} />
              <title>{`${inn ? "Raid von" : "Raid zu"} ${m.other ? name(m.other) : "?"}${m.viewers ? ` · ${num(m.viewers)} Zuschauer` : ""} · ${clock.format(m.at)}`}</title>
            </g>
          );
        })}
      {/* Follower-Schübe */}
      {beat.bursts.map((f, i) => (
        <g key={`f${i}`} className="hb__burst">
          <path d={`M${x(f.at)},${TOP + 4} l-5,-8 h10 z`} />
          <title>{`+${num(f.n)} Follower · ${clock.format(f.at)}`}</title>
        </g>
      ))}

      {/* Spuren */}
      {LANES.map((l, i) => (
        <g key={l}>
          <line x1={L} x2={W - R} y1={laneY(i) + LANE - 2} y2={laneY(i) + LANE - 2} className="hb__lane" />
          <text x={L - 8} y={laneY(i) + LANE / 2 + 4} className="hb__label" textAnchor="end">
            {l}
          </text>
        </g>
      ))}
      {!beat.chatRead &&
        [0, 1].map((i) => (
          <g key={`u${i}`}>
            <rect x={L} width={W - L - R} y={laneY(i)} height={LANE - 2} fill="transparent" />
            <line x1={L} x2={W - R} y1={laneY(i) + LANE / 2} y2={laneY(i) + LANE / 2} className="hb__unread" />
            <title>{NOT_READ}</title>
          </g>
        ))}
      {subBins.map(([t, n]) => (
        <rect key={`s${t}`} x={x(t)} width={bw} y={laneY(0) + LANE - 3 - (n / maxSub) * (LANE - 6)} height={(n / maxSub) * (LANE - 6)} className="hb__sub">
          <title>{`${num(n)} Abos · ${clock.format(t)}`}</title>
        </rect>
      ))}
      {bitBins.map(([t, n]) => (
        <rect key={`b${t}`} x={x(t)} width={bw} y={laneY(1) + LANE - 3 - (n / maxBit) * (LANE - 6)} height={(n / maxBit) * (LANE - 6)} className="hb__bits">
          <title>{`${num(n)} Bits · ${clock.format(t)}`}</title>
        </rect>
      ))}
      {beat.clips.map((c, i) => (
        <a key={`c${i}`} href={c.url} target="_blank" rel="noopener noreferrer">
          <circle cx={x(c.at)} cy={laneY(2) + LANE / 2 - 1} r={2 + Math.sqrt(c.views / maxClip) * 10} className="hb__clip">
            <title>{`Clip „${c.title}“ · ${num(c.views)} Aufrufe · ${clock.format(c.at)}`}</title>
          </circle>
        </a>
      ))}
      {beat.online.map(([a, b], i) => (
        <rect key={`o${i}`} x={x(a)} width={Math.max(1, x(b) - x(a))} y={laneY(3) + 8} height={LANE - 16} className="hb__on">
          <title>{`Auf dem Server ${clock.format(a)}–${clock.format(b)}`}</title>
        </rect>
      ))}
      {beat.afk.map(([a, b], i) => (
        <rect key={`k${i}`} x={x(a)} width={Math.max(1, x(b) - x(a))} y={laneY(3) + 8} height={LANE - 16} className="hb__afk">
          <title>{`AFK ${clock.format(a)}–${clock.format(b)}`}</title>
        </rect>
      ))}
      {beat.chat.map((c, i) => (
        <line key={`m${i}`} x1={x(c.at)} x2={x(c.at)} y1={laneY(4) + 10} y2={laneY(4) + LANE - 10} className="hb__chat">
          <title>{`Ingame-Chat ${clock.format(c.at)}: ${c.text}`}</title>
        </line>
      ))}
      {beat.advs.map((a, i) => (
        <g key={`a${i}`} className="hb__adv">
          <path d={`M${x(a.at)},${laneY(4) + 6} l4,8 l-8,0 z M${x(a.at)},${laneY(4) + LANE - 6} l4,-8 l-8,0 z`} />
          <title>{`Fortschritt „${a.text}“ · ${clock.format(a.at)}`}</title>
        </g>
      ))}
      {beat.deaths.map((d, i) => {
        const href = vodAt(beat, d.at);
        const mark = (
          <g className="hb__death">
            <path d={`M${x(d.at) - 5},${laneY(4) + LANE / 2 - 6} l10,10 m0,-10 l-10,10`} />
            <title>{`${d.text} · ${clock.format(d.at)}${href ? " · im VOD ansehen" : ""}`}</title>
          </g>
        );
        return href ? (
          <a key={`d${i}`} href={href} target="_blank" rel="noopener noreferrer">
            {mark}
          </a>
        ) : (
          <g key={`d${i}`}>{mark}</g>
        );
      })}
      {beat.voice.map((v, i) => (
        <rect key={`v${i}`} x={x(v.from)} width={Math.max(1, x(v.to) - x(v.from))} y={laneY(5) + 6 + (i % 2) * 4} height={LANE - 16} className="hb__voice">
          <title>{`Voicechat ${clock.format(v.from)}–${clock.format(v.to)} mit ${v.names.join(", ")}`}</title>
        </rect>
      ))}
    </svg>
  );
}

async function Inner(props: PageProps<"/vorschau/[key]/herzschlag">) {
  const [root, sp, { state }] = await Promise.all([previewGate(props.params), props.searchParams, loadTracker()]);
  const streamers = await getStreamers();
  const vh = await viewerHoursByPlayer();
  const pick = streamers
    .filter((id) => state.players[id])
    .map((id) => ({ id, name: state.players[id].name, uuid: state.players[id].uuid, alias: state.players[id].twitchLogin ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const wanted = typeof sp.spieler === "string" && pick.some((p) => p.id === sp.spieler) ? sp.spieler : null;
  const id = wanted ?? [...vh].filter(([p]) => state.players[p]).sort((a, b) => b[1] - a[1])[0]?.[0] ?? pick[0]?.id;
  const tag = typeof sp.tag === "string" ? sp.tag : undefined;
  const beat = id ? await loadBeat(id, tag) : null;
  const name = (p: string) => state.players[p]?.name ?? p;
  const base = `${root}/herzschlag`;
  const hrefs = beat ? Object.fromEntries(beat.day.days.map((d) => [d, `${base}?spieler=${id}&tag=${d}`])) : {};
  const peak = beat ? Math.max(0, ...beat.day.points.map((p) => p[1])) : 0;
  const onMin = beat ? beat.online.reduce((a, [x, y]) => a + (y - x), 0) / 60_000 : 0;

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Stream-Herzschlag" tone="twitch">
        <p className="lead">Alles, was in einem Stream passiert, auf einer Zeitachse.</p>
      </PageHead>
      <Section tone="paper">
        <div className="hb-bar">
          <PlayerPickNav players={pick} value={id ?? null} base={base} label="Streamer" />
          {beat && <DayPicker hrefs={hrefs} day={beat.day.day} />}
        </div>
        {!beat ? (
          <p>Keine Streamdaten.</p>
        ) : (
          <>
            <dl className="grid st-figs st-figs--6">
              <Fig label="Höchstwert" tone="twitch">{num(peak)}</Fig>
              <Fig label="Abos" tone="twitch" hint={beat.chatRead ? undefined : NOT_READ}>{beat.chatRead ? num(beat.subs.reduce((a, s) => a + s.n, 0)) : "?"}</Fig>
              <Fig label="Bits" tone="gold" hint={beat.chatRead ? undefined : NOT_READ}>{beat.chatRead ? num(beat.cheers.reduce((a, c) => a + c.bits, 0)) : "?"}</Fig>
              <Fig label="Clips" tone="diamond">{num(beat.clips.length)}</Fig>
              <Fig label="Auf dem Server" tone="grass" unit="h">{(onMin / 60).toLocaleString("de-DE", { maximumFractionDigits: 1 })}</Fig>
              <Fig label="Tode" tone="redstone">{num(beat.deaths.length)}</Fig>
            </dl>
            <div className="hb-wrap">
              <Chart beat={beat} name={name} />
            </div>
            <ul className="hb-legend" aria-label="Legende">
              <li><i className="hb-k hb-k--area" /> Zuschauer</li>
              <li><i className="hb-k hb-k--raid" /> Raid rein / raus</li>
              <li><i className="hb-k hb-k--shared" /> Geteilter Chat</li>
              <li><i className="hb-k hb-k--hype" /> Hype / Einbruch</li>
              <li><i className="hb-k hb-k--burst" /> Follower-Schub</li>
              <li><i className="hb-k hb-k--clip" /> Clip (Größe = Aufrufe)</li>
              <li><i className="hb-k hb-k--death" /> Tod (Klick = VOD)</li>
              <li><i className="hb-k hb-k--adv" /> Fortschritt</li>
              <li><i className="hb-k hb-k--chat" /> Ingame-Chat</li>
              {!beat.chatRead && <li><i className="hb-k hb-k--unread" /> Nicht erfasst</li>}
            </ul>
          </>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/herzschlag">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
