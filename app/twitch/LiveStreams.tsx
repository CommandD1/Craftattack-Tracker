import { Coins, Eye, Star, Tv, UserPlus } from "lucide-react";
import { getActiveSharedChatSessions } from "@/lib/twitch/chatStore";
import { getStreamTotals } from "@/lib/twitch/earnings";
import { getStreamFollowerGains } from "@/lib/twitch/streamFollowers";
import { ago, eur, num } from "@/lib/ui/format";
import { METRIC_TONE } from "@/lib/ui/statTone";
import { Head } from "@/components/Head";
import type { PlayerState } from "@/lib/core/types";
import { ShowMore } from "@/components/ShowMore";

/**
 * Karten der gerade laufenden Streams, erst die auf dem Server, die übrigen eingeklappt (früher Seite /live, jetzt auf /twitch): Titel, Laufzeit, Zuschauer, Follower,
 * Subs und geschätzte Einnahmen im Stream, geteilter Chat. `live` = die anzuzeigenden Spieler, nach Zuschauern sortiert.
 */
export async function LiveStreams({ live, names }: { live: PlayerState[]; names: Record<string, string> }) {
  const [streamTotals, followerGains, shared] = await Promise.all([
    getStreamTotals(live.map((p) => ({ player: p.id, startedAt: p.live?.startedAt ?? p.liveSince ?? null }))),
    getStreamFollowerGains(live),
    getActiveSharedChatSessions(),
  ]);
  // Geteilter Chat (Stream Together): Partner je live streamendem Spieler
  const sharedOf = new Map<string, { partners: string[]; others: number }>();
  for (const s of shared) {
    for (const id of s.participants) sharedOf.set(id, { partners: s.participants.filter((x) => x !== id), others: s.otherCount });
  }
  const on = live.filter((p) => p.online);
  const off = live.filter((p) => !p.online);
  const cards = (list: PlayerState[]) => (
            <ul className="grid" style={{ "--min": "340px", "--gap": "16px", listStyle: "none", margin: 0, padding: 0 } as React.CSSProperties}>
              {list.map((p) => (
                <li key={p.id}>
                  <a
                    className="box stream"
                    data-tone="white"
                    href={`https://www.twitch.tv/${encodeURIComponent(p.live!.login)}`}
                    target="_blank"
                    rel="noopener"
                  >
                    <Head id={p.id} uuid={p.uuid} name={p.name} size={56} decorative />
                    <div style={{ minWidth: 0 }}>
                      <p className="stream__name">
                        {p.name}{" "}
                        {p.online ? (
                          <span className="tag" data-tone="grass" style={{ fontSize: ".75rem", padding: "1px 6px", verticalAlign: "middle" }}>
                            auf dem Server
                          </span>
                        ) : (
                          <span className="tag" data-tone="paper" style={{ fontSize: ".75rem", padding: "1px 6px", verticalAlign: "middle" }}>
                            nicht auf dem Server
                          </span>
                        )}
                      </p>
                      <p className="stream__title" title={p.live!.title}>
                        {p.live!.title}
                      </p>
                      <p className="muted" style={{ fontSize: ".8125rem", marginTop: 4 }}>
                        Live seit {p.liveSince ? ago(p.liveSince).replace("vor ", "") : "–"}
                      </p>
                      {sharedOf.has(p.id) && (
                        <p className="stream__shared">
                          <span className="tag" data-tone="twitch">
                            Geteilter Chat
                          </span>{" "}
                          mit{" "}
                          {[
                            ...sharedOf.get(p.id)!.partners.map((id) => names[id] ?? id),
                            ...(sharedOf.get(p.id)!.others > 0 ? [`${sharedOf.get(p.id)!.others} weiteren Kanälen`] : []),
                          ].join(", ") || "anderen Kanälen"}
                        </p>
                      )}
                      <div className="stream__stats">
                        <span className="stream__stat" data-tone={METRIC_TONE.followers}>
                          <strong className="num">{followerGains.has(p.id) ? num(followerGains.get(p.id)!) : "–"}</strong>
                          <small>Follower in diesem Stream</small>
                        </span>
                        <span
                          className="stream__stat"
                          data-tone={METRIC_TONE.twitchSubs}
                          title={
                            streamTotals.get(p.id)?.precise
                              ? `davon auf dem Server: ${num(streamTotals.get(p.id)!.subsOnServer)}`
                              : "Stream begann vor der genauen Erfassung: nur Abos auf dem Server"
                          }
                        >
                          <strong className="num">{num(streamTotals.get(p.id)?.subs ?? 0)}</strong>
                          <small>Subs in diesem Stream</small>
                        </span>
                        <span className="stream__stat" data-tone={METRIC_TONE.twitchEarnings} title="Geschätzt aus Abos und Bits, ohne Werbung">
                          <strong className="num">{eur(streamTotals.get(p.id)?.eur ?? 0)}</strong>
                          <small>Einnahmen (geschätzt)</small>
                        </span>
                      </div>
                    </div>
                    <p className="stream__viewers num">
                      <span className="dot dot--live" style={{ display: "inline-block", marginRight: 6 }} />
                      {num(p.live!.viewers)}
                      <small>Zuschauer</small>
                      <small className="stream__peak">Peak {num(p.livePeakViewers ?? p.live!.viewers)}</small>
                    </p>
                  </a>
                </li>
              ))}
            </ul>
  );
  const sum = (f: (p: PlayerState) => number) => live.reduce((t, p) => t + f(p), 0);
  const viewersAll = sum((p) => p.live?.viewers ?? 0);
  const viewersOn = sum((p) => (p.online ? (p.live?.viewers ?? 0) : 0));
  return (
    <>
      {live.length > 1 && (
        <ul className="tw-live-sum" aria-label="Alle laufenden Streams zusammen">
          <li title={`${num(live.length)} Streams, davon ${num(live.filter((p) => p.online).length)} auf dem Server`}>
            <Tv size={16} aria-hidden /> <strong className="num">{num(live.length)}</strong> <small>({num(live.filter((p) => p.online).length)} Server)</small>
          </li>
          <li title={`${num(viewersAll)} Zuschauer, davon ${num(viewersOn)} bei Streamern auf dem Server`}>
            <Eye size={16} aria-hidden /> <strong className="num">{num(viewersAll)}</strong> <small>({num(viewersOn)} Server)</small>
          </li>
          <li title="Subs seit Beginn der laufenden Streams">
            <Star size={16} aria-hidden /> <strong className="num">{num(sum((p) => streamTotals.get(p.id)?.subs ?? 0))}</strong>
          </li>
          <li title="Neue Follower seit Beginn der laufenden Streams">
            <UserPlus size={16} aria-hidden /> <strong className="num">{num(sum((p) => followerGains.get(p.id) ?? 0))}</strong>
          </li>
          <li title="Geschätzte Einnahmen seit Beginn der laufenden Streams">
            <Coins size={16} aria-hidden /> <strong className="num">{eur(sum((p) => streamTotals.get(p.id)?.eur ?? 0))}</strong>
          </li>
        </ul>
      )}
      {on.length > 0 ? cards(on) : <p className="st-online__empty">Gerade streamt niemand auf dem Server.</p>}
      {off.length > 0 && (
        <>
          <h3 className="t-3 tw-live-off">Live, aber nicht auf dem Server ({num(off.length)})</h3>
          <ShowMore height={420} label="Streams">
            {cards(off)}
          </ShowMore>
        </>
      )}
    </>
  );
}
