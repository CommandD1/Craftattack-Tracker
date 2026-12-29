import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Explain } from "@/components/Explain";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { scopeOf } from "@/lib/players/craftScope";
import { ScopeToggle } from "@/app/spieler/[id]/ScopeToggle";
import { getLayers, LAYERS, LAYER_INFO, type LayerPair } from "@/lib/preview/layers";
import { playerHref } from "@/lib/ui/playerHref";
import "./schichten.css";

export const metadata: Metadata = { title: "Schichten" };

/** Ohne so viele Stunden mit Koordinaten beider Spieler sagt „nie getroffen“ nichts */
const SEEN_MIN = 15;
/** Partner in der Spieler-Ansicht */
const ROWS = 24;

const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: v < 10 ? 1 : 0 });
const L = (k: (typeof LAYERS)[number]) => LAYERS.indexOf(k);

/** Lücken: stark in einer Art, nichts in einer anderen */
const GAPS: { title: string; strong: (typeof LAYERS)[number]; none: (typeof LAYERS)[number][]; min: (p: LayerPair) => boolean; world?: boolean }[] = [
  { title: "Reden viel, treffen sich nie", strong: "voice", none: ["welt"], min: (p) => p.r[L("voice")] >= 0.7, world: true },
  { title: "Oft beieinander, nie im Voicechat", strong: "welt", none: ["voice"], min: (p) => p.r[L("welt")] >= 0.7 },
  { title: "Streamen gemeinsam, treffen sich nie", strong: "costream", none: ["welt"], min: (p) => p.r[L("costream")] >= 0.5, world: true },
  { title: "Raiden sich, spielen nie zusammen", strong: "raid", none: ["welt", "voice"], min: (p) => p.v[L("raid")] >= 3, world: true },
  { title: "Schreiben sich, spielen nie zusammen", strong: "msgs", none: ["welt", "voice"], min: (p) => p.r[L("msgs")] >= 0.8, world: true },
  { title: "Gleicher Clan, nie beieinander", strong: "clan", none: ["welt"], min: (p) => p.r[L("clan")] >= 0.6, world: true },
];

