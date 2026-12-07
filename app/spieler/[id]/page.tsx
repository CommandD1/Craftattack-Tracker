import { compareHref } from "@/lib/compareHref";
import Link from "next/link";
import { Fold } from "@/components/Fold";
import { Explain } from "@/components/Explain";
import { ShowMore } from "@/components/ShowMore";
import { notFound } from "next/navigation";
import { Suspense, cache } from "react";
import type { Metadata } from "next";
import { BOARD_TONE } from "@/lib/statTone";
import { craftFilter, loadTracker } from "@/lib/data";
import { EVENT_DETAIL_BASE, chatVodLinks, eventPlayers, sharedChatPlayers } from "@/lib/events";
import { getFeedFilter } from "@/lib/feedThresholds";
import { thinHistory } from "@/lib/thinHistory";
import { BOARD_KEYS, type BoardKey, type TrackerEvent } from "@/lib/types";
import { ago, boardParts, dateTime, duration, eur, num, skinUrl } from "@/lib/format";
import { getPlayerEarnings, getStreamTotals, getSubsTotals } from "@/lib/earnings";
import { SourceBand, SourceTile } from "@/components/SourceBand";
import { getStreamFollowerGains } from "@/lib/streamFollowers";
import { EventFeed } from "@/components/EventFeed";
import { BOARD_ICON, Icon } from "@/components/Icons";
import { FigValue } from "@/components/FigValue";
import { StatSpark } from "@/components/StatSpark";
import { sparkRows, sparkSeries } from "@/lib/sparkSeries";
import { ClipGrid } from "@/components/ClipGrid";
import { getTopClips } from "@/lib/clips";
import { getYoutubeStats, type YoutubeFormat } from "@/lib/youtubeStats";
import { getYoutubeLives } from "@/lib/youtubeLive";
import { getVoiceProfile } from "@/lib/voiceChat";
import { EstimatePlayer, PlayerEstimateSummary } from "@/components/Estimates";
import { getAllSessions, getFullBoard, getPlayerHistory, getPlayerSharedChatSessions, getPlayerTopHistory, getPlayerTwitchChat, getTwitchCheerBoard, getTwitchCheerProfile, getTwitchSubscriptionBoard, getTwitchSubscriptionProfile } from "@/lib/store";
import { SharedChatList } from "@/components/SharedChatList";
import { ChatFeed, ChatPartners } from "@/components/ChatFeed";
import { companionsOf, overlapsFor } from "@/lib/overlap";
import { TwitchEmbed } from "@/components/TwitchEmbed";
import { PlayerInsights } from "@/components/PlayerInsights";
import { getPlayerAfkSpans, getPlayerRates, getRankHistory, spanSeconds } from "@/lib/analytics";
import { PlayerActivity } from "@/components/PlayerActivity";
import { getRhythms } from "@/lib/rhythm";
import { PlayerDetails } from "@/components/PlayerDetails";
import { playtimeOf, trackedSecondsOf } from "@/lib/playtime";
import { getPlayerEventTimeState } from "@/lib/playerEventStatus";
import { ChatSkeleton, DetailsSkeleton, HeadSkeleton, InsightsSkeleton, RanksSkeleton, SectionSkeleton, TilesSkeleton, TimelineSkeleton } from "@/components/PlayerSkeletons";
import { METRIC_TONE } from "@/lib/statTone";
import { Head } from "@/components/Head";
import { TOP_CATEGORIES, boardHref, itemRanking, restRanking } from "@/lib/leaderboards";
import type { TopPlaces } from "@/components/PlayerDetails";
import { activeDays, dailyHighlights } from "@/lib/highlights";
import { DayHighlights } from "@/components/DayHighlights";
import { HowLink, PresenceLegend } from "@/components/HowLink";
import { graphHref, type Metric } from "@/lib/graphQuery";
import { getNetworkSummary } from "@/lib/networkSummary";
import { scopeOf, type Scope } from "@/lib/craftScope";
import { ScopeToggle } from "@/components/ScopeToggle";
import { getAdvancementBoard } from "@/lib/playerAdvancements";
import { AdvancementBoard } from "@/components/AdvancementBoard";
import { closeness, distancesFrom } from "@/lib/network";
import { ROLE_LABEL } from "@/lib/groups";


export async function generateMetadata({ params }: PageProps<"/spieler/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: decodeURIComponent(id) };
}

const LABEL: Record<BoardKey, string> = {
  playtimeSeconds: "Spielzeit",
  diamonds: "Diamanten",
  deaths: "Tode",
  blocksBroken: "Blöcke",
  mobsKilled: "Mobs",
  distance: "Strecke",
  damageDealt: "Schaden",
  totemsUsed: "Totems",
  foodEaten: "Essen",
};
const TONE = BOARD_TONE;

type Params = PageProps<"/spieler/[id]">["params"];

/**
 * Die Seite öffnet sofort: Jeder Abschnitt lädt seine Daten selbst und erscheint, sobald sie da sind.
 * Bis dahin zeigt ein Platzhalter mit der echten Überschrift, was kommt, ohne dass das Layout springt.
 * Reihenfolge: erst, was man sonst nirgends sieht (Auswertung, Ränge, Verbindungen, Fortschritte), dann Details
 * und Verlauf, zuletzt Chat und Clips. Kopf und Kacheln brauchen fast nur den Tracker-Stand im Speicher.
 */
export default function Page(props: PageProps<"/spieler/[id]">) {
  const { params, searchParams } = props;
  return (
    <>
      <Suspense fallback={<HeadSkeleton />}>
        <HeadSection params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <SourcesSection params={params} />
      </Suspense>
      <Suspense fallback={<InsightsSkeleton />}>
        <InsightsSection params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <HighlightsSection params={params} searchParams={searchParams} />
      </Suspense>

      {/* Je Quelle ein Abschnitt in fester Reihenfolge und Farbe (lib/sources.ts), oben verlinkt aus SourcesSection */}
      <Suspense fallback={null}>
        <BandFor src="server" params={params} />
      </Suspense>
      <Suspense fallback={<TilesSkeleton />}>
        <StatsSection params={params} part="server" />
      </Suspense>
      <Suspense fallback={<RanksSkeleton />}>
        <ActivitySection params={params} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton title="Fortschritte" height={360} />}>
        <AdvancementsSection params={params} />
      </Suspense>
      <Suspense fallback={<DetailsSkeleton />}>
        <DetailsSection params={params} />
      </Suspense>

      <Suspense fallback={null}>
        <BandFor src="twitch" params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <StatsSection params={params} part="twitch" />
      </Suspense>
      <Suspense fallback={null}>
        <ClipsSection params={params} />
      </Suspense>

      <Suspense fallback={null}>
        <BandFor src="youtube" params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <YoutubeSection params={params} />
      </Suspense>

      <Suspense fallback={null}>
        <BandFor src="community" params={params} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton title="Verbindungen" height={180} />}>
        <NetworkSection params={params} searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <VoiceSection params={params} />
      </Suspense>
      <Suspense fallback={<ChatSkeleton />}>
        <ChatSection params={params} searchParams={searchParams} />
      </Suspense>

      <Suspense fallback={null}>
        <BandFor src="chronik" params={params} />
      </Suspense>
      <Suspense fallback={<TimelineSkeleton />}>
        <TimelineSection params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

interface Session {
  start: string;
  end: string | null;
  seconds: number;
}

