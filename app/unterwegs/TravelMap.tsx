import { headUrl, num } from "@/lib/ui/format";
import type { Hotspot, Place } from "@/lib/world/worldTravel";

export interface MapHead {
  id: string;
  name: string;
  uuid?: string;
  x: number;
  z: number;
  /** Hervorgehoben (gewählter Spieler) */
  me?: boolean;
  title: string;
  href: string;
}

const TILE8 = 4096;

/**
 * Übersichtskarte der Oberwelt als SVG: Landschaft (Kacheln der Stufe 8 aus /weltkarte), gemeinsame Orte als Kreise,
 * Köpfe an den Basen und – für einen gewählten Spieler – seine Lieblingsorte als Nummern.
 */
export function TravelMap({ heads, hotspots, places, tiles }: { heads: MapHead[]; hotspots: Hotspot[]; places: Place[]; /** Kacheln der Stufe 8 als „x_z“ (welt/index.json) */ tiles: string[] }) {
  const xs = [...heads.map((h) => h.x), ...hotspots.map((h) => h.x), ...places.map((p) => p.x)];
  const zs = [...heads.map((h) => h.z), ...hotspots.map((h) => h.z), ...places.map((p) => p.z)];
  if (!xs.length) return null;
  // Ausreißer (einzelne Basis weit draußen) nicht die ganze Karte verkleinern lassen: 3 %- bis 97 %-Spanne plus Rand
  const q = (l: number[], f: number) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.max(0, Math.round(f * (l.length - 1))))];
  const span = (l: number[]) => (l.length > 20 ? [q(l, 0.03), q(l, 0.97)] : [Math.min(...l), Math.max(...l)]);
  const [x0, x1] = span(xs), [z0, z1] = span(zs);
  const w0 = Math.max(x1 - x0, 400), h0 = Math.max(z1 - z0, 300);
  const pad = Math.max(w0, h0) * 0.08;
  const vx = (x0 + x1) / 2 - w0 / 2 - pad, vz = (z0 + z1) / 2 - h0 / 2 - pad, vw = w0 + 2 * pad, vh = h0 + 2 * pad;
  const unit = Math.max(vw, vh) / 60;
  const inView = (x: number, z: number) => x >= vx - unit && x <= vx + vw + unit && z >= vz - unit && z <= vz + vh + unit;
  const tileList = tiles
    .map((t) => t.split("_").map(Number))
    .filter(([tx, tz]) => tx * TILE8 < vx + vw && (tx + 1) * TILE8 > vx && tz * TILE8 < vz + vh && (tz + 1) * TILE8 > vz);
  const maxP = Math.max(1, ...hotspots.map((h) => h.players));

  return (
    <figure className="uw-map">
      <svg viewBox={`${vx} ${vz} ${vw} ${vh}`} role="img" aria-label="Karte der Oberwelt mit Basen und gemeinsamen Orten">
        <rect x={vx} y={vz} width={vw} height={vh} className="uw-map__bg" />
        {tileList.map(([tx, tz]) => (
          <image key={`${tx}_${tz}`} href={`/weltkarte/kachel/8_${tx}_${tz}`} x={tx * TILE8} y={tz * TILE8} width={TILE8} height={TILE8} preserveAspectRatio="none" className="uw-map__tile" />
        ))}
        {hotspots.filter((h) => inView(h.x, h.z)).map((h, i) => (
          <circle key={i} cx={h.x} cy={h.z} r={unit * (0.6 + (1.4 * h.players) / maxP)} className="uw-map__hot">
            <title>{`Gemeinsamer Ort bei ${h.x} / ${h.z}: ${num(h.players)} Spieler`}</title>
          </circle>
        ))}
        {places.map((p, i) => (
          <g key={i} className="uw-map__place">
            <circle cx={p.x} cy={p.z} r={unit * 0.9} />
            <text x={p.x} y={p.z} fontSize={unit * 1.1} dy="0.35em" textAnchor="middle">
              {i + 1}
            </text>
            <title>{`${i === 0 && !p.hot ? "Basis" : `Ort ${i + 1}`}: ${p.x} / ${p.z}`}</title>
          </g>
        ))}
        {heads
          .filter((h) => inView(h.x, h.z))
          .sort((a, b) => Number(a.me) - Number(b.me))
          .map((h) => {
            const s = unit * (h.me ? 2.6 : 1.6);
            return (
              <a key={h.id} href={h.href} className={h.me ? "uw-map__head is-me" : "uw-map__head"}>
                <rect x={h.x - s / 2 - unit * 0.15} y={h.z - s / 2 - unit * 0.15} width={s + unit * 0.3} height={s + unit * 0.3} />
                <image href={headUrl(h.uuid, 32, h.id)} x={h.x - s / 2} y={h.z - s / 2} width={s} height={s} style={{ imageRendering: "pixelated" }} />
                <title>{h.title}</title>
              </a>
            );
          })}
      </svg>
      <figcaption>
        <span title="Norden oben">N ↑</span> · <span title="Orte, an denen viele Spieler waren (Spawn u. Ä.)">Kreise: Treffpunkte</span> ·{" "}
        <span title="Der Ort an den meisten Tagen">Köpfe: Basis</span>
        {places.length ? <> · <span title="Die meistbesuchten Orte">Zahlen: Rang</span></> : null}
      </figcaption>
    </figure>
  );
}