function CorrMatrix({ corr }: { corr: number[] }) {
  const n = LAYERS.length, C = 34, LAB = 160;
  return (
    <svg className="sc-corr" viewBox={`0 0 ${LAB + n * C + 60} ${LAB + n * C}`} role="img" aria-label="Wie stark die Verbindungsarten zusammenhängen">
      {LAYERS.map((k, i) => (
        <g key={k}>
          <text x={LAB - 6} y={LAB + i * C + C * 0.62} textAnchor="end" className="sc-lab">
            {LAYER_INFO[k].label}
          </text>
          <text transform={`translate(${LAB + i * C + C * 0.62},${LAB - 6}) rotate(-50)`} className="sc-lab">
            {LAYER_INFO[k].label}
          </text>
        </g>
      ))}
      {corr.map((c, k) => {
        const i = Math.floor(k / n), j = k % n;
        if (i === j) return null;
        const pole = c >= 0 ? "var(--sc-pos)" : "var(--sc-neg)";
        return (
          <g key={k}>
            <rect x={LAB + j * C + 1} y={LAB + i * C + 1} width={C - 2} height={C - 2} rx={3} style={{ fill: `color-mix(in oklab, ${pole} ${Math.round(Math.min(1, Math.abs(c) / 0.6) * 100)}%, var(--sc-mid))` }}>
              <title>{`${LAYER_INFO[LAYERS[i]].label} ↔ ${LAYER_INFO[LAYERS[j]].label}: ${c.toLocaleString("de-DE")}`}</title>
            </rect>
            <text x={LAB + j * C + C / 2} y={LAB + i * C + C * 0.62} textAnchor="middle" className={`sc-val${Math.abs(c) > 0.4 ? " is-dark" : ""}`}>
              {c.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

async function Inner(props: PageProps<"/vorschau/[key]/schichten">) {
  const root = await previewGate(props.params);
  const sp = await props.searchParams;
  const scope = scopeOf(sp.wo);
  const [{ state }, data] = await Promise.all([loadTracker(), getLayers(scope)]);
  const path = `${root}/schichten`;
  const base = scope === "alles" ? `${path}?wo=alles` : path;
  const name = (p: string) => state.players[p]?.name ?? p;
  const known = data.pairs.filter((p) => state.players[p.a] && state.players[p.b]);
  const seen = (p: LayerPair) => (data.seen[p.a] ?? 0) >= SEEN_MIN && (data.seen[p.b] ?? 0) >= SEEN_MIN;

  // Spieler-Ansicht
  const strength = new Map<string, number>();
  for (const p of known) for (const id of [p.a, p.b]) strength.set(id, (strength.get(id) ?? 0) + p.r.reduce((s, x) => s + x, 0));
  const pick = [...strength.keys()].map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid ?? undefined, alias: state.players[id]?.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const me = typeof sp.spieler === "string" && strength.has(sp.spieler) ? sp.spieler : [...strength].sort((a, b) => b[1] - a[1])[0]?.[0];
  const mine = known
    .filter((p) => p.a === me || p.b === me)
    .sort((x, y) => y.r.reduce((s, v) => s + v, 0) - x.r.reduce((s, v) => s + v, 0))
    .slice(0, ROWS);

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Schichten" tone="amethyst">
        <p className="lead">Jede Art von Verbindung einzeln – und wo sie nicht zusammenpassen.</p>
      </PageHead>
      <Section tone="paper" title="Ein Spieler" anchor="ein-spieler">
        <div className="sc-bar">
          <PlayerPickNav players={pick} value={me ?? null} base={base} />
          <ScopeToggle path={path} scope={scope} keep={{ spieler: typeof sp.spieler === "string" ? sp.spieler : undefined }} />
        </div>
        {me && (
          <div className="sc-wrap">
            <table className="sc-grid">
              <thead>
                <tr>
                  <th />
                  {LAYERS.map((k) => (
                    <th key={k} scope="col" title={LAYER_INFO[k].unit}>
                      <span>{LAYER_INFO[k].label}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {mine.map((p) => {
                  const other = p.a === me ? p.b : p.a;
                  return (
                    <tr key={other}>
                      <th scope="row">
                        <Link href={`${base}${base.includes("?") ? "&" : "?"}spieler=${encodeURIComponent(other)}`} scroll={false}>{name(other)}</Link>
                      </th>
                      {LAYERS.map((k, i) => {
                        const gap = p.v[i] === 0 && (k !== "welt" || seen(p)) && p.r.some((r) => r >= 0.8);
                        return (
                          <td key={k} title={p.v[i] ? `${fmt(p.v[i])} ${LAYER_INFO[k].unit}` : k === "welt" && !seen(p) ? "zu wenig Koordinaten" : "nichts"} className={gap ? "is-gap" : undefined}>
                            {p.v[i] > 0 && <i style={{ background: LAYER_INFO[k].color, width: `${6 + p.r[i] * 18}px`, height: `${6 + p.r[i] * 18}px` }} />}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="sc-note">
              Größe = Rang unter allen Paaren dieser Art. <span className="sc-gapkey" /> = nichts, obwohl eine andere Art stark ist.
            </p>
          </div>
        )}
      </Section>
      <Section tone="paper" title="Lücken">
        <Explain>
          „Nie getroffen“ zählt nur, wenn von beiden mindestens {SEEN_MIN} Stunden Koordinaten gelesen wurden. Treffen = höchstens
          48 Blöcke auseinander in derselben Dimension.
        </Explain>
        <div className="sc-gaps">
          {GAPS.map((g) => {
            const i = L(g.strong);
            const rows = known
              .filter((p) => g.min(p) && g.none.every((k) => p.v[L(k)] === 0) && (!g.world || seen(p)))
              .sort((x, y) => y.v[i] - x.v[i])
              .slice(0, 6);
            return (
              <div key={g.title} className="box sc-gap">
                <h3 className="t-3">{g.title}</h3>
                {rows.length ? (
                  <ol>
                    {rows.map((p) => (
                      <li key={`${p.a}|${p.b}`}>
                        <Link href={`${base}${base.includes("?") ? "&" : "?"}spieler=${encodeURIComponent(p.a)}#ein-spieler`} scroll={false}>{name(p.a)}</Link> & <Link href={playerHref(p.b)}>{name(p.b)}</Link>
                        <span>
                          {fmt(p.v[i])} {LAYER_INFO[g.strong].unit}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="sc-none">–</p>
                )}
              </div>
            );
          })}
        </div>
      </Section>
      <Section tone="paper" title="Wie die Arten zusammenhängen">
        <Explain>Rangkorrelation über alle {known.length.toLocaleString("de-DE")} Paare mit irgendeiner Verbindung: 1 = wer in der einen Art eng ist, ist es auch in der anderen; 0 = kein Zusammenhang.</Explain>
        <div className="sc-corr-wrap">
          <CorrMatrix corr={data.corr} />
        </div>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/schichten">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