/** Ein Eintrag der gemeinsamen Liste: Server-Session, Twitch-Stream oder Stream nur auf YouTube */
interface Phase extends Session {
  kind: "server" | "stream" | "youtube";
  /** YouTube: Video des Livestreams */
  videoId?: string;
  /** Stream: höchste Zuschauerzahl */
  peak?: number;
  /** Überschneidung mit der jeweils anderen Art (Sekunden) */
  overlap: number;
}

/** Baut aus Stream-an/aus-Ereignissen eine Stream-Liste (laufender Stream: end = null). */
function streams(events: TrackerEvent[], live: boolean, liveSince: string | null, now: number, liveLogin?: string): (Session & { peak?: number; login?: string })[] {
  const out: (Session & { peak?: number; login?: string })[] = [];
  let open: string | null = null;
  let openEvent: TrackerEvent | null = null;
  for (const e of events) {
    if (e.type === "stream_start") {
      open = e.at;
      openEvent = e;
    }
    if (e.type === "stream_end") {
      const secs = Number(e.meta?.streamSeconds ?? 0);
      const start = (typeof e.meta?.startedAt === "string" && e.meta.startedAt) || openEvent?.at || open || new Date(Date.parse(e.at) - secs * 1000).toISOString();
      const login = (typeof e.meta?.login === "string" && e.meta.login) || (typeof openEvent?.meta?.login === "string" ? openEvent.meta.login : undefined);
      out.push({ start, end: e.at, seconds: secs || (Date.parse(e.at) - Date.parse(start)) / 1000, peak: Number(e.meta?.peakViewers ?? 0) || undefined, login });
      open = null;
      openEvent = null;
    }
  }
  if (live && liveSince) out.push({ start: liveSince, end: null, seconds: (now - Date.parse(liveSince)) / 1000, login: liveLogin });
  return out.reverse();
}

/** Sekunden, die sich eine Phase mit einer Liste anderer Phasen überschneidet */
function overlapSeconds(a: Session, others: Session[], now: number): number {
  const a0 = Date.parse(a.start);
  const a1 = a.end ? Date.parse(a.end) : now;
  let sum = 0;
  for (const o of others) {
    const b0 = Date.parse(o.start);
    const b1 = o.end ? Date.parse(o.end) : now;
    sum += Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  }
  return sum / 1000;
}

/** Baut aus Join/Leave-Ereignissen eine Session-Liste. */
function sessions(events: TrackerEvent[], online: boolean, sessionStart: string | null, now: number): Session[] {
  const out: Session[] = [];
  let open: string | null = null;
  for (const e of events) {
    if (e.type === "join") open = e.at;
    if (e.type === "leave") {
      out.push({ start: open ?? e.at, end: e.at, seconds: Number(e.meta?.sessionSeconds ?? 0) });
      open = null;
    }
  }
  if (online && sessionStart) {
    out.push({ start: sessionStart, end: null, seconds: (now - Date.parse(sessionStart)) / 1000 });
  }
  return out.reverse();
}


/* ---------- Gemeinsame Daten je Anfrage (React cache: einmal je Seitenaufruf, von allen Abschnitten geteilt) ---------- */

const getCtx = cache(async (raw: string) => {
  const id = decodeURIComponent(raw).toLowerCase();
  const { state, events, now } = await loadTracker();
  const p = state.players[id];
  return { id, state, events, now, p };
});

async function ctxFor(params: Params) {
  const { id: raw } = await params;
  return getCtx(raw);
}

/** Alle Ereignisse, an denen der Spieler beteiligt ist (selbst, Raid-Ziel oder geteilter Chat) */
const getMine = cache(async (raw: string) => {
  const { id, events } = await getCtx(raw);
  return events.filter((e) => e.player === id || e.meta?.raidTargetPlayerId === id || e.meta?.withId === id || sharedChatPlayers(e).includes(id));
});

/** Link auf den Graphen der Statistik-Seite für diese Kennzahl und diesen Spieler */
const graphHrefFor = (id: string) => (metric: string) => graphHref(metric as Metric, [id]);

/* ---------- Abschnitte ---------- */

/** „CraftAttack / Alles“ aus `?wo=alles` (lib/craftScope.ts); `tag` (Highlights) bleibt beim Umschalten erhalten */
async function scopeFrom(searchParams: PageProps<"/spieler/[id]">["searchParams"]): Promise<{ scope: Scope; keep: Record<string, string | undefined> }> {
  const sp = await searchParams;
  return { scope: scopeOf(sp.wo), keep: { tag: typeof sp.tag === "string" ? sp.tag : undefined } };
}

async function HeadSection({ params }: { params: Params }) {
  const { p } = await ctxFor(params);
  if (!p) notFound();
  const twitchLogin = p.live?.login ?? p.twitchLogin;
  const twitchUrl = twitchLogin ? `https://www.twitch.tv/${encodeURIComponent(twitchLogin)}` : null;
  return (
    <>
    <section className="block page-head" data-tone="ender">
      <div className="wrap">
        <p className="eyebrow">
          <Link href="/spieler" style={{ textDecoration: "none" }}>
            Spieler
          </Link>{" "}
          / Profil
        </p>
        <div className="player-head" style={{ marginTop: 8 }}>
          <img className="skin" src={skinUrl(p.uuid, 256, p.id)} alt={`Skin von ${p.name}`} width={180} height={200} />
          <div>
            <h1 className="t-1">{p.name}</h1>
            <div className="player-head__tags">
              {p.online ? (
                <span className="tag" data-tone="grass">
                  <span className="dot" /> Online seit {p.sessionStart ? ago(p.sessionStart).replace("vor ", "") : "–"}
                </span>
              ) : (
                <span className="tag" data-tone="paper">
                  Offline · zuletzt {ago(p.lastSeen)}
                </span>
              )}
              {p.online && p.afkSince && (
                <span className="tag" data-tone="idle" title={p.afkFarm ? `Die Strecke steigt nicht, aber ${p.afkFarm === "mobs" ? "Mobs sterben" : "Blöcke fallen"} – eine AFK-Farm` : "Der Server zählt den Spieler als AFK (ab 5 Minuten ohne Bewegung)"}>
                  AFK seit {ago(p.afkSince).replace("vor ", "")}
                  {p.afkFarm ? ` · ${p.afkFarm === "mobs" ? "farmt Mobs" : "baut Blöcke ab"}` : ""}
                </span>
              )}
              {p.live && twitchUrl ? (
                <a className="tag" data-tone="ink" href={twitchUrl} target="_blank" rel="noopener">
                  <span className="dot dot--live" /> Live · {num(p.live.viewers)} Zuschauer
                  {p.live.onServer === false ? " · nicht auf dem Server" : ""}
                </a>
              ) : twitchUrl ? (
                <a className="tag" data-tone="twitch" href={twitchUrl} target="_blank" rel="noopener" title="Twitch-Kanal öffnen (gerade nicht live)">
                  <Icon.twitch width={14} height={14} aria-hidden="true" /> twitch.tv/{twitchLogin}
                </a>
              ) : (
                <span className="tag" data-tone="paper">
                  Nicht live
                </span>
              )}
              <span className="tag" data-tone="white">
                Erfasst seit {dateTime(p.firstSeen)}
              </span>
              <Link className="tag" data-tone="gold" href={`/spieler/${encodeURIComponent(p.id)}/rueckblick`} title="Die Staffel dieses Spielers in Zahlen">
                ★ Staffel-Rückblick
              </Link>
              <Link className="tag" data-tone="white" href={compareHref(p.id)} title={`${p.name} mit einem anderen Spieler vergleichen`}>
                ⇄ Vergleichen
              </Link>
            </div>
          </div>
        </div>
        {p.live && (
          <p style={{ marginTop: 20, fontWeight: 600 }} title={p.live.title}>
            „{p.live.title}“
          </p>
        )}
      </div>
    </section>

    {p.live && <TwitchEmbed login={p.live.login} name={p.name} />}
    </>
  );
}

