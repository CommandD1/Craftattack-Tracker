import { Section } from "@/components/Section";
import { Fold } from "@/components/Fold";
import { Explain } from "@/components/Explain";
import { EVENT_DETAIL_BASE } from "@/lib/events/events";
import { getAllSessions } from "@/lib/players/sessions";
import { getPlayerHistory, getPlayerTopHistory } from "@/lib/players/playerHistory";
import { PlayerInsights } from "@/app/spieler/[id]/PlayerInsights";
import { getPlayerAfkSpans } from "@/lib/players/afk";
import { getPlayerRates } from "@/lib/players/playerRates";
import { getRankHistory } from "@/lib/stats/rankHistory";
import { PlayerActivity } from "@/app/spieler/[id]/PlayerActivity";
import { getRhythms } from "@/lib/players/rhythm";
import { PlayerDetails } from "@/app/spieler/[id]/PlayerDetails";
import { playtimeOf } from "@/lib/players/playtime";
import { TOP_CATEGORIES, itemRanking, restRanking } from "@/lib/stats/leaderboards";
import type { TopPlaces } from "@/app/spieler/[id]/PlayerDetails";
import { activeDays, dailyHighlights } from "@/lib/events/highlights";
import { DayHighlights } from "@/app/spieler/[id]/DayHighlights";
import { getAdvancementBoard } from "@/lib/players/playerAdvancements";
import { AdvancementBoard } from "@/components/AdvancementBoard";
import { EmptySection, type Params, ctxFor, getCtx, getMine } from "./context";

/** Abschnitte mit Daten vom Server */

export async function InsightsSection({ params }: { params: Params }) {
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

export async function ActivitySection({ params }: { params: Params }) {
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
export async function HighlightsSection({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const [{ id, state, events, now, p }, sp] = await Promise.all([ctxFor(params), searchParams]);
  if (!p) return null;
  const days = activeDays(events, id);
  if (days.length === 0) return null;
  const wanted = typeof sp.tag === "string" ? sp.tag : null;
  const day = wanted && days.includes(wanted) ? wanted : days[0];
  const { highlights, summary } = dailyHighlights(events, id, day);
  return <DayHighlights id={id} name={p.name} day={day} days={days} highlights={highlights} summary={summary} players={state.players} now={now} />;
}

export async function DetailsSection({ params }: { params: Params }) {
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

/** Fortschritte (Advancements) wie im Spiel, mit Vermutungen für das, was vor dem Tracker passierte */
export async function AdvancementsSection({ params }: { params: Params }) {
  const { id, state } = await ctxFor(params);
  const board = await getAdvancementBoard(id, state.players);
  if (!Object.keys(board.mine).length) return <EmptySection title="Fortschritte" text="Noch keine Fortschritte gemeldet." />;
  return (
    <Section labelledBy="fortschritte-h" tone="paper" tight>
      <Fold
        id="profil.fortschritte"
        titleId="fortschritte-h"
        title={
          <>
            Fortschritte <Explain label="Woher die Fortschritte kommen">
            Gemeldet: Der Feed von craftattack.one hat den Fortschritt angezeigt (seit dem 10. Oktober, und nur, was der Tracker mitbekam; vieles davor
            fehlt). Aus Streams gelesen (lila „C“): fehlt im Feed, stand aber im Ingame-Chat von mindestens zwei Stream-Aufnahmen, meist vom 10. bis 18.
            Oktober. Vermutet (gestrichelt): Ein späterer Fortschritt setzt ihn voraus, oder die Statistik zeigt es (z. B. Diamanten abgebaut,
            Netherrack abgebaut, Totem benutzt), nur für die ersten Tage bis 18. Oktober, als der Feed Lücken hatte. Prozent: Anteil aller Spieler mit diesem Fortschritt, gemeldet, gelesen oder vermutet.
          </Explain>
          </>
        }
      >
        <AdvancementBoard mine={board.mine} others={board.others} players={board.players} eventBase={EVENT_DETAIL_BASE ?? undefined} />
      </Fold>
    </Section>
  );
}
