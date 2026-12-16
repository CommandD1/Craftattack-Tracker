import { Section } from "@/components/Section";
import { adRange, viewerHoursByPlayer } from "@/lib/twitch/adEstimate";
import Link from "next/link";
import { BOARD_TONE } from "@/lib/ui/statTone";
import { thinHistory } from "@/lib/players/thinHistory";
import { BOARD_KEYS, type BoardKey } from "@/lib/core/types";
import { boardParts, eur, eurRange, num } from "@/lib/ui/format";
import { getPlayerEarnings, getStreamTotals } from "@/lib/twitch/earnings";
import { getStreamFollowerGains } from "@/lib/twitch/streamFollowers";
import { BOARD_ICON, Icon } from "@/components/Icons";
import { FigValue } from "@/components/FigValue";
import { StatSpark } from "@/app/spieler/[id]/StatSpark";
import { sparkRows, sparkSeries } from "@/lib/players/sparkSeries";
import { EstimatePlayer, PlayerEstimateSummary } from "@/components/Estimates";
import { getFullBoard } from "@/lib/stats/fullBoard";
import { getPlayerHistory } from "@/lib/players/playerHistory";
import { getTwitchCheerBoard, getTwitchCheerProfile, getTwitchSubscriptionBoard, getTwitchSubscriptionProfile } from "@/lib/twitch/supportStore";
import { playtimeOf } from "@/lib/players/playtime";
import { METRIC_TONE } from "@/lib/ui/statTone";
import { boardHref } from "@/lib/stats/leaderboards";
import { HowLink } from "@/components/HowLink";
import { BandNote, type Params, ctxFor, graphHrefFor } from "./context";

const LABEL: Record<BoardKey, string> = {
  playtimeSeconds: "Spielzeit",
  diamonds: "Diabank",
  deaths: "Tode",
  blocksBroken: "Blöcke",
  mobsKilled: "Mobs",
  distance: "Strecke",
  damageDealt: "Schaden",
  totemsUsed: "Totems",
  foodEaten: "Essen",
};
const TONE = BOARD_TONE;