/** Kennzahl-Kacheln: `server` = Bestenlisten-Werte, `twitch` = Follower, Subs, Bits, Einnahmen (je eigener Quellen-Abschnitt) */
async function StatsSection({ params, part }: { params: Params; part: "server" | "twitch" }) {
  const { id, state, now, p } = await ctxFor(params);
  if (!p) return null;
  const tw = part === "twitch";
  if (tw && !p.twitchLogin && !p.live && !p.followersAt)
    return <BandNote text={`Für ${p.name} ist kein Twitch-Kanal bekannt.`} />;
  const streamStartedAt = p.live ? p.live.startedAt ?? p.liveSince ?? null : null;
  // Twitch-Abfragen nur im Twitch-Teil (der Server-Teil braucht nur den Verlauf)
  const only = <T,>(f: () => Promise<T>) => (tw ? f() : Promise.resolve(null));
  const [history, subscriptions, subscriptionBoard, cheerBoard, followerBoard, cheers, earnings, streamTotals, followerGains] = await Promise.all([
    getPlayerHistory(id),
    only(() => getTwitchSubscriptionProfile(id, streamStartedAt)),
    only(() => getTwitchSubscriptionBoard()),
    only(() => getTwitchCheerBoard()),
    only(() => getFullBoard("followers")),
    only(() => getTwitchCheerProfile(id, streamStartedAt)),
    only(() => getPlayerEarnings(id)),
    only(() => getStreamTotals([{ player: id, startedAt: streamStartedAt }])),
    only(() => getStreamFollowerGains([p])),
  ]);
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
    <section className="block block--tight" data-tone="ink">
      <div className="wrap">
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
      </div>
    </section>
    </EstimatePlayer>
  );
}

