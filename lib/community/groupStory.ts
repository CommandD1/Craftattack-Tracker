/**
 * Was in den Gruppen passiert ist (/verbindungen/entwicklung): wer wann zu welcher Gruppe gehörte, wer sie verließ oder
 * eine neue fand, welche Gruppen sich fanden und trennten, wer Kern und wer Springer ist. Reine Rechnung auf den festen
 * Gruppen aus groupActivity.ts.
 *
 * Zugehörigkeit je Tag: Anteil der Kontakte mit einer Gruppe, abzüglich dessen, was bei ihrer Größe zu erwarten wäre
 * (Modularität; ohne das schlucken große Gruppen die kleinen). Ein Wechsel kostet `penalty` volle Tage, ein einzelner
 * Abend woanders ist also keiner. Gesucht wird je Spieler der beste Verlauf über die ganze Staffel (Viterbi), die Spieler
 * nacheinander, bis sich nichts mehr ändert. Einzelne Wechsel hängen an den Einstellungen, deshalb stimmen neun ab.
 */

/** Kontakte eines Kalendertages: [a, b, Punkte] */
export type DayContacts = [string, string, number][];
/** Je Spieler und Kalendertag seine Kontakte */
type Near = Map<string, [string, number][][]>;

const PENALTIES = [1.5, 2, 2.5];
const GAMMAS = [1, 1.2, 1.5];
/** Kleiner Vorteil der festen Gruppe je Tag, damit Gleichstände nicht zufällig ausgehen */
const HOME = 0.1;
/** Kürzere Aufenthalte (Tage mit Kontakt) sind ein Besuch, kein Wechsel */
const MIN_STAY = 4;

export interface Stay {
  /** Gruppe, -1 = keine */
  group: number;
  /** Kalendertage des ersten und letzten Kontakts */
  from: number;
  to: number;
  /** Tage mit Kontakt */
  days: number;
}

/** Je Spieler und Kalendertag die Gruppe (-1 = keine) nach einer Einstellung */
function assign(players: string[], near: Near, home: Map<string, number>, groups: number, days: number, penalty: number, gamma: number): Map<string, Int8Array> {
  const none = groups;
  const at = new Map(players.map((p) => [p, new Int8Array(days).fill(home.get(p) ?? none)]));
  const degree = new Map(players.map((p) => [p, near.get(p)!.map((l) => l.reduce((s, [, w]) => s + w, 0))]));
  const total = Array.from({ length: days }, (_, d) => players.reduce((s, p) => s + degree.get(p)![d], 0));
  const size = Array.from({ length: days }, () => new Float64Array(groups + 1));
  const count = (p: string, sign: number) => degree.get(p)!.forEach((k, d) => (size[d][at.get(p)![d]] += sign * k));
  for (const p of players) count(p, 1);
  for (let round = 0; round < 20; round++) {
    let changed = false;
    for (const p of players) {
      count(p, -1);
      const k = degree.get(p)!;
      let score = new Float64Array(groups + 1);
      const from: Int8Array[] = [];
      near.get(p)!.forEach((list, d) => {
        const gain = new Float64Array(groups + 1);
        if (list.length) {
          for (const [q, w] of list) gain[at.get(q)![d]] += w / k[d];
          for (let g = 0; g < groups; g++) gain[g] -= (gamma * size[d][g]) / total[d];
          gain[none] = 0;
          const h = home.get(p);
          if (h != null) gain[h] += HOME;
        }
        const best = score.indexOf(Math.max(...score));
        const next = new Float64Array(groups + 1);
        const back = new Int8Array(groups + 1);
        for (let g = 0; g <= groups; g++) {
          const move = score[best] - penalty > score[g];
          back[g] = move ? best : g;
          next[g] = (move ? score[best] - penalty : score[g]) + gain[g];
        }
        from.push(back);
        score = next;
      });
      const path = new Int8Array(days);
      let g = score.indexOf(Math.max(...score));
      for (let d = days - 1; d >= 0; d--) {
        path[d] = g;
        g = from[d][g];
      }
      const old = at.get(p)!;
      if (path.some((x, d) => x !== old[d] && k[d] > 0)) changed = true;
      at.set(p, path);
      count(p, 1);
    }
    if (!changed) break;
  }
  return at;
}

