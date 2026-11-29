"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { VoicePublicDay, VoicePublicSeg } from "@/lib/voiceSummary";

/**
 * Öffentlicher Voicechat-Zeitstrahl eines Spieltags: Zeilen = Spieler, Balken = Zeit in einer Gruppe, Farbe = Gruppe.
 * Eine Gruppe behält ihre Farbe, solange sie ungefähr dieselbe bleibt; erst eine neue Gruppe bekommt die nächste Farbe
 * (berechnet im Export, scripts/chat/export-voice-public.mjs). Klick auf einen Balken setzt einen weißen Marker und zeigt die
 * Gruppe dieser Minute samt Link ins VOD.
 * Mit `player`: er oben, darunter alle, mit denen er an dem Tag in einer Gruppe war; Zeiten ohne ihn blass.
 */

type Players = Record<string, string>;
export const VOICE_COLORS = ["#4e79a7", "#f28e2b", "#59a14f", "#b07aa1", "#e15759", "#76b7b2", "#edc948", "#9c755f", "#ff9da7", "#17becf", "#bcbd22", "#8c564b"];
const PX = 2; // px je Minute
const ROW = 18;
const LEFT = 120;
const hm = (m: number) => {
  const c = m + 360;
  return `${String(Math.floor(c / 60) % 24).padStart(2, "0")}:${String(c % 60).padStart(2, "0")}`;
};
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`);
const vodUrl = (vod: string, s: number) => {
  const t = Math.max(0, Math.round(s));
  return `https://www.twitch.tv/videos/${encodeURIComponent(vod)}?t=${Math.floor(t / 3600)}h${Math.floor((t % 3600) / 60)}m${t % 60}s`;
};