const compactViews = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Mio.` : n >= 10_000 ? `${Math.round(n / 1000).toLocaleString("de-DE")} Tsd.` : num(n);

/** Quellen-Übersicht unter dem Kopf: je Quelle eine Kachel mit der wichtigsten Zahl, Klick springt zum Abschnitt */
async function SourcesSection({ params }: { params: Params }) {
  const { id, now, p } = await ctxFor(params);
  if (!p) return null;
  const [subs, yt, voice, net] = await Promise.all([getSubsTotals(), getYoutubeStats(id), getVoiceProfile(id), getNetworkSummary("ca")]);
  const playtime = playtimeOf(p, now);
  const streamOn = p.streamOnServerSeconds ?? 0;
  const partners = new Set(net.edges.flatMap((e) => (e.a === id ? [e.b] : e.b === id ? [e.a] : []))).size;
  const hours = (sec: number) => Math.round(sec / 3600).toLocaleString("de-DE");
  return (
    <section className="block block--tight" data-tone="ink" aria-label="Quellen im Überblick">
      <div className="wrap">
        <nav className="src-strip" aria-label="Zu den Abschnitten">
          <SourceTile
            src="server"
            value={playtime.seconds > 0 ? hours(playtime.seconds) : "–"}
            unit={playtime.seconds > 0 ? "h" : undefined}
            sub={`Spielzeit${p.online ? " · gerade online" : ` · zuletzt ${ago(p.lastSeen)}`}`}
          />
          <SourceTile
            src="twitch"
            empty={streamOn === 0}
            value={streamOn > 0 ? hours(streamOn) : "–"}
            unit={streamOn > 0 ? "h" : undefined}
            sub={streamOn > 0 ? `live auf dem Server · ${num(subs.get(id)?.value ?? 0)} Subs${p.live ? " · gerade live" : ""}` : p.twitchLogin ? "noch nicht auf dem Server gestreamt" : "kein Twitch-Kanal bekannt"}
          />
          <SourceTile
            src="youtube"
            empty={!yt}
            value={yt ? num(yt.uploads) : "–"}
            sub={yt ? `CraftAttack-Uploads · ${compactViews(yt.views)} Aufrufe` : "keine CraftAttack-Uploads"}
          />
          <SourceTile
            src="community"
            empty={partners === 0}
            value={num(partners)}
            sub={`Verbindungen${voice ? ` · ${duration(Math.round(voice.hours * 3600))} Voicechat` : ""}`}
          />
        </nav>
      </div>
    </section>
  );
}

/** Kopfzeile eines Quellen-Abschnitts mit den Links auf die Seiten dieser Quelle */
async function BandFor({ src, params }: { src: "server" | "twitch" | "youtube" | "community" | "chronik"; params: Params }) {
  const { id, p } = await ctxFor(params);
  if (!p) return null;
  const q = encodeURIComponent(id);
  if (src === "server")
    return (
      <SourceBand
        src="server"
        text={`Was ${p.name} auf dem Server macht: Spielzeit, Bestenlisten-Werte, Ränge, Fortschritte und Lieblings-Items.`}
        links={[
          { href: `/statistik?spieler=${q}`, label: "Statistik" },
          { href: `/events?spieler=${q}`, label: "Events" },
          { href: `/zeitstrahl?spieler=${q}`, label: "Zeitstrahl" },
          { href: "/bestenlisten?quelle=server", label: "Bestenlisten" },
        ]}
      />
    );
  if (src === "twitch")
    return (
      <SourceBand
        src="twitch"
        text={`Die Streams von ${p.name}, gezählt während der Zeit auf dem Server: Follower, Subs, Bits, Einnahmen und die beliebtesten Clips.`}
        links={[
          { href: `/twitch?spieler=${q}`, label: "Alles zu Twitch" },
          { href: `/zuschauer?ansicht=streamer&spieler=${q}`, label: "Zuschauer" },
          { href: "/bestenlisten?liste=viewerHours&quelle=twitch", label: "Bestenlisten" },
        ]}
      />
    );
  if (src === "youtube")
    return <SourceBand src="youtube" text={`Was ${p.name} zu CraftAttack 14 auf YouTube hochlädt.`} links={[
          { href: `/youtube?spieler=${q}`, label: "Alles zu YouTube" },
          { href: "/bestenlisten?liste=youtubeViews&quelle=youtube", label: "Bestenlisten" },
        ]} />;
  if (src === "community")
    return (
      <SourceBand
        src="community"
        text={`Mit wem ${p.name} zu tun hat: Raids, geteilte Chats, Voicechat und Nachrichten zwischen den Teilnehmern.`}
        links={[
          { href: `/verbindungen?spieler=${q}`, label: "Verbindungen" },
          { href: "/voicechat", label: "Voicechat" },
          { href: compareHref(id), label: "Vergleichen" },
        ]}
      />
    );
  return (
    <SourceBand
      src="chronik"
      text={`Alles der Reihe nach: Sessions auf dem Server, Streams und YouTube-Livestreams, dazu alle Ereignisse mit ${p.name}.`}
      links={[{ href: `/ereignisse?spieler=${q}`, label: "Alle Ereignisse" }]}
    />
  );
}

async function InsightsSection({ params }: { params: Params }) {
  const { id: raw } = await params;
  const { id, now, p } = await getCtx(raw);
  if (!p) return null;
  const [history, allSessions, rates, mine] = await Promise.all([getPlayerHistory(id), getAllSessions(), getPlayerRates(), getMine(raw)]);
  return (
    <>
    <PlayerInsights p={p} history={history} sessions={allSessions.filter((s) => s.player === id)} events={mine} rates={rates.players[id]} server={rates.server} now={now} />
    </>
  );
}

async function ActivitySection({ params }: { params: Params }) {
  const { id, now, p } = await ctxFor(params);
  if (!p) return null;
  const [allSessions, afkSpans, rankHistory, rhythms] = await Promise.all([getAllSessions(), getPlayerAfkSpans(id), getRankHistory(), getRhythms()]);
  const playtime = playtimeOf(p, now);
  return (
    <PlayerActivity
      id={id}
      sessions={allSessions.filter((s) => s.player === id)}
      afk={afkSpans}
      ranks={rankHistory}
      values={{ ...p.stats, ...(playtime.seconds > 0 ? { playtimeSeconds: playtime.seconds } : {}) }}
      apiRanks={p.ranks ?? {}}
      rhythm={rhythms.get(id) ?? null}
      now={now}
    />
  );
}

/** Tageshighlights: gewählter Tag (?tag=), sonst heute bzw. der letzte Tag mit Aktivität */
async function HighlightsSection({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const [{ id, state, events, now, p }, sp] = await Promise.all([ctxFor(params), searchParams]);
  if (!p) return null;
  const days = activeDays(events, id);
  if (days.length === 0) return null;
  const wanted = typeof sp.tag === "string" ? sp.tag : null;
  const day = wanted && days.includes(wanted) ? wanted : days[0];
  const { highlights, summary } = dailyHighlights(events, id, day);
  return <DayHighlights id={id} name={p.name} day={day} days={days} highlights={highlights} summary={summary} players={state.players} now={now} />;
}

async function DetailsSection({ params }: { params: Params }) {
  const { id, state, now, p } = await ctxFor(params);
  if (!p) return null;
  const topHistory = await getPlayerTopHistory(id);
  // Platz in den Bestenlisten der eigenen Top-Items und der Vielfalt (gleiche Rechnung wie /bestenlisten)
  const all = Object.values(state.players);
  const places: TopPlaces = { items: {}, rest: {} };
  for (const c of TOP_CATEGORIES) {
    for (const e of p.detail?.tops[c] ?? []) {
      const ranking = itemRanking(all, c, e.key);
      places.items[`${c}|${e.key}`] = { rank: ranking.findIndex((r) => r.player.id === id) + 1, of: ranking.length };
    }
    const rest = restRanking(all, c);
    const at = rest.findIndex((r) => r.player.id === id);
    if (at >= 0) places.rest[c] = { rank: at + 1, of: rest.length };
  }
  return (
    <PlayerDetails
      id={id}
      detail={p.detail}
      name={p.name}
      now={now}
      topHistory={topHistory}
      totals={{ blocksBroken: p.stats.blocksBroken, mobsKilled: p.stats.mobsKilled }}
      places={places}
    />
  );
}

/** Daten für Verlauf, Gesellschaft und Sessions */
async function loadTimeline({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const { id: raw } = await params;
  const [{ id, state, now, p, events }, { scope, keep }] = await Promise.all([getCtx(raw), scopeFrom(searchParams)]);
  if (!p) return null;
  const [history, allSessions, afkSpans, mine, lives] = await Promise.all([getPlayerHistory(id), getAllSessions(), getPlayerAfkSpans(id), getMine(raw), getYoutubeLives()]);
  const sparkHistory = thinHistory(history);
  const graphHref = graphHrefFor(id);
  const overlaps = overlapsFor(id, allSessions, now);
  const nameOf = (pid: string) => state.players[pid]?.name ?? pid;
  const onlineSeconds = trackedSecondsOf(p, now);
  const streamSeconds = (p.streamOnServerSeconds ?? 0) + (p.streamOffServerSeconds ?? 0);
  // AFK-Zeit aus dem Spielerverlauf (rückwirkend, gleiche Quelle wie Zeitstrahl und Statistik)
  const afkSeconds = afkSpans.reduce((s, [a, b]) => s + (b - a) / 1000, 0);
  const afkFarm = { mobs: spanSeconds(afkSpans, "mobs"), blocks: spanSeconds(afkSpans, "blocks") };
  const activeSeconds = Math.max(0, onlineSeconds - afkSeconds);
  const sess = sessions(mine, p.online, p.sessionStart, now);
  const serverSessions = allSessions.filter((session) => session.player === id);
  const strm = streams(mine, Boolean(p.live), p.liveSince, now, p.live?.login);
  // Sessions und Streams gemeinsam, neueste zuerst; die Überschneidung mit der anderen Art steht dabei
  // Livestreams nur auf YouTube (kein Twitch-Stream zur selben Zeit)
  const ytOnly: Session[] = lives
    .filter((l) => l.player === id && !strm.some((s) => l.start < (s.end ? Date.parse(s.end) : now) && l.end > Date.parse(s.start)))
    .map((l) => ({ start: new Date(l.start).toISOString(), end: new Date(l.end).toISOString(), seconds: (l.end - l.start) / 1000, videoId: l.id }));
  const phases: Phase[] = [
    ...sess.map((s) => ({ ...s, kind: "server" as const, overlap: overlapSeconds(s, [...strm, ...ytOnly], now) })),
    ...strm.map((s) => ({ ...s, kind: "stream" as const, overlap: overlapSeconds(s, sess, now) })),
    // Überschneidung mit allen gespeicherten Sessions (die Join/Leave-Liste im Speicher reicht nicht weit zurück)
    ...ytOnly.map((s) => ({ ...s, kind: "youtube" as const, overlap: overlapSeconds(s, serverSessions.map((x) => ({ start: x.start, end: x.end, seconds: 0 })), now) })),
  ].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  // Verlauf: alles, woran der Spieler beteiligt ist – auch als Täter, Raid-Ziel, Schenker oder Kanal
  const isShown = await getFeedFilter();
  const inCa = scope === "ca" ? await craftFilter(events, state, now) : null;
  const shown = events.filter((e) => eventPlayers(e).includes(id) && isShown(e) && (!inCa || inCa(e)));
  // Sichtbar sind ohnehin nur die ersten (ShowMore); der Rest steht unter „Alle …“ in /ereignisse
  const recent = [...shown].reverse().slice(0, 50);
  const getTimeState = await getPlayerEventTimeState({
    playerEvents: mine.filter((event) => event.player === id),
    displayEvents: recent,
    serverSessions,
    liveSince: p.liveSince,
    liveLogin: p.live?.login ?? p.twitchLogin,
    now,
  });
  const deaths = mine.filter((e) => e.type === "death").reduce((s, e) => s + (e.delta ?? 0), 0);

  return { id, scope, keep, shown, recent, p, getTimeState, isShown, onlineSeconds, activeSeconds, deaths, afkSeconds, afkFarm, streamSeconds, mine, history, sparkHistory, graphHref, overlaps, nameOf, state, phases, allSessions, now };
}
type TimelineView = NonNullable<Awaited<ReturnType<typeof loadTimeline>>>;

async function TimelineSection({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const v = await loadTimeline({ params, searchParams });
  if (!v) return null;
  const { id } = v;
  return (
    <EstimatePlayer id={id}>
    <section className="block" data-tone="paper">
      <div className="wrap">
        <div className="tl-grid">
          <VerlaufSpalte v={v} />
          <aside className="stack" style={{ "--stack": "16px" } as React.CSSProperties}>
            <GemesseneZeit v={v} />
            <Gesellschaft v={v} />
            <SessionListe v={v} />
          </aside>
        </div>
      </div>
    </section>
    </EstimatePlayer>
  );
}

/** Letzte Ereignisse des Spielers */
function VerlaufSpalte({ v }: { v: TimelineView }) {
  const { id, scope, keep, shown, recent, p, getTimeState, isShown } = v;
  return (
    <div>
      <Fold
        id="profil.verlauf"
        titleId="verlauf-h"
        title="Verlauf"
        aside={
          <>
            <ScopeToggle path={`/spieler/${encodeURIComponent(id)}`} scope={scope} keep={keep} hash="verlauf-h" />
            <Link className="btn btn--small" data-tone="white" href={`/ereignisse?spieler=${encodeURIComponent(id)}${scope === "alles" ? "&wo=alles" : ""}`}>
              Alle {num(shown.length)}
            </Link>
          </>
        }
      >
        <ShowMore height={1400} label="Ereignisse">
          <EventFeed events={recent} focus={id} empty={`Für ${p.name} wurde noch nichts aufgezeichnet.`} getTimeState={getTimeState} isShown={isShown} />
        </ShowMore>
        <PresenceLegend />
      </Fold>
    </div>
  );
}

/** Online-, AFK- und Stream-Zeit laut Tracker */
function GemesseneZeit({ v }: { v: TimelineView }) {
  const { p, onlineSeconds, activeSeconds, deaths, afkSeconds, afkFarm, streamSeconds, mine, history, sparkHistory, graphHref } = v;
  return (
    <div className="box" data-tone="white">
      <p className="eyebrow" style={{ marginBottom: 10 }}>
        Vom Tracker gemessen
      </p>
      <dl className="player-card__stats" style={{ borderTop: 0, paddingTop: 0 }}>
        <dt>Sessions</dt>
        <dd className="num">{num(p.sessions)}</dd>
        <dt>Online-Zeit</dt>
        <dd className="num">{duration(onlineSeconds)}</dd>
        <dt title="Online-Zeit abzüglich AFK-Phasen">Aktiv (ohne AFK)</dt>
        <dd className="num">{duration(activeSeconds)}</dd>
        <dt>Tode gesehen</dt>
        <dd className="num">{num(deaths)}</dd>
        <dt>Längste Session</dt>
        <dd className="num">{p.longestSession > 0 ? duration(p.longestSession) : "–"}</dd>
        <dt title="Laut Server: online, aber mindestens 5 Minuten keine Bewegung. Zählt zur Online-Zeit dazu.">AFK-Zeit</dt>
        <dd className="num">
          {afkSeconds > 0 ? duration(afkSeconds) : "–"}
          {afkSeconds > 0 && onlineSeconds > 0 && <small className="muted"> {Math.round((afkSeconds / onlineSeconds) * 100)} %</small>}
        </dd>
        <dt title="AFK-Zeit, in der trotzdem mindestens zehn Mobs bzw. zehn Blöcke pro Minute fielen">AFK-Farmen</dt>
        <dd className="num">
          {afkFarm.mobs > 0 || afkFarm.blocks > 0 ? [afkFarm.mobs > 0 ? `Mobs ${duration(afkFarm.mobs)}` : null, afkFarm.blocks > 0 ? `Blöcke ${duration(afkFarm.blocks)}` : null].filter(Boolean).join(" · ") : "–"}
        </dd>
        <dt>Peak-Zuschauer</dt>
        <dd className="num">{num(p.peakViewers)}</dd>
        <dt title="Höchste Zuschauerzahl, während der Spieler gleichzeitig auf dem Server war">Peak auf dem Server</dt>
        <dd className="num">{num(p.peakViewersOnServer ?? 0)}</dd>
        {streamSeconds > 0 && (
          <>
            <dt title="Stream-Zeit, während der Spieler gleichzeitig auf dem Server war">Stream auf dem Server</dt>
            <dd className="num">{duration(p.streamOnServerSeconds ?? 0)}</dd>
            <dt title="Stream-Zeit, während der Spieler nicht auf dem Server war">Stream ohne Server</dt>
            <dd className="num">{duration(p.streamOffServerSeconds ?? 0)}</dd>
          </>
        )}
        <dt>Ereignisse</dt>
        <dd className="num">{num(mine.length)}</dd>
      </dl>
      {history.some((h) => h.viewers !== null) && (
        <div style={{ marginTop: 12 }}>
          <p className="eyebrow" style={{ marginBottom: 6 }}>
            Zuschauer
          </p>
          <StatSpark data={sparkSeries(sparkHistory, "viewers")} k="viewers" label="Zuschauer" height={48} href={graphHref("viewers")} />
        </div>
      )}
    </div>
  );
}

/** Mit wem der Spieler am meisten online war */
function Gesellschaft({ v }: { v: TimelineView }) {
  const { overlaps, nameOf, state } = v;
  return (
    <section className="box st-board st-board--plain" data-tone="white" aria-labelledby="b-with">
      <header className="pbox__head">
        <h3 className="eyebrow" id="b-with">
          Mitspieler
        </h3>
        <p className="muted">Meiste gemeinsame Online-Zeit</p>
      </header>
      <ol className="st-board__list">
        {overlaps.length === 0 ? (
          <li className="st-board__note">Noch keine Überschneidung gesehen.</li>
        ) : (
          overlaps.slice(0, 10).map((o, i) => (
            <li key={o.player}>
              <Link
                className="st-board__row"
                href={`/spieler/${encodeURIComponent(o.player)}`}
                title={`${nameOf(o.player)}: ${duration(o.seconds)} gemeinsam online in ${num(o.sessions)} Sessions`}
              >
                <span className="st-board__rank num">{i + 1}</span>
                <Head id={o.player} uuid={state.players[o.player]?.uuid} name={nameOf(o.player)} decorative />
                <span className="st-board__name">
                  {nameOf(o.player)}
                  {o.now && <span className="dot" style={{ marginLeft: 8 }} title="gerade gemeinsam online" />}
                </span>
                <span className="st-board__val num">{duration(o.seconds)}</span>
              </Link>
            </li>
          ))
        )}
      </ol>

    </section>
  );
}

/** Server-Sessions und Streams */
function SessionListe({ v }: { v: TimelineView }) {
  const { phases, id, allSessions, now, state, nameOf } = v;
  return (
    <div className="box" data-tone="white">
      <p className="eyebrow" style={{ marginBottom: 10 }}>
        Sessions &amp; Streams
      </p>
      {phases.length === 0 ? (
        <p className="muted">Noch keine komplette Session gesehen.</p>
      ) : (
        <ShowMore height={640} label="Sessions">
        <ul className="sessions">
          {phases.slice(0, 40).map((s) => {
            const with_ = s.kind === "server" ? companionsOf(id, s.start, s.end, allSessions, now) : [];
            const shown = with_.slice(0, 8);
            const extra =
              s.kind !== "server"
                ? [s.peak ? `Peak ${num(s.peak)} Zuschauer` : null, s.overlap > 0 ? `davon ${duration(s.overlap)} auf dem Server` : "nicht auf dem Server"].filter(Boolean).join(" · ")
                : s.overlap > 0
                  ? `davon ${duration(s.overlap)} live`
                  : null;
            return (
              <li key={`${s.kind}${s.start}`} className={`sessions__${s.kind}`}>
                <span>
                  {s.kind === "youtube" ? (
                    <a className="sessions__kind tag" data-tone="youtube" href={`https://www.youtube.com/watch?v=${encodeURIComponent(s.videoId ?? "")}`} target="_blank" rel="noopener" title="Livestream auf YouTube ansehen">
                      YouTube-Live
                    </a>
                  ) : (
                    <span className="sessions__kind tag" data-tone={s.kind === "stream" ? METRIC_TONE.liveCount : METRIC_TONE.onlineCount}>
                      {s.kind === "stream" ? "Stream" : "Server"}
                    </span>
                  )}{" "}
                  {dateTime(s.start)}
                  {s.end ? ` – ${dateTime(s.end).split(", ").pop()}` : " – jetzt"}
                  {extra && <span className="muted session-with">{extra}</span>}
                  {with_.length > 0 && (
                    <span className="muted session-with session-with--heads">
                      mit
                      {shown.map((w) => (
                        <Head key={w.player} id={w.player} uuid={state.players[w.player]?.uuid} name={`${nameOf(w.player)} · ${duration(w.seconds)}`} size={20} src={32} />
                      ))}
                      {with_.length > shown.length ? ` +${with_.length - shown.length}` : ""}
                    </span>
                  )}
                </span>
                <span className="num">{duration(s.seconds)}</span>
              </li>
            );
          })}
        </ul>
        </ShowMore>
      )}
    </div>
  );
}

