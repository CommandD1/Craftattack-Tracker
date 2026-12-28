import "server-only";
import { getState } from "../core/store";
import { playedDays } from "./groupActivityData";
import { getDailyNetwork } from "./connections";
import { DEFAULT_WEIGHTS, weigh } from "./connectionWeights";
import { sumDays } from "./dailyNetwork";
import { getDailyTotals } from "./dailyTotals";
import { EXTRA_STAT_KEYS } from "../players/playerStats";
import { getRhythms } from "../players/rhythm";
import type { PrefixStyle } from "../players/prefixHistory";

/**
 * Auswertung einer Gruppe von Spielern (Clan oder feste Gruppe) im Vergleich mit anderen: Werte aller Mitglieder
 * zusammengezählt, je Kopf oder je Spielstunde. Es zählen durchgehend die heutigen Mitglieder, auch für die Zeit, bevor sie
 * dazukamen; sonst spränge die Kurve bei jedem Wechsel.
 */
export interface TeamInput {
  key: string;
  label: string;
  href: string;
  members: string[];
  /** Clan: Präfix wie im Spiel */
  style?: PrefixStyle;
}

export interface TeamRow extends Omit<TeamInput, "members"> {
  size: number;
  /** Je Kennzahl (BOARD_ORDER) die Summe der Mitglieder am Ende jedes Tages */
  sums: number[][];
  /** Summen der Zusatzwerte (EXTRA_STAT_KEYS) */
  extra: number[];
}

export interface TeamMember {
  id: string;
  name: string;
  uuid: string;
  /** Heutiger Stand je Kennzahl */
  now: number[];
  /** Je Kennzahl der Stand an den Tagen `steps` */
  line: number[][];
}

export interface TeamBoardData {
  /** JJJJ-MM-TT */
  days: string[];
  /** Je Kennzahl der erste Tag mit Werten aller Spieler */
  from: number[];
  teams: TeamRow[];
  /** Index der ausgewerteten Gruppe in `teams` */
  own: number;
  members: TeamMember[];
  steps: number[];
  /** Wohin die Verbindungen der Mitglieder gehen, Anteile zusammen 1 (null = keine Verbindungen) */
  links: { inside: number; to: { team: number; share: number }[]; rest: number } | null;
  /** Je Tag, wie viele Mitglieder auf dem Server waren */
  online: number[];
  /** Anteil der Spielzeit je Stunde: Mitglieder und alle Spieler */
  hours: { own: number[]; all: number[] };
}

const STEP = 3;
const share = (list: number[]) => {
  const sum = list.reduce((a, b) => a + b, 0) || 1;
  return list.map((v) => Math.round((v / sum) * 1000) / 1000);
};

export async function getTeamBoard(input: TeamInput[], ownKey: string): Promise<TeamBoardData | null> {
  const [state, totals, { daily }, rhythms, played] = await Promise.all([getState(), getDailyTotals(), getDailyNetwork("einer"), getRhythms(), playedDays()]);
  const { days, of, from } = totals;
  const teams = input.map((t) => ({ ...t, members: t.members.filter((id) => state.players[id] && of.has(id)) })).filter((t) => t.members.length);
  const own = teams.findIndex((t) => t.key === ownKey);
  if (own < 0 || !days.length) return null;
  const mine = teams[own].members;

  const teamOf = new Map(teams.flatMap((t, i) => t.members.map((id) => [id, i] as const)));
  // Eigene Mitglieder gehen vor, falls jemand in zwei Gruppen steht
  for (const id of mine) teamOf.set(id, own);
  const to = new Map<number, number>();
  for (const e of sumDays(daily, 0, daily.days.length - 1)) {
    // Regal und Clantag sagen nichts über gemeinsame Zeit; der Clantag wäre hier ein Zirkelschluss
    const w = weigh(e, { ...DEFAULT_WEIGHTS, shelf: 0, clan: 0 }).weight;
    if (w <= 0) continue;
    for (const [a, b] of [
      [e.a, e.b],
      [e.b, e.a],
    ])
      if (teamOf.get(a) === own) to.set(teamOf.get(b) ?? -1, (to.get(teamOf.get(b) ?? -1) ?? 0) + w);
  }
  const all = [...to.values()].reduce((a, b) => a + b, 0);

  const steps = days.flatMap((_, i) => ((days.length - 1 - i) % STEP === 0 ? [i] : []));
  const hours = (ids: Iterable<string>) => {
    const sum = Array<number>(24).fill(0);
    for (const id of ids) rhythms.get(id)?.hours.forEach((v, h) => (sum[h] += v));
    return share(sum);
  };

  return {
    days,
    from,
    own,
    teams: teams.map(({ members, ...t }) => ({
      ...t,
      size: members.length,
      sums: of.get(members[0])!.map((_, k) => days.map((__, d) => Math.round(members.reduce((s, id) => s + of.get(id)![k][d], 0)))),
      extra: EXTRA_STAT_KEYS.map((k) => Math.round(members.reduce((s, id) => s + (Number(state.players[id].detail?.stats[k]) || 0), 0))),
    })),
    members: mine.map((id) => {
      const p = state.players[id];
      const lines = of.get(id)!;
      return { id, name: p.name, uuid: p.uuid, now: lines.map((l) => Math.round(l[days.length - 1])), line: lines.map((l) => steps.map((d) => Math.round(l[d]))) };
    }),
    steps,
    links: all
      ? {
          inside: (to.get(own) ?? 0) / all,
          to: [...to]
            .filter(([t]) => t >= 0 && t !== own)
            .map(([team, w]) => ({ team, share: w / all }))
            .sort((a, b) => b.share - a.share)
            .slice(0, 6),
          rest: (to.get(-1) ?? 0) / all,
        }
      : null,
    online: days.map((d) => mine.filter((id) => played.get(id)?.has(d)).length),
    hours: { own: hours(mine), all: hours(rhythms.keys()) },
  };
}