/** Aufenthalte aus der Mehrheit der neun Einstellungen; zu kurze gehen im Nachbarn auf */
function staysOf(votes: Int8Array[], near: [string, number][][], none: number): Stay[] {
  let stays: Stay[] = [];
  const add = (list: Stay[], s: Stay) => {
    const l = list.at(-1);
    if (l?.group === s.group) {
      l.to = s.to;
      l.days += s.days;
    } else list.push({ ...s });
  };
  near.forEach((list, d) => {
    if (!list.length) return;
    const n = new Map<number, number>();
    for (const v of votes) n.set(v[d], (n.get(v[d]) ?? 0) + 1);
    const [g] = [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    add(stays, { group: g === none ? -1 : g, from: d, to: d, days: 1 });
  });
  while (stays.length > 1) {
    const i = stays.reduce((m, s, j) => (s.days < stays[m].days ? j : m), 0);
    if (stays[i].days >= MIN_STAY) break;
    const a = stays[i - 1];
    const b = stays[i + 1];
    stays[i].group = (!b || (a && a.days >= b.days) ? a : b).group;
    const merged: Stay[] = [];
    for (const s of stays) add(merged, s);
    stays = merged;
  }
  return stays;
}

function nearOf(contacts: DayContacts[]): Near {
  const near: Near = new Map();
  const of = (p: string) => near.get(p) ?? near.set(p, contacts.map(() => [])).get(p)!;
  contacts.forEach((list, d) => {
    for (const [a, b, w] of list) {
      of(a)[d].push([b, w]);
      of(b)[d].push([a, w]);
    }
  });
  return near;
}

/**
 * - `kern`: die meisten Kontakte in der eigenen Gruppe
 * - `springer`: überwiegend mit anderen Gruppen unterwegs
 */
export type StoryRole = "kern" | "mitglied" | "springer";

export interface PlayerStory {
  id: string;
  stays: Stay[];
  /** Rolle nach den letzten Kontakttagen */
  role: StoryRole;
  /** Anteil der Kontakte je Gruppe über die Staffel, größter zuerst; die eigene Gruppe ist die an dem Tag */
  mix: { group: number; share: number }[];
  /** Anteil der Kontakte in der eigenen Gruppe: Staffel, erste und letzte ROLE_DAYS Kontakttage (null = zu wenige) */
  own: number;
  early: number | null;
  late: number | null;
  /** Tage mit Kontakt: Tag, Gruppe mit den meisten Kontakten (-1 = keine), bis zu 4 stärkste Partner */
  days: [day: number, group: number, partners: string[]][];
}

export type StoryEvent =
  | { kind: "wechsel"; day: number; player: string; from: number; to: number }
  /** Noch auf dem Server, aber kein Kontakt mehr mit der Gruppe, obwohl sie weiter aktiv ist */
  | { kind: "verlassen"; day: number; player: string; from: number }
  /** Nicht mehr auf dem Server, die Gruppe machte weiter */
  | { kind: "weg"; day: number; player: string; from: number }
  | { kind: "neu"; day: number; player: string; to: number }
  | { kind: "kern" | "springer"; day: number; player: string; from: number; before: number; after: number }
  | { kind: "zusammen" | "getrennt"; day: number; from: number; to: number; until: number }
  | { kind: "entsteht" | "schlaeft"; day: number; from: number };

export interface GroupStory {
  players: PlayerStory[];
  /** Älteste zuerst */
  events: StoryEvent[];
}

/** Rolle aus den letzten so vielen Kontakttagen */
const ROLE_DAYS = 10;
/** Ab hier Kern bzw. Springer; zurück zum Mitglied erst jenseits von ROLE_BACK, damit die Rolle nicht flackert */
const CORE = 0.6;
const HOP = 0.3;
const ROLE_BACK = 0.45;
/** So viele Kontakttage muss eine neue Rolle halten */
const ROLE_HOLD = 5;
/** Ankunft oder Entstehung nach so vielen Tagen ist eine Nachricht, vorher war Staffelstart */
const SEASON_START = 14;
/** Wer noch an so vielen Tagen spielt, ohne die Gruppe zu treffen, hat sie verlassen */
const LEFT_DAYS = 5;
/** So viele Tage ohne Besuch: nicht mehr auf dem Server */
const AWAY = 14;
/** Zwei Gruppen sind zusammen, wenn über 7 Tage so viel der Kontakte der einen auf die andere entfällt */
const JOINED = 0.3;
const APART = 0.15;

/** `breathe`: zwischendurch andere Anfragen bedienen (die Rechnung dauert Sekunden) */
export async function computeStory(contacts: DayContacts[], home: Map<string, number>, groups: number, played: Map<string, number[]>, breathe: () => Promise<void>): Promise<GroupStory> {
  const days = contacts.length;
  const near = nearOf(contacts);
  const ids = [...near.keys()].sort();
  const runs: Map<string, Int8Array>[] = [];
  for (const p of PENALTIES)
    for (const g of GAMMAS) {
      runs.push(assign(ids, near, home, groups, days, p, g));
      await breathe();
    }
  const stays = new Map(ids.map((p) => [p, staysOf(runs.map((r) => r.get(p)!), near.get(p)!, groups)]));
  const groupAt = (id: string, d: number) => {
    const s = stays.get(id)!;
    return (s.findLast((x) => x.from <= d) ?? s[0]).group;
  };
  const events: StoryEvent[] = [];

  // Gruppen: Tage, an denen mindestens drei Mitglieder untereinander Kontakt hatten
  const inner: Set<string>[][] = Array.from({ length: groups }, () => Array.from({ length: days }, () => new Set<string>()));
  contacts.forEach((list, d) => {
    for (const [a, b] of list) {
      const g = groupAt(a, d);
      if (g >= 0 && g === groupAt(b, d)) inner[g][d].add(a).add(b);
    }
  });
  const active = inner.map((perDay) => perDay.flatMap((m, d) => (m.size >= 3 ? [d] : [])));
  active.forEach((list, from) => {
    if (!list.length) return;
    if (list[0] > SEASON_START) events.push({ kind: "entsteht", day: list[0], from });
    if (list.at(-1)! < days - 10) events.push({ kind: "schlaeft", day: list.at(-1)!, from });
  });

  const players = ids.map((id): PlayerStory => {
    const mine = stays.get(id)!;
    const perDay = near.get(id)!.flatMap((list, d) => {
      if (!list.length) return [];
      const by = new Map<number, number>();
      let sum = 0;
      for (const [q, w] of list) {
        const g = groupAt(q, d);
        by.set(g, (by.get(g) ?? 0) + w);
        sum += w;
      }
      const own = groupAt(id, d);
      const [top] = [...by].sort((a, b) => b[1] - a[1] || (a[0] === own ? -1 : 1))[0];
      return [{ d, own, top, shares: [...by].map(([g, w]) => [g, w / sum] as const), partners: [...list].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([q]) => q) }];
    });
    const ownShare = (x: (typeof perDay)[number]) => (x.own < 0 ? 0 : (x.shares.find(([g]) => g === x.own)?.[1] ?? 0));
    const mean = (list: number[]) => list.reduce((s, v) => s + v, 0) / (list.length || 1);
    const own = perDay.map(ownShare);
    const mix = new Map<number, number>();
    for (const x of perDay) for (const [g, s] of x.shares) mix.set(g, (mix.get(g) ?? 0) + s / perDay.length);

    // Aufenthalte: Wechsel, neu gefunden, verlassen
    mine.forEach((s, i) => {
      if (i > 0 && s.group >= 0 && mine[i - 1].group >= 0) events.push({ kind: "wechsel", day: s.from, player: id, from: mine[i - 1].group, to: s.group });
      else if (s.group >= 0 && s.days >= MIN_STAY && s.from > SEASON_START && (active[s.group][0] ?? days) < s.from - 7 && active[s.group].filter((d) => d >= s.from).length >= 3 && mean(perDay.flatMap((x, j) => (x.d >= s.from && x.d <= s.to ? [own[j]] : []))) >= HOP) events.push({ kind: "neu", day: s.from, player: id, to: s.group });
    });
    const last = mine.at(-1)!;
    const met = near.get(id)!.flatMap((list, d) => (d >= last.from && list.some(([q]) => groupAt(q, d) === last.group) ? [d] : []));
    const gone = met.at(-1);
    const seen = played.get(id)?.at(-1);
    if (last.group >= 0 && last.days >= MIN_STAY && seen != null && seen < days - AWAY && mean(own) >= HOP && active[last.group].filter((d) => d > seen + 3).length >= LEFT_DAYS) events.push({ kind: "weg", day: seen, player: id, from: last.group });
    else if (last.group >= 0 && last.days >= MIN_STAY && gone != null && (played.get(id) ?? []).filter((d) => d > gone).length >= LEFT_DAYS && active[last.group].filter((d) => d > gone + 3).length >= 3)
      events.push({ kind: "verlassen", day: gone, player: id, from: last.group });

    // Rolle: gleitend über die letzten Kontakttage
    const rolling = own.map((_, i) => mean(own.slice(Math.max(0, i - ROLE_DAYS + 1), i + 1)));
    const step = (r: StoryRole, v: number): StoryRole => (v >= CORE ? "kern" : v <= HOP ? "springer" : (r === "kern" && v >= ROLE_BACK) || (r === "springer" && v <= ROLE_BACK) ? r : "mitglied");
    let role: StoryRole = "mitglied";
    let pending: { role: StoryRole; since: number } | null = null;
    let known: { role: StoryRole; value: number } | null = null;
    rolling.forEach((v, i) => {
      if (i < ROLE_DAYS - 1) return;
      const next = step(role, v);
      if (i === ROLE_DAYS - 1) role = next;
      else if (next === role) pending = null;
      else if (pending?.role !== next) pending = { role: next, since: i };
      else if (i - pending.since >= ROLE_HOLD - 1) {
        role = next;
        pending = null;
      }
      if (role === "mitglied" || known?.role === role) return;
      if (known) events.push({ kind: role, day: perDay[i - ROLE_HOLD + 1]?.d ?? perDay[i].d, player: id, from: perDay[i].own, before: known.value, after: v });
      known = { role, value: v };
    });
    if (own.length < ROLE_DAYS) role = own.length < 5 ? "mitglied" : step("mitglied", mean(own));
    return { id, stays: mine, role, own: mean(own), early: own.length >= ROLE_DAYS * 1.5 ? mean(own.slice(0, ROLE_DAYS)) : null, late: own.length >= ROLE_DAYS * 1.5 ? mean(own.slice(-ROLE_DAYS)) : null, mix: [...mix].map(([group, share]) => ({ group, share })).sort((a, b) => b.share - a.share), days: perDay.map((x) => [x.d, x.top, x.partners]) };
  });

  // Gruppenpaare: gleitend über 7 Tage, wie viel der Kontakte auf die andere Gruppe entfällt
  const total = Array.from({ length: days }, () => new Float64Array(groups));
  const cross = new Map<number, { w: Float64Array; who: Map<number, [Set<string>, Set<string>]> }>();
  contacts.forEach((list, d) => {
    for (const [p, q, w] of list) {
      const gp = groupAt(p, d);
      const gq = groupAt(q, d);
      if (gp >= 0) total[d][gp] += w;
      if (gq >= 0) total[d][gq] += w;
      if (gp < 0 || gq < 0 || gp === gq) continue;
      const [a, b, x, y] = gp < gq ? [gp, gq, p, q] : [gq, gp, q, p];
      const c = cross.get(a * groups + b) ?? cross.set(a * groups + b, { w: new Float64Array(days), who: new Map() }).get(a * groups + b)!;
      c.w[d] += w;
      const who = c.who.get(d) ?? c.who.set(d, [new Set(), new Set()]).get(d)!;
      who[0].add(x);
      who[1].add(y);
    }
  });
  for (const [key, c] of cross) {
    const a = Math.floor(key / groups);
    const b = key % groups;
    const spans: [number, number][] = [];
    let since = -1;
    for (let d = 6; d < days; d++) {
      const week = Array.from({ length: 7 }, (_, i) => d - 6 + i);
      const sum = (f: (e: number) => number) => week.reduce((s, e) => s + f(e), 0);
      const x = sum((e) => c.w[e]);
      const size = [0, 1].map((side) => new Set(week.flatMap((e) => [...(c.who.get(e)?.[side] ?? [])])).size);
      const enough = Math.min(...size) >= 2 && week.filter((e) => c.who.has(e)).length >= 3;
      const share = enough ? x / Math.min(sum((e) => total[e][a]), sum((e) => total[e][b])) : 0;
      if (since < 0 && share >= JOINED) since = d - 6;
      const over = share < APART;
      if (since < 0 || (!over && d < days - 1)) continue;
      const until = over ? d - 1 : d;
      const last = spans.at(-1);
      if (last && since - last[1] <= 7) last[1] = until;
      else spans.push([since, until]);
      since = -1;
    }
    const alive = (g: number, from: number, to: number) => active[g].filter((e) => e >= from && e <= to).length >= 3;
    for (const [from, until] of spans) {
      if (until - from < 9 || !alive(a, from, until) || !alive(b, from, until)) continue;
      events.push({ kind: "zusammen", day: from, from: a, to: b, until });
      // Getrennt nur, wenn beide danach noch aktiv sind; sonst ist eine eingeschlafen
      if ([a, b].every((g) => active[g].some((e) => e > until + 3))) events.push({ kind: "getrennt", day: until, from: a, to: b, until });
    }
  }
  events.sort((x, y) => x.day - y.day);
  return { players, events };
}
