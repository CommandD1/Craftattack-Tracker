import { AdvancementBoard } from "@/components/AdvancementBoard";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { ADVANCEMENTS, ADV_BY_ID } from "@/lib/advancements";
import type { AdvPlayerEvent, ChatAdvancements } from "@/lib/chatAdvancements";
import { EVENT_DETAIL_BASE } from "@/lib/events";
import { num } from "@/lib/format";
import { getAdvancementBoard, type AdvStatus } from "@/lib/playerAdvancements";
import type { PlayerState } from "@/lib/types";

const when = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const advTitle = new Map(ADVANCEMENTS.map((a) => [a.id, a.title]));
const title = (id: string) => advTitle.get(id) ?? id.replace(/^minecraft:/, "");
const mins = (s: number | null) => (s == null ? "" : ` (${s < 0 ? "−" : "+"}${Math.round(Math.abs(s) / 6) / 10} min)`);
/** Feed-Abgleich, kurz und als Hinweis im Tooltip */
const FEED: Record<string, string> = {
  ja: "auch im Feed",
  "andere Zeit": "im Feed, aber zu anderer Zeit",
  "anderer Spieler": "Feed meldet ihn zur selben Zeit für jemand anderen",
  "nicht im Feed": "fehlt im Feed",
  "vor dem Feed": "vor Beginn des Feeds",
};

type Status = AdvStatus & { chat?: number; chatNote?: string; href?: string };

/**
 * Fortschritte eines Spielers wie auf der Spielerseite (Baum je Kategorie), ergänzt um die Lesungen aus dem Ingame-Chat:
 * gemeldet (Feed) bleibt gold, nur im Chat gelesen ist gold mit „C“ (Klick öffnet die VOD-Stelle), Vorgänger davon
 * gelten als vermutet. Darunter die Chat-Lesungen als Liste und Zeilen mit diesem Spieler, deren Titel unsicher ist.
 */