/** Kennzahl-Kacheln: `server` = Bestenlisten-Werte, `twitch` = Follower, Subs, Bits, Einnahmen (je eigener Quellen-Abschnitt) */
export async function StatsSection({ params, part }: { params: Params; part: "server" | "twitch" }) {
  const { id, state, now, p } = await ctxFor(params);
  if (!p) return null;
  const tw = part === "twitch";
  if (tw && !p.twitchLogin && !p.live && !p.followersAt)
    return <BandNote text={`Für ${p.name} ist kein Twitch-Kanal bekannt.`} />;
  const streamStartedAt = p.live ? p.live.startedAt ?? p.liveSince ?? null : null;
  // Twitch-Abfragen nur im Twitch-Teil (der Server-Teil braucht nur den Verlauf)
  const only = <T,>(f: () => Promise<T>) => (tw ? f() : Promise.resolve(null));
  const [history, subscriptions, subscriptionBoard, cheerBoard, followerBoard, cheers, earnings, streamTotals, followerGains, viewerHours] = await Promise.all([
    getPlayerHistory(id),
    only(() => getTwitchSubscriptionProfile(id, streamStartedAt)),
    only(() => getTwitchSubscriptionBoard()),
    only(() => getTwitchCheerBoard()),
    only(() => getFullBoard("followers")),
    only(() => getTwitchCheerProfile(id, streamStartedAt)),
    only(() => getPlayerEarnings(id)),
    only(() => getStreamTotals([{ player: id, startedAt: streamStartedAt }])),
    only(() => getStreamFollowerGains([p])),
    only(() => viewerHoursByPlayer()),
  ]);
  const ad = viewerHours?.get(id) ? adRange(viewerHours.get(id)!) : null;
  const thisStream = streamTotals?.get(id);
  const followerGain = followerGains?.get(id) ?? null;
  // Für die Sparklines im Browser reichen ~300 Punkte; der volle Verlauf bleibt auf dem Server
  const sparkHistory = thinHistory(history);
  const playtime = playtimeOf(p, now);
  const graphHref = graphHrefFor(id);
  // Rang: bevorzugt aus /api/player/<id> (für alle Spieler), sonst Position in der Top 10 der Haupt-API
  const ranks = Object.fromEntries(
    BOARD_KEYS.map((k) => {
      const ext = p.ranks?.[k];
      if (ext) return [k, { rank: ext.rank, of: ext.of }];
      const pos = (state.latest?.boards?.[k] ?? []).findIndex((e) => e.id === id) + 1;
      return [k, pos > 0 ? { rank: pos, of: null } : null];
    }),
  ) as Record<BoardKey, { rank: number; of: number | null } | null>;
  const subscriptionRankIndex = subscriptionBoard?.findIndex((entry) => entry.id === id) ?? -1;
  const cheerRankIndex = cheerBoard?.findIndex((entry) => entry.id === id) ?? -1;
  const followerRankIndex = followerBoard?.findIndex((entry) => entry.id === id) ?? -1;
  const profileStatKeys = tw ? (["followers", "twitchSubs", "twitchBits", "twitchEarnings"] as const) : BOARD_KEYS;
  return (
    <EstimatePlayer id={id}>
    <Section tone="ink" tight>
      <h2 className="sr-only">{tw ? "Twitch-Kennzahlen" : "Server-Kennzahlen"}</h2>
      {!tw && <PlayerEstimateSummary />}
      <dl className="grid st-figs st-figs--auto">
        {profileStatKeys.map((k) => {
          if (k === "followers") {
            return (
              <div key={k} className="box st-fig st-fig--spark" data-tone={METRIC_TONE.followers}>
                <dt className="pstat">
                  <span className="pstat__label" title={`Follower von ${p.name}`}>
                    <Icon.users width={18} height={18} aria-hidden="true" />
                    <span>Follower</span>
                  </span>
                  {followerRankIndex >= 0 && (
                    <span className="pstat__meta">
                      <Link className="tag" data-tone="ink" href={boardHref("followers")} title={`Platz ${followerRankIndex + 1} von ${followerBoard!.length} in der Bestenliste „Fanmagnet“ (Follower-Zuwachs auf dem Server)`}>
                        Platz {followerRankIndex + 1}
                        <span className="muted"> / {followerBoard!.length}</span>
                      </Link>
                    </span>
                  )}
                </dt>
                <Link className="pstat__val" href={graphHref(k)} tabIndex={-1} aria-hidden="true">
                  <FigValue>{p.followersAt ? num(p.followersOnServer) : "–"}</FigValue>
                </Link>
                <StatSpark data={sparkSeries(sparkHistory, "followersOnServer")} k="followersOnServer" label="Follower" href={graphHref(k)} />
                {p.live && followerGain !== null && (
                  <p className="muted" style={{ fontSize: ".75rem", marginTop: 4 }} title="Follower jetzt minus Follower beim Streamstart">
                    Dieser Stream: {followerGain > 0 ? "+" : ""}
                    {num(followerGain)}
                  </p>
                )}
              </div>
            );
          }
          if (k === "twitchBits") {
            return (
              <div key={k} className="box st-fig st-fig--spark" data-tone={METRIC_TONE.twitchBits}>
                <dt className="pstat">
                  <span className="pstat__label" title="Bits aus Cheers im eigenen Kanal, während der Streamer auf dem Server war">
                    <Icon.bits width={18} height={18} aria-hidden="true" />
                    <span>Twitch Bits</span>
                  </span>
                  {cheerRankIndex >= 0 && (
                    <span className="pstat__meta">
                      <Link
                        className="tag"
                        data-tone="ink"
                        href={boardHref("twitchBits")}
                        title={`Platz ${cheerRankIndex + 1} von ${cheerBoard!.length} in der Bestenliste „Bit-Regen“`}
                      >
                        Platz {cheerRankIndex + 1}
                        <span className="muted"> / {cheerBoard!.length}</span>
                      </Link>
                    </span>
                  )}
                </dt>
                <Link className="pstat__val" href={graphHref(k)} tabIndex={-1} aria-hidden="true">
                  <FigValue>{num(cheers!.onServer)}</FigValue>
                </Link>
                <StatSpark data={sparkRows(cheers!.history)} k="twitchBits" label="Twitch Bits" href={graphHref(k)} />
                <p className="muted" style={{ fontSize: ".75rem", marginTop: 4 }}>
                  {cheers!.count === 0
                    ? "Noch kein Cheer erfasst"
                    : cheers!.biggest
                      ? `Größter Cheer: ${num(cheers!.biggest.bits)} von ${cheers!.biggest.fromName}`
                      : `${num(cheers!.total)} Bits, nicht auf dem Server`}
                  {p.live && cheers!.currentStream > 0 ? ` · Dieser Stream: ${num(cheers!.currentStream)}` : ""}
                </p>
              </div>
            );
          }
          if (k === "twitchSubs") {
            return (
              <div key={k} className="box st-fig st-fig--spark" data-tone={METRIC_TONE.twitchSubs}>
                <dt className="pstat">
                  <span className="pstat__label" title={`Twitch-Subs von ${p.name}`}>
                    <Icon.gift width={18} height={18} aria-hidden="true" />
                    <span>Twitch Subs</span>
                  </span>
                  {subscriptionRankIndex >= 0 && (
                    <span className="pstat__meta">
                      <Link
                        className="tag"
                        data-tone="ink"
                        href={boardHref("twitchSubs")}
                        title={`Platz ${subscriptionRankIndex + 1} von ${subscriptionBoard!.length} in der Twitch-Subs-Bestenliste`}
                      >
                        Platz {subscriptionRankIndex + 1}
                        <span className="muted"> / {subscriptionBoard!.length}</span>
                      </Link>
                    </span>
                  )}
                </dt>
                <Link className="pstat__val" href={graphHref(k)} tabIndex={-1} aria-hidden="true">
                  <FigValue>{num(subscriptions!.total)}</FigValue>
                </Link>
                <StatSpark data={sparkRows(subscriptions!.history)} k="twitchSubs" label="Twitch Subs" href={graphHref(k)} />
                {p.live && thisStream && (
                  <p
                    className="muted"
                    style={{ fontSize: ".75rem", marginTop: 4 }}
                    title={thisStream.precise ? "Seit Streamstart, Community-Geschenke einmal gezählt" : "Stream begann vor der genauen Erfassung: nur Abos auf dem Server"}
                  >
                    Dieser Stream: {num(thisStream.subs)}
                    {thisStream.precise && thisStream.subsOnServer !== thisStream.subs ? ` (auf dem Server ${num(thisStream.subsOnServer)})` : ""}
                  </p>
                )}
              </div>
            );
          }
          if (k === "twitchEarnings") {
            return (
              <div key={k} className="box st-fig st-fig--spark" data-tone={METRIC_TONE.twitchEarnings}>
                <dt className="pstat">
                  <span
                    className="pstat__label"
                    title="Geschätzt aus Abos und Bits, während der Streamer auf dem Server war; ohne Werbung"
                  >
                    <Icon.coin width={18} height={18} aria-hidden="true" />
                    <span>Twitch-Einnahmen</span>
                  </span>
                  <span className="pstat__meta">
                    <span
                      className="tag"
                      data-tone="ink"
                      title={`Anteil des Streamers an bezahlten Abos, geschätzt aus ca. ${num(earnings!.points)} Plus Points im Monat (Untergrenze). Prime zählt immer 50 %.`}
                    >
                      {earnings!.share} %
                    </span>
                  </span>
                </dt>
                <Link className="pstat__val" href={graphHref(k)} tabIndex={-1} aria-hidden="true">
                  <FigValue>{eur(earnings!.total)}</FigValue>
                </Link>
                <StatSpark data={sparkRows(earnings!.history)} k="twitchEarnings" label="Twitch-Einnahmen" href={graphHref(k)} />
                <p className="muted" style={{ fontSize: ".75rem", marginTop: 4 }}>
                  {earnings!.perHour !== null ? `ca. ${eur(earnings!.perHour)} je Stunde auf dem Server` : "Geschätzt, ohne Werbung"}
                  {p.live && thisStream ? ` · Dieser Stream: ${eur(thisStream.eur)}` : ""}
                </p>
                {ad && (
                  <p className="muted" style={{ fontSize: ".75rem" }}>
                    <Link href="/so-funktionierts#werbung" title="Grob geschätzt aus den Zuschauerstunden auf dem Server: 3 Min. Werbung je Stunde, 50–75 % sehen sie, 1,50–4 € je 1.000 Spots">
                      + Werbung ≈ {eurRange(ad[0], ad[1])}
                    </Link>
                  </p>
                )}
              </div>
            );
          }
          const IconCmp = Icon[BOARD_ICON[k]];
          // Spielzeit: letzter API-Wert, zwischen zwei Abfragen hochgerechnet, sonst die vom Tracker gemessene Online-Zeit
          const isPlaytime = k === "playtimeSeconds";
          const v = isPlaytime ? (playtime.seconds > 0 ? playtime.seconds : undefined) : p.stats[k];
          const fromTracker = isPlaytime && playtime.source !== "api" && v !== undefined;
          const trackerTitle =
            playtime.source === "estimate"
              ? "Letzter API-Wert plus die seitdem vom Tracker gemessene Online-Zeit. Die API wird je Spieler höchstens alle 15 Minuten abgefragt."
              : "Die API hat für diesen Spieler noch keine Spielzeit geliefert. Das hier ist die vom Tracker seit seinem Start gemessene Online-Zeit.";
          return (
            <div key={k} className="box st-fig st-fig--spark" data-tone={TONE[k]}>
              <dt className="pstat">
                <span className="pstat__label" title={`${LABEL[k]} von ${p.name}`}>
                  <IconCmp width={18} height={18} aria-hidden="true" />
                  <span>{LABEL[k]}</span>
                </span>
                {(ranks[k] || fromTracker) && (
                  <span className="pstat__meta">
                    {ranks[k] && (
                      <Link className="tag" data-tone="ink" href={boardHref(k)} title={ranks[k].of ? `Platz ${ranks[k].rank} von ${ranks[k].of} – Bestenliste öffnen` : `Platz ${ranks[k].rank} in der Top 10 – Bestenliste öffnen`}>
                        Platz {ranks[k].rank}
                        {ranks[k].of ? <span className="muted"> / {ranks[k].of}</span> : null}
                      </Link>
                    )}
                    {fromTracker && (
                      <span className="tag" data-tone="ink" title={trackerTitle}>
                        {playtime.source === "estimate" ? "geschätzt" : "Tracker"}
                      </span>
                    )}
                  </span>
                )}
              </dt>
              <Link className="pstat__val" href={graphHref(k)} tabIndex={-1} aria-hidden="true">
                {v !== undefined ? <FigValue unit={boardParts(k, v).unit}>{boardParts(k, v).value}</FigValue> : <FigValue>–</FigValue>}
              </Link>
              <StatSpark data={sparkSeries(sparkHistory, k)} k={k} label={LABEL[k]} href={graphHref(k)} />
            </div>
          );
        })}
      </dl>
      {!tw && <HowLink section="profil" />}
    </Section>
    </EstimatePlayer>
  );
}