export function VoiceGroupsTimeline({ day, players, player, hrefFor }: { day: string; players: Players; player: string | null; hrefFor: string }) {
  const [data, setData] = useState<VoicePublicDay | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // angeklickte Stelle: Spieler, Minute, Abschnitt (weißer Marker + Kasten mit VOD-Link)
  const [sel, setSel] = useState<{ p: string; m: number; s: VoicePublicSeg } | null>(null);

  useEffect(() => {
    let off = false;
    fetch(`/voicechat/zeitstrahl/tag/${day}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<VoicePublicDay>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => !off && setData(d))
      .catch((e) => !off && setErr(String(e?.message ?? e)));
    return () => {
      off = true;
    };
  }, [day]);

  const model = useMemo(() => {
    if (!data) return null;
    const rows = Object.entries(data.rows);
    let from = Infinity, to = -Infinity;
    for (const [, segs] of rows) for (const s of segs) {
      from = Math.min(from, s[0]);
      to = Math.max(to, s[1]);
    }
    // Gruppe je Spieler und Minute (für „mit wem“ und „ohne ihn“)
    const at = new Map<string, Map<number, number>>();
    for (const [p, segs] of rows) {
      const m = new Map<number, number>();
      for (const s of segs) for (let i = s[0]; i <= s[1]; i++) m.set(i, s[2]);
      at.set(p, m);
    }
    const minutes = new Map(rows.map(([p, segs]) => [p, segs.reduce((n, s) => n + s[1] - s[0] + 1, 0)]));
    const first = new Map(rows.map(([p, segs]) => [p, segs[0]?.[0] ?? 0]));
    return { from, to, at, minutes, first, rows: data.rows };
  }, [data]);

  const view = useMemo(() => {
    if (!model) return null;
    const me = player ? model.at.get(player) : null;
    if (!player || !me) {
      const rows = [...model.minutes.keys()].sort((x, y) => model.first.get(x)! - model.first.get(y)! || model.minutes.get(y)! - model.minutes.get(x)!);
      return { rows, from: model.from, to: model.to, shared: new Map<string, number>(), me: null as Map<number, number> | null };
    }
    const shared = new Map<string, number>();
    for (const [p, m] of model.at) {
      if (p === player) continue;
      let n = 0;
      for (const [i, g] of m) if (me.get(i) === g) n++;
      if (n) shared.set(p, n);
    }
    const mins = [...me.keys()];
    const rows = [player, ...[...shared.keys()].sort((x, y) => shared.get(y)! - shared.get(x)!)];
    return { rows, from: Math.max(model.from, Math.min(...mins) - 15), to: Math.min(model.to, Math.max(...mins) + 15), shared, me };
  }, [model, player]);

  if (err) return <p className="box" data-tone="redstone">Tag konnte nicht geladen werden: {err}</p>;
  if (!data || !model || !view) return <p className="muted">Lade …</p>;
  const name = (id: string) => players[id] ?? id;
  if (player && !view.me)
    return (
      <p>
        {name(player)} war an diesem Tag in keiner erkannten Gruppe. <Link href={hrefFor}>Alle Spieler zeigen</Link>
      </p>
    );

  const MIN_SHARED = 10;
  const rows = player && !all ? view.rows.filter((p) => p === player || (view.shared.get(p) ?? 0) >= MIN_SHARED) : view.rows;
  const hidden = view.rows.length - rows.length;
  const width = (view.to - view.from + 1) * PX;
  const hours: number[] = [];
  for (let h = Math.ceil(view.from / 60) * 60; h <= view.to; h += 60) hours.push(h);
  const members = (g: number, m: number) => [...model.at].filter(([, mm]) => mm.get(m) === g).map(([p]) => name(p));

  return (
    <div className="vg">
      <p className="vg-bar">
        {player ? (
          <>
            <b>{name(player)}</b>: {dur(model.minutes.get(player) ?? 0)} in Gruppen, mit {view.rows.length - 1} Spielern
            {hidden > 0 && (
              <>
                {" "}
                ·{" "}
                <button type="button" className="linkish" onClick={() => setAll(true)}>
                  {hidden} mit weniger als {MIN_SHARED} Min zeigen
                </button>
              </>
            )}
          </>
        ) : (
          <>
            {view.rows.length} Spieler in Gruppen · {data.colors.length} Gruppen
          </>
        )}
      </p>
      {!sel && (
        <div className="box vg-panel vg-panel--empty" data-tone="white">
          <p className="muted">Auf einen Balken klicken: Die Stelle wird mit einem weißen Strich markiert, hier erscheinen die Gruppe und der Link ins VOD.</p>
        </div>
      )}
      {sel && (
        <div className="box vg-panel" data-tone="white" role="status">
          <p className="vg-panel__head">
            <b>{name(sel.p)}</b> um {hm(sel.m)} Uhr
            <button type="button" className="linkish" onClick={() => setSel(null)}>
              schließen
            </button>
          </p>
          <p className="vg-panel__who">
            In der Gruppe:{" "}
            {members(sel.s[2], sel.m).map((n, i, arr) => (
              <span key={n}>
                {n}
                {i < arr.length - 1 ? ", " : ""}
              </span>
            ))}
          </p>
          {sel.s[3] ? (
            <a className="btn btn--small" data-tone="twitch" href={vodUrl(sel.s[3], sel.s[4] + (sel.m - sel.s[0]) * 60)} target="_blank" rel="noopener noreferrer">
              ▶ VOD an dieser Stelle öffnen
            </a>
          ) : (
            <p className="muted">Für diese Stelle gibt es kein VOD mehr.</p>
          )}
        </div>
      )}
      <div className="vg-scroll">
        <svg width={LEFT + width + 10} height={rows.length * ROW + 24} className="vg-svg" role="img" aria-label={`Voicechat-Gruppen am ${day}`}>
          {hours.map((h) => (
            <g key={h}>
              <line x1={LEFT + (h - view.from) * PX} x2={LEFT + (h - view.from) * PX} y1={14} y2={rows.length * ROW + 18} className="vg-hour" />
              <text x={LEFT + (h - view.from) * PX + 2} y={10} className="vg-tick">
                {hm(h)}
              </text>
            </g>
          ))}
          {rows.map((p, i) => {
            const y = 18 + i * ROW;
            return (
              <g key={p}>
                {p === player && <rect x={0} y={y - 1} width={LEFT + width + 10} height={ROW} className="vg-me" />}
                <a href={`${hrefFor}${hrefFor.includes("?") ? "&" : "?"}spieler=${encodeURIComponent(p)}`}>
                  <text x={LEFT - 6} y={y + 12} textAnchor="end" className="vg-name" data-me={p === player || undefined}>
                    <title>{p === player ? name(p) : `Nur ${name(p)} und die Mitspieler zeigen`}</title>
                    {name(p).length > 17 ? `${name(p).slice(0, 16)}…` : name(p)}
                  </text>
                </a>
                {(model.rows[p] ?? [])
                  .filter((s) => s[1] >= view.from && s[0] <= view.to)
                  .flatMap((s): [number, number, VoicePublicSeg, boolean][] => {
                    // beim Spielerfilter: Minuten ohne ihn blass (Abschnitt dafür aufteilen)
                    if (!view.me || p === player) return [[s[0], s[1], s, false]];
                    const out: [number, number, VoicePublicSeg, boolean][] = [];
                    for (let m = s[0]; m <= s[1]; m++) {
                      const apart = view.me.get(m) !== s[2];
                      const last = out.at(-1);
                      if (last && last[3] === apart) last[1] = m;
                      else out.push([m, m, s, apart]);
                    }
                    return out;
                  })
                  .map(([a, b, s, apart]) => (
                    <rect
                      key={a}
                      x={LEFT + (a - view.from) * PX}
                      y={y + 2}
                      width={(b - a + 1) * PX}
                      height={ROW - 6}
                      fill={VOICE_COLORS[(data.colors[s[2]] ?? s[2]) % VOICE_COLORS.length]}
                      opacity={apart ? 0.2 : 1}
                      className="vg-cell"
                      onClick={(e) => {
                        const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                        const m = Math.max(a, Math.min(b, view.from + Math.floor((e.clientX - box.left - LEFT) / PX)));
                        setSel({ p, m, s });
                      }}
                    >
                      <title>{`${name(p)} ${hm(a)}–${hm(b + 1)} (${dur(b - a + 1)}): ${members(s[2], a).join(", ")}${apart ? ` · ohne ${name(player!)}` : ""} · Klick für Details und VOD`}</title>
                    </rect>
                  ))}
                {sel?.p === p && sel.m >= view.from && sel.m <= view.to && (
                  <rect x={LEFT + (sel.m - view.from) * PX - 2} y={y} width={PX + 4} height={ROW - 2} className="vg-mark" pointerEvents="none" />
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <p className="muted vg-legend">
        Farbe = Gruppe: Sie bleibt gleich, solange die Gruppe ungefähr dieselbe ist (auch nach einer kurzen Pause); erst eine neue Gruppe bekommt eine neue Farbe.
        {player && <> Blass = in dieser Zeit ohne {name(player)}.</>} Klick auf einen Balken markiert die Stelle (weißer Strich) und zeigt darunter die Gruppe und den Link ins VOD; Klick auf einen Namen zeigt nur dessen Gruppen.
        Zu sehen ist nur, was ein gescannter Streamer im Bild hatte.
      </p>
    </div>
  );
}
