import Link from "next/link";
import { Fold } from "@/components/Fold";
import { Section } from "@/components/Section";
import { FigValue } from "@/components/FigValue";
import { loadChatIndex } from "@/lib/chat/ingameChat";
import { utcDayLongFmt, dmFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { publicWorld } from "@/lib/world/worldMap";
import { getWorldMarks, type BaseMark } from "@/lib/world/worldMarks";
import { BUILDINGS } from "@/lib/world/buildings";
import { loadWorldTiles } from "@/lib/world/worldTiles";
import { Head } from "@/components/Head";
import { House, Landmark, Skull } from "lucide-react";
import { type Params, ctxFor } from "./context";
import { Explain } from "@/components/Explain";

/** Weltkarte (Server) und Ingame-Chat (Community) eines Spielers, beide aus dem VOD-Scan */

function Tile({ label, sub, value, tone = "white", href }: { label: string; sub?: string; value: string; tone?: string; href: string }) {
  return (
    <Link href={href} prefetch={false} className="box st-fig" data-tone={tone}>
      <dt>
        {label}
        {sub && <span className="st-fig__sub muted">{sub}</span>}
      </dt>
      <FigValue>{value}</FigValue>
    </Link>
  );
}

/** Kartenausschnitt (Blöcke) um die Basis, 1 Block = 1 Bildpunkt der Kacheln */
const BW = 220, BH = 140, TILE = 512;

/** Bild der Basis aus den Kartenkacheln (bis zu vier, ohne Bildbearbeitung); Klick → Weltkarte an der Basis */
async function BaseThumb({ id, name, uuid, base }: { id: string; name: string; uuid: string | null; base: BaseMark }) {
  const tiles = await loadWorldTiles();
  if (!tiles) return null;
  const have = new Set(tiles.one);
  const x0 = base.x - BW / 2, z0 = base.z - BH / 2;
  const imgs: { tx: number; tz: number }[] = [];
  for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + BW - 1) / TILE); tx++)
    for (let tz = Math.floor(z0 / TILE); tz <= Math.floor((z0 + BH - 1) / TILE); tz++) if (have.has(`${tx}_${tz}`)) imgs.push({ tx, tz });
  if (!imgs.length) return null;
  return (
    <Link className="pf-base" href={`/weltkarte?basis=${encodeURIComponent(id)}`} prefetch={false} title={`Basis von ${name} auf der Weltkarte`} style={{ aspectRatio: `${BW} / ${BH}` }}>
      {imgs.map(({ tx, tz }) => (
        <img
          key={`${tx}_${tz}`}
          src={`/weltkarte/kachel/1_${tx}_${tz}?v=${tiles.v}`}
          alt=""
          loading="lazy"
          style={{ left: `${((tx * TILE - x0) / BW) * 100}%`, top: `${((tz * TILE - z0) / BH) * 100}%`, width: `${(TILE / BW) * 100}%` }}
        />
      ))}
      <span className="pf-base__pin">
        <House size={14} aria-hidden />
        <Head id={id} uuid={uuid} name={name} size={20} src={32} decorative />
      </span>
      <span className="pf-base__xz num">
        {base.x}, {base.z}
      </span>
    </Link>
  );
}