export async function PlayerAdvancements({
  data,
  players,
  player,
  base,
  name,
}: {
  data: ChatAdvancements;
  players: Record<string, PlayerState>;
  player: string | null;
  base: string;
  name: (id: string | null | undefined) => string;
}) {
  const per = data.players ?? {};
  const counts = Object.entries(per)
    .filter(([id]) => players[id])
    .map(([id, p]) => ({ id, n: p.events.length, missing: p.events.filter((e) => e.feed === "nicht im Feed" || e.feed === "vor dem Feed").length }))
    .sort((a, b) => b.n - a.n);
  const pick = Object.values(players)
    .map((p) => ({ id: p.id, name: p.name, uuid: p.uuid, alias: p.twitchLogin ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  let body: React.ReactNode = null;
  if (player && players[player]) {
    const board = await getAdvancementBoard(player, players);
    const mine: Record<string, Status> = { ...board.mine };
    const events = [...(per[player]?.events ?? [])].sort((a, b) => a.at - b.at);
    // früheste Lesung je Fortschritt zählt
    const first = new Map<string, AdvPlayerEvent>();
    for (const e of events) if (!first.has(e.adv)) first.set(e.adv, e);
    for (const [id, e] of first) {
      if (!ADV_BY_ID.has(id)) continue;
      const note = `Chat: ${FEED[e.feed] ?? e.feed}${e.feed === "anderer Spieler" && e.feedPlayer ? ` (${name(e.feedPlayer)})` : ""}${e.feed === "ja" || e.feed === "andere Zeit" ? mins(e.off) : ""} · ${e.n}× gelesen bei ${e.sources.map((s) => name(s)).join(", ")}`;
      const cur = mine[id];
      if (cur?.at) mine[id] = { ...cur, chat: e.at, chatNote: note };
      else mine[id] = { chat: e.at, chatNote: note, href: e.url };
    }
    // Vorgänger von allem, was nur im Chat steht, sind vermutlich auch erreicht (wie auf der Spielerseite)
    for (const id of first.keys()) {
      const child = ADV_BY_ID.get(id);
      let parent = child?.parent ?? null;
      while (child && parent) {
        if (!mine[parent]) mine[parent] = { guess: `kommt vor „${child.title}“` };
        parent = ADV_BY_ID.get(parent)?.parent ?? null;
      }
    }
    const fed = ADVANCEMENTS.filter((a) => mine[a.id]?.at).length;
    const chatOnly = ADVANCEMENTS.filter((a) => !mine[a.id]?.at && mine[a.id]?.chat).length;
    const unclear = per[player]?.unclear ?? [];
    body = (
      <>
        <p className="muted">
          {name(player)}: {num(fed)} Fortschritte im Feed, {num(chatOnly)} zusätzlich nur im Chat gelesen ({num(first.size)} verschiedene im Chat, {num(events.length)}{" "}
          Lesungs-Gruppen). Lila „C“ = im Chat gelesen; Klick auf einen nur im Chat gelesenen Fortschritt öffnet die VOD-Stelle, auf einen gemeldeten das Ereignis.
        </p>
        <AdvancementBoard mine={mine} others={board.others} players={board.players} eventBase={EVENT_DETAIL_BASE ?? undefined} />
        {events.length > 0 && (
          <details className="adv-ex" open={events.length <= 30}>
            <summary>
              Chat-Lesungen von {name(player)} ({num(events.length)})
            </summary>
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>Fortschritt</th>
                    <th>Gelesen</th>
                    <th>Feed</th>
                    <th className="num">Lesungen</th>
                    <th>VOD von</th>
                    <th>Zeit</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e, i) => (
                    <tr key={i}>
                      <td>{title(e.adv)}</td>
                      <td>
                        <code>{e.text}</code>
                      </td>
                      <td className={e.feed === "anderer Spieler" ? "adv-warn" : e.feed === "ja" ? "muted" : undefined}>
                        {FEED[e.feed] ?? e.feed}
                        {e.feed === "anderer Spieler" && e.feedPlayer ? `: ${name(e.feedPlayer)}` : ""}
                        {e.feed === "ja" || e.feed === "andere Zeit" ? mins(e.off) : ""}
                      </td>
                      <td className="num">{e.n}</td>
                      <td>{e.sources.map((s) => name(s)).join(", ")}</td>
                      <td>
                        <a href={e.url} target="_blank" rel="noopener noreferrer">
                          {when.format(new Date(e.at))}
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
        {unclear.length > 0 && (
          <details className="adv-ex">
            <summary>
              Zeilen mit {name(player)}, Titel unsicher ({num(unclear.length)}
              {unclear.length >= 40 ? "+" : ""})
            </summary>
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>Gelesen</th>
                    <th>Grund</th>
                    <th>Vermutung</th>
                    <th>VOD von</th>
                    <th>Zeit</th>
                  </tr>
                </thead>
                <tbody>
                  {unclear.map((e, i) => (
                    <tr key={i}>
                      <td>
                        <code>{e.text}</code>
                      </td>
                      <td>{e.why ?? "–"}</td>
                      <td>{e.guess ? title(e.guess) : "–"}</td>
                      <td>{name(e.source)}</td>
                      <td>
                        <a href={e.url} target="_blank" rel="noopener noreferrer">
                          {when.format(new Date(e.at))}
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </>
    );
  }

  return (
    <section className="block" id="spieler">
      <div className="wrap">
        <h2 className="t-2">Je Spieler</h2>
        <p className="muted">
          Fortschritte aus dem Chat direkt dem Spieler zugeordnet und mit dem Feed zusammengeführt, dargestellt wie auf der Spielerseite. Spieler wählen oder unten
          anklicken.
        </p>
        <div className="yt-pick">
          <PlayerPickNav players={pick} value={player} base={base} label="Spieler" />
        </div>
        {body}
        <ul className="adv-chips">
          {counts.map((c) => (
            <li key={c.id}>
              <a
                href={`${base}?spieler=${encodeURIComponent(c.id)}#spieler`}
                aria-current={c.id === player ? "true" : undefined}
                title={`${c.n} Fortschritte im Chat, ${c.missing} davon fehlen im Feed`}
              >
                {name(c.id)} <b>{c.n}</b>
                {c.missing > 0 && <small> +{c.missing}</small>}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
