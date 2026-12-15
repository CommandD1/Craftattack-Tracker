import Link from "next/link";
import { Fold } from "@/components/Fold";
import { Section } from "@/components/Section";
import { FigValue } from "@/components/FigValue";
import { loadChatIndex } from "@/lib/chat/ingameChat";
import { utcDayLongFmt, dmFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { publicWorld } from "@/lib/world/worldMap";
import { type Params, ctxFor } from "./context";
import { Explain } from "@/components/Explain";

/** Weltkarte (Server) und Ingame-Chat (Community) eines Spielers, beide aus dem VOD-Scan */

function Tile({ label, sub, value, tone = "white" }: { label: string; sub?: string; value: string; tone?: string }) {
  return (
    <div className="box st-fig" data-tone={tone}>
      <dt>
        {label}
        {sub && <span className="st-fig__sub muted">{sub}</span>}
      </dt>
      <FigValue>{value}</FigValue>
    </div>
  );
}

export async function WorldSection({ params }: { params: Params }) {
  const { id, p } = await ctxFor(params);
  if (!p) return null;
  const w = await publicWorld();
  const me = w?.index.players.find((x) => x.id === id);
  if (!me?.n) return null;
  return (
    <Section labelledBy="world-h" tone="paper" tight>
      <Fold
        id="profil.weltkarte"
        titleId="world-h"
        title="Weltkarte"
        aside={
          <Link className="btn btn--small" data-tone="white" href={`/weltkarte?spieler=${encodeURIComponent(id)}`} prefetch={false}>
            Wege auf der Karte
          </Link>
        }
      >
        <p className="muted">
          {num(me.n)} Positionen bis {dmFmt.format(w!.index.until * 1000)}{" "}
          <Explain>{p.name} blendet im Stream die Koordinaten ein; gelesen alle zehn Sekunden, solange {p.name} live war.</Explain>
        </p>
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
          <Tile label="Nachrichten" sub={`an ${num(c.days)} Tagen`} value={num(c.n)} tone="amethyst" />
          <Tile label="„liege wie“" sub={c.n ? `${Math.round((100 * c.liege) / c.n)} % der Nachrichten` : undefined} value={num(c.liege)} />
          <Tile label="Meiste an einem Tag" sub={utcDayLongFmt.format(new Date(`${bestDay}T12:00:00Z`))} value={num(bestN)} />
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