export async function WorldSection({ params }: { params: Params }) {
  const { id, p } = await ctxFor(params);
  if (!p) return null;
  const w = await publicWorld();
  const me = w?.index.players.find((x) => x.id === id);
  const marks = await getWorldMarks();
  const base = marks?.bases.find((b) => b.p === id);
  const built = BUILDINGS.filter((b) => b.by.some(([who]) => who === id));
  if (!me?.n && !base && !built.length) return null;
  const deaths = marks?.deaths.filter((d) => d.p === id).length ?? 0;
  const q = encodeURIComponent(id);
  const baseHint = base?.src === "tour" ? `Marker auf Gustafs Karte (Servertour)${base.note ? `: ${base.note}` : ""}` : base ? `Ort an den meisten Tagen (${num(base.days ?? 0)} Tage)` : "";
  return (
    <Section labelledBy="world-h" tone="paper" tight>
      <Fold
        id="profil.weltkarte"
        titleId="world-h"
        title="Weltkarte"
        aside={
          me?.n ? (
            <Link className="btn btn--small" data-tone="white" href={`/weltkarte?spieler=${encodeURIComponent(id)}`} prefetch={false}>
              Wege auf der Karte
            </Link>
          ) : undefined
        }
      >
        <div className="pf-world">
          <div>
            {me?.n ? (
              <p className="muted">
                {num(me.n)} Positionen bis {dmFmt.format(w!.index.until * 1000)}{" "}
                <Explain>{p.name} blendet im Stream die Koordinaten ein; gelesen etwa einmal pro Minute, solange {p.name} live war.</Explain>
              </p>
            ) : null}
            {(base || deaths > 0) && (
              <p className="world-links">
                {base && (
                  <Link href={`/weltkarte?basis=${q}`} prefetch={false} title={baseHint}>
                    <House size={16} aria-hidden /> Basis bei x {base.x}, z {base.z}
                  </Link>
                )}
                {deaths > 0 && (
                  <Link href={`/weltkarte?spieler=${q}&tode=1`} prefetch={false} title="Tode, kurz vor denen die Position im Stream zu sehen war">
                    <Skull size={16} aria-hidden /> {num(deaths)} {deaths === 1 ? "Tod" : "Tode"} auf der Karte
                  </Link>
                )}
                {me?.n ? (
                  <Link href={`/unterwegs?spieler=${q}`} prefetch={false}>
                    Orte und Treffen
                  </Link>
                ) : null}
              </p>
            )}
            {built.length > 0 && (
              <p className="world-links" role="group" aria-label="Bauwerke">
                {built.map((b) => (
                  <Link key={b.id} href={`/weltkarte?bauwerk=${b.id}`} prefetch={false} title={b.note ? `Bauwerk: ${b.note}` : "Bauwerk auf der Karte zeigen"}>
                    <Landmark size={16} aria-hidden /> {b.name}
                  </Link>
                ))}
              </p>
            )}
          </div>
          {base && <BaseThumb id={id} name={p.name} uuid={p.uuid ?? null} base={base} />}
        </div>
      </Fold>
    </Section>
  );
}

export async function IngameChatSection({ params }: { params: Params }) {
  const { id, p } = await ctxFor(params);
  if (!p) return null;
  const c = (await loadChatIndex())?.players[id];
  if (!c) return null;
  const [bestDay, bestN] = c.best;
  const href = `/ingame-chat?tag=${bestDay}&spieler=${encodeURIComponent(id)}#chat`;
  return (
    <Section labelledBy="ingame-h" tone="paper" tight>
      <Fold
        id="profil.ingamechat"
        titleId="ingame-h"
        title="Ingame-Chat"
        aside={
          <Link className="btn btn--small" data-tone="white" href={href} prefetch={false}>
            Im Chat ansehen
          </Link>
        }
      >
        <p className="muted" style={{ marginBottom: 16 }}>
          Aus Streams gelesen <Explain>Nachrichten von {p.name} im Minecraft-Chat, aus Stream-Aufnahmen gelesen. Nur, was sauber lesbar war – die echte Zahl ist höher.</Explain>
        </p>
        <dl className="grid st-figs st-figs--auto">
          <Tile label="Nachrichten" sub={`an ${num(c.days)} Tagen`} value={num(c.n)} tone="amethyst" href={`/ingame-chat?spieler=${encodeURIComponent(id)}`} />
          <Tile label="„liege wie“" sub={c.n ? `${Math.round((100 * c.liege) / c.n)} % der Nachrichten` : undefined} value={num(c.liege)} href={`/ingame-chat?spieler=${encodeURIComponent(id)}#liege`} />
          <Tile label="Meiste an einem Tag" sub={utcDayLongFmt.format(new Date(`${bestDay}T12:00:00Z`))} value={num(bestN)} href={href} />
        </dl>
        {c.some.length > 0 && (
          <div className="ic-mc ic-mc--profile" aria-label={`Nachrichten von ${p.name}`}>
            <ol>
              {c.some.map((m) => (
                <li key={m.t}>
                  <time dateTime={new Date(m.t).toISOString()}>{dmFmt.format(m.t)}</time>
                  <span className="ic-msg">
                    &lt;{p.name}&gt; {m.x}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </Fold>
    </Section>
  );
}