async function ChatSection({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const [{ id, state, events, now, p }, { scope, keep }] = await Promise.all([ctxFor(params), scopeFrom(searchParams)]);
  if (!p) return null;
  // CraftAttack: Nachrichten und geteilte Chats nur aus Streams, in denen der Streamer auf dem Server war (lib/craftScope.ts)
  const inCa = scope === "ca" ? await craftFilter(events, state, now) : null;
  const [chat, allShared] = await Promise.all([
    getPlayerTwitchChat(id, 20, inCa ? (m) => inCa({ id: "", at: m.at, type: "chat", where: "twitch", player: m.senderId, meta: { channelId: m.channelId } }) : undefined),
    getPlayerSharedChatSessions(id, inCa ? 100 : 20),
  ]);
  const sharedSessions = inCa
    ? allShared.filter((s) => inCa({ id: "", at: s.startedAt, type: "shared_chat_start", where: "twitch", meta: { sharedChatPlayers: s.participants.join(",") } })).slice(0, 20)
    : allShared;
  const chatVods = chatVodLinks(events);
  return (
    <>
    {(chat.sentTotal > 0 || chat.receivedTotal > 0 || sharedSessions.length > 0) && (
      <section className="block block--tight" data-tone="paper" aria-labelledby="chat-h">
        <div className="wrap">
          <Fold
            id="profil.chat"
            titleId="chat-h"
            aside={<ScopeToggle path={`/spieler/${encodeURIComponent(id)}`} scope={scope} keep={keep} hash="chat-h" />}
            title={
              <>
                Chat <Explain>Nachrichten zwischen {p.name} und anderen Spielern in Twitch-Chats.</Explain>
              </>
            }
          >
          {sharedSessions.length > 0 && (
            <div className="box chatbox sharedbox" data-tone="white">
              <div className="chatbox__head">
                <p className="eyebrow">
                  Geteilter Chat · Stream Together <span className="num">({num(sharedSessions.length)})</span>
                </p>
              </div>
              <ShowMore height={260} label="Sessions">
                <SharedChatList sessions={sharedSessions} self={id} players={state.players} now={now} />
              </ShowMore>
            </div>
          )}
          {(chat.sentTotal > 0 || chat.receivedTotal > 0) && (
            <div className="chatpair">
              <div className="box chatbox" data-tone="white">
                <div className="chatbox__head">
                  <p className="eyebrow">
                    Schreibt bei anderen <span className="num">({num(chat.sentTotal)})</span>
                  </p>
                  <ChatPartners partners={chat.writesIn} label={`In wessen Chat ${p.name} schreibt`} />
                </div>
                <div className="chatbox__scroll">
                  <ChatFeed
                    messages={chat.sent}
                    uuidOf={(pid) => state.players[pid]?.uuid}
                    nameOf={(pid) => state.players[pid]?.name ?? pid}
                    now={now}
                    empty={`${p.name} hat noch in keinem Spieler-Chat geschrieben.`}
                    vodOf={(mid) => chatVods.get(mid)}
                    label={`Nachrichten von ${p.name}`}
                  />
                </div>
              </div>
              <div className="box chatbox" data-tone="white">
                <div className="chatbox__head">
                  <p className="eyebrow">
                    Im eigenen Chat <span className="num">({num(chat.receivedTotal)})</span>
                  </p>
                  <ChatPartners partners={chat.visitors} label={`Wer im Chat von ${p.name} schreibt`} />
                </div>
                <div className="chatbox__scroll">
                  <ChatFeed
                    messages={chat.received}
                    uuidOf={(pid) => state.players[pid]?.uuid}
                    nameOf={(pid) => state.players[pid]?.name ?? pid}
                    now={now}
                    empty={`Im Chat von ${p.name} hat noch kein Spieler geschrieben.`}
                    vodOf={(mid) => chatVods.get(mid)}
                    label={`Nachrichten im Chat von ${p.name}`}
                  />
                </div>
              </div>
            </div>
          )}
          </Fold>
        </div>
      </section>
    )}
    </>
  );
}

/**
 * Auszug aus „Community“: wer diesem Spieler im Netz am nächsten ist und in welcher Gruppe er ist (Standard-Gewichte,
 * ganze Staffel). Ausführlich auf /naehe und /gruppen.
 */
async function NetworkSection({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const [{ id }, { scope, keep }] = await Promise.all([ctxFor(params), scopeFrom(searchParams)]);
  const { nodes, edges, out, analysis } = await getNetworkSummary(scope);
  if (!edges.some((e) => e.a === id || e.b === id))
    return (
      <EmptySection
        title="Verbindungen"
        text={scope === "ca" ? "Noch keine Raids, geteilten Chats, Voicechat oder Chat-Nachrichten mit anderen Spielern, während einer der beiden auf CraftAttack war." : "Noch keine Raids, geteilten Chats, Voicechat oder Chat-Nachrichten mit anderen Spielern."}
      />
    );
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const name = (x: string) => byId.get(x)?.name ?? x;
  const near = [...distancesFrom(id, out, "von").values()].filter((r) => r.id !== id).sort((a, b) => a.dist - b.dist).slice(0, 10);
  const g = analysis.groups[analysis.groupOf.get(id) ?? -1];
  const me = g?.members.find((m) => m.id === id);
  const members = g ? [...g.members].sort((a, b) => b.rank - a.rank) : [];
  return (
    <section className="block block--tight" data-tone="paper" aria-labelledby="net-h">
      <div className="wrap">
        <Fold
          id="profil.netz"
          titleId="net-h"
          title="Verbindungen"
          aside={
            <>
            <ScopeToggle path={`/spieler/${encodeURIComponent(id)}`} scope={scope} keep={keep} hash="net-h" />
            <Link className="btn btn--small" data-tone="white" href={`/verbindungen?ansicht=distanz&spieler=${encodeURIComponent(id)}${scope === "alles" ? "&ca=alle" : ""}`}>
              Ringe ansehen
            </Link>
            </>
          }
        >
          <div className="pnet">
            <div className="box" data-tone="white">
              <h3 className="eyebrow">
                Am nächsten{" "}
                <Explain>Über den kürzesten Weg im Netz aus Raids, geteiltem Chat, Voicechat, Namen im Titel und Chat-Nachrichten, in Richtung der anderen.</Explain>
              </h3>
              <ol className="pnet__near">
                {near.map((r) => (
                  <li key={r.id}>
                    <Link href={`/spieler/${encodeURIComponent(r.id)}`}>
                      <Head id={r.id} uuid={byId.get(r.id)?.uuid} name={name(r.id)} size={22} src={32} decorative /> <span>{name(r.id)}</span>
                    </Link>
                    <span className="muted num">{Math.round(closeness(r.dist) * 100)} %</span>
                    <Link className="pnet__cmp" href={compareHref(id, r.id)} title={`Mit ${name(r.id)} vergleichen`} aria-label={`Mit ${name(r.id)} vergleichen`}>
                      ⇄
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
            {g && me && (
              <div className="box pnet__group" data-tone="white" style={{ "--grp": `var(${g.color})` } as React.CSSProperties}>
                <h3 className="eyebrow">Gruppe</h3>
                <p className="t-3">
                  <Link href={`/verbindungen?gruppen=1&spieler=${encodeURIComponent(id)}`}>Gruppe um {name(g.leader)}</Link>
                </p>
                <p className="muted">
                  {ROLE_LABEL[me.role]} · {num(g.members.length)} Mitglieder · {Math.round(me.belonging * 100)} % der Verbindungen in der Gruppe
                </p>
                <ul className="pnet__heads">
                  {members.slice(0, 24).map((m) => (
                    <li key={m.id}>
                      <Link href={`/spieler/${encodeURIComponent(m.id)}`} title={`${name(m.id)} · ${ROLE_LABEL[m.role]}`} data-role={m.role}>
                        <Head id={m.id} uuid={byId.get(m.id)?.uuid} name={name(m.id)} size={28} src={32} decorative />
                      </Link>
                    </li>
                  ))}
                  {members.length > 24 && <li className="muted">+{num(members.length - 24)}</li>}
                </ul>
              </div>
            )}
          </div>
        </Fold>
      </div>
    </section>
  );
}

/** Abschnitt ohne Inhalt: Überschrift bleibt (statt dass der Platzhalter verschwindet und die Seite springt) */
/** Hinweis unter einer Quellen-Kopfzeile, wenn es für die Quelle nichts gibt */
function BandNote({ text }: { text: string }) {
  return (
    <section className="block block--tight" data-tone="paper">
      <div className="wrap">
        <p className="muted">{text}</p>
      </div>
    </section>
  );
}

function EmptySection({ title, text }: { title: string; text: string }) {
  return (
    <section className="block block--tight" data-tone="paper">
      <div className="wrap">
        <div className="section-head">
          <h2 className="t-2">{title}</h2>
          <p className="muted">{text}</p>
        </div>
      </div>
    </section>
  );
}

/** Fortschritte (Advancements) wie im Spiel, mit Vermutungen für das, was vor dem Tracker passierte */
async function AdvancementsSection({ params }: { params: Params }) {
  const { id, state } = await ctxFor(params);
  const board = await getAdvancementBoard(id, state.players);
  if (!Object.keys(board.mine).length) return <EmptySection title="Fortschritte" text="Noch keine Fortschritte gemeldet." />;
  return (
    <section className="block block--tight" data-tone="paper" aria-labelledby="fortschritte-h">
      <div className="wrap">
        <Fold
          id="profil.fortschritte"
          titleId="fortschritte-h"
          title={
            <>
              Fortschritte <Explain label="Woher die Fortschritte kommen">
              Gemeldet: Der Feed von craftattack.one hat den Fortschritt angezeigt (seit dem 10. Oktober, und nur, was der Tracker mitbekam; vieles davor
              fehlt). Aus Streams gelesen (lila „C“): fehlt im Feed, stand aber im Ingame-Chat von mindestens zwei Stream-Aufnahmen, meist vom 10. bis 18.
              Oktober. Vermutet (gestrichelt): Ein späterer Fortschritt setzt ihn voraus, oder die Statistik zeigt es (z. B. Diamanten abgebaut,
              Netherrack abgebaut, Totem benutzt). Prozent: Anteil aller Spieler mit diesem Fortschritt, gemeldet, gelesen oder vermutet.
            </Explain>
            </>
          }
        >
          <AdvancementBoard mine={board.mine} others={board.others} players={board.players} eventBase={EVENT_DETAIL_BASE ?? undefined} />
        </Fold>
      </div>
    </section>
  );
}

/** Voicechat (Simple Voice Chat) aus dem VOD-Scan: Zeit in Gruppen, Sitzungen, mit wem (lib/voiceChat.ts) */
async function VoiceSection({ params }: { params: Params }) {
  const { id, p, state } = await ctxFor(params);
  if (!p) return null;
  const v = await getVoiceProfile(id);
  if (!v) return null;
  const nameOf = (x: string) => state.players[x]?.name ?? x;
  const tiles: { label: string; value: string; sub: string | null }[] = [
    { label: "Zeit im Voicechat", value: duration(Math.round(v.hours * 3600)), sub: `in einer Gruppe mit mindestens einem weiteren Spieler${v.days ? ` · an ${num(v.days)} Tagen` : ""}` },
    { label: "Sitzungen", value: num(v.sessions), sub: v.longest ? `längste ${duration(v.longest.seconds)} am ${shortDate(v.longest.at)}` : "ab 10 Minuten" },
    { label: "Mitspieler", value: num(v.partners.filter(([, s]) => s >= 600).length), sub: "ab 10 Minuten zusammen" },
    { label: "Spricht", value: v.talk == null ? "–" : `${v.talk} %`, sub: v.deaf ? `der Zeit in Gruppen · hört ${v.deaf} % nicht zu` : "der Zeit in Gruppen" },
  ];
  return (
    <section className="block block--tight" data-tone="paper" aria-labelledby="voice-h">
      <div className="wrap">
        <Fold
          id="profil.voicechat"
          titleId="voice-h"
          title="Voicechat"
          aside={
            <>
              <Link className="btn btn--small" data-tone="white" href={`/ereignisse?g=voice&spieler=${encodeURIComponent(id)}`}>
                Alle Sitzungen
              </Link>{" "}
              <Link className="btn btn--small" data-tone="white" href={`/zeitstrahl?ansicht=voicechat&spieler=${encodeURIComponent(id)}`}>
                Zeitstrahl
              </Link>{" "}
              <Link className="btn btn--small" data-tone="white" href="/voicechat">
                Voicechat-Übersicht
              </Link>
            </>
          }
        >
          <p className="muted" style={{ marginBottom: 16 }}>
            Wer mit {p.name} in einer Gruppe von Simple Voice Chat war, gelesen aus der Gruppenliste in Stream-Aufnahmen. Zu sehen ist nur, was ein gescannter
            Streamer im Bild hatte – die echte Zeit ist eher länger.
          </p>
          <dl className="grid st-figs st-figs--auto">
            {tiles.map((t) => (
              <div key={t.label} className="box st-fig" data-tone={t.label === "Zeit im Voicechat" ? "amethyst" : "white"}>
                <dt>
                  {t.label}
                  {t.sub && (
                    <span className="muted" style={{ display: "block", fontFamily: "var(--font-body)", textTransform: "none", letterSpacing: 0, fontWeight: 400, fontSize: ".8rem", marginTop: 4 }}>
                      {t.sub}
                    </span>
                  )}
                </dt>
                <dd>
                  <FigValue>{t.value}</FigValue>
                </dd>
              </div>
            ))}
          </dl>
          {v.partners.length > 0 && (
            <section className="box st-board st-board--plain" data-tone="white" aria-labelledby="voice-with" style={{ marginTop: 24 }}>
              <header className="pbox__head">
                <h3 className="eyebrow" id="voice-with">
                  Meist im Voicechat mit
                </h3>
                <p className="muted">⇄ vergleicht beide</p>
              </header>
              <ol className="st-board__list">
                {v.partners.slice(0, 10).map(([o, s], i) => (
                  <li key={o} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Link className="st-board__row" style={{ flex: 1 }} href={`/spieler/${encodeURIComponent(o)}`} title={`${nameOf(o)}: ${duration(s)} in derselben Gruppe`}>
                      <span className="st-board__rank num">{i + 1}</span>
                      <Head id={o} uuid={state.players[o]?.uuid} name={nameOf(o)} decorative />
                      <span className="st-board__name">{nameOf(o)}</span>
                      <span className="st-board__val num">{duration(s)}</span>
                    </Link>
                    <Link href={compareHref(id, o)} title={`${p.name} und ${nameOf(o)} vergleichen`} aria-label={`${p.name} und ${nameOf(o)} vergleichen`}>
                      ⇄
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          )}
          <HowLink section="voicechat" />
        </Fold>
      </div>
    </section>
  );
}

const YT_FORMAT: Record<YoutubeFormat, string> = { video: "Video", short: "Short", livestream: "Livestream" };
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "numeric" });

/** YouTube-Uploads zu CraftAttack 14 (lib/youtube.ts, offizielle YouTube Data API), nach Format getrennt */
async function YoutubeSection({ params }: { params: Params }) {
  const { id, p } = await ctxFor(params);
  const yt = await getYoutubeStats(id);
  if (!p) return null;
  if (!yt) return <BandNote text={`Von ${p.name} sind keine Uploads zu CraftAttack 14 auf einem selbst verlinkten YouTube-Kanal bekannt.`} />;
  const share = yt.uploadsSeason > 0 ? Math.round((yt.ca14Season / yt.uploadsSeason) * 100) : null;
  const tiles: { label: string; value: number; sub: string | null }[] = [
    { label: "Videos", value: yt.formats.video.n, sub: `${num(yt.formats.video.views)} Aufrufe` },
    { label: "Shorts", value: yt.formats.short.n, sub: `${num(yt.formats.short.views)} Aufrufe` },
    {
      label: "Livestreams",
      value: yt.formats.livestream.n,
      sub: yt.formats.livestream.n
        ? `${duration(yt.liveSeconds)} live${yt.liveOnlySeconds ? `, davon ${duration(yt.liveOnlySeconds)} nur auf YouTube (${num(yt.youtubeOnlyStreams)}×)` : ""} · ${num(yt.formats.livestream.views)} Aufrufe`
        : "Keine auf YouTube",
    },
    { label: "Aufrufe", value: yt.views, sub: `${num(yt.likes)} Likes · ${num(yt.comments)} Kommentare` },
  ];
  return (
    <section className="block block--tight" data-tone="paper" aria-labelledby="youtube-h">
      <div className="wrap">
        <Fold
          id="profil.youtube"
          titleId="youtube-h"
          title="CraftAttack-Uploads"
          aside={
            <Link className="btn btn--small" data-tone="white" href={`/ereignisse?g=youtube&spieler=${encodeURIComponent(id)}`}>
              Alle Uploads
            </Link>
          }
        >
          <p className="muted" style={{ marginBottom: 16 }}>
            {num(yt.uploads)} Uploads zu CraftAttack 14 auf{" "}
            {yt.channels.map((c, i) => (
              <span key={c.id}>
                {i > 0 ? (i === yt.channels.length - 1 ? " und " : ", ") : ""}
                <a href={`https://www.youtube.com/channel/${c.id}`} target="_blank" rel="noopener">
                  {c.title}
                </a>
                {c.subs !== null ? ` (${num(c.subs)} Abos)` : ""}
              </span>
            ))}
            {yt.first && yt.last ? ` · erster am ${shortDate(yt.first)}, letzter am ${shortDate(yt.last)}` : ""}
            {share !== null ? ` · ${share} % aller Uploads seit Staffelbeginn drehen sich um CraftAttack` : ""}
          </p>
          <dl className="grid st-figs st-figs--auto">
            {tiles.map((t) => (
              <div key={t.label} className="box st-fig" data-tone={t.label === "Aufrufe" ? "youtube" : "white"}>
                <dt>
                  {t.label}
                  {t.sub && (
                    <span className="muted" style={{ display: "block", fontFamily: "var(--font-body)", textTransform: "none", letterSpacing: 0, fontWeight: 400, fontSize: ".8rem", marginTop: 4 }}>
                      {t.sub}
                    </span>
                  )}
                </dt>
                <dd>
                  <FigValue>{num(t.value)}</FigValue>
                </dd>
              </div>
            ))}
          </dl>
          {yt.top.length > 0 && (
            <>
              <h3 className="t-3" style={{ marginTop: 24 }}>
                Meistgesehen
              </h3>
              <ol className="yt-top">
                {yt.top.map((v) => (
                  <li key={v.id}>
                    <a href={v.format === "short" ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noopener">
                      {v.title}
                    </a>
                    <span className="muted">
                      {" "}
                      · {YT_FORMAT[v.format]} · {num(v.views)} Aufrufe · {shortDate(v.at)}
                      {yt.channels.length > 1 ? ` · ${v.channel}` : ""}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </Fold>
      </div>
    </section>
  );
}

/** Beliebteste Clips des Spielers über die ganze Staffel, dazu die besten der letzten 24 Stunden */
async function ClipsSection({ params }: { params: Params }) {
  const { id } = await ctxFor(params);
  const [season, recent] = await Promise.all([getTopClips({ player: id, limit: 6 }), getTopClips({ player: id, hours: 24, limit: 3 })]);
  if (!season.length) return null;
  const fresh = recent.filter((c) => !season.some((s) => s.id === c.id));
  return (
    <section className="block block--tight" data-tone="paper" aria-labelledby="clips-h">
      <div className="wrap">
        <Fold
          id="profil.clips"
          titleId="clips-h"
          title="Beliebteste Clips"
          aside={
            <Link className="btn btn--small" data-tone="white" href={`/ereignisse?t=clip&spieler=${encodeURIComponent(id)}`}>
              Alle Clips
            </Link>
          }
        >
        <ClipGrid clips={season} showPlayer={false} />
        {fresh.length > 0 && (
          <>
            <h3 className="t-3" style={{ marginTop: 24 }}>
              Neu in den letzten 24 Stunden
            </h3>
            <ClipGrid clips={fresh} showPlayer={false} />
          </>
        )}
        </Fold>
      </div>
    </section>
  );
}
