import { BASE_POINTS, CLAN_MAX, DEFAULT_WEIGHTS, weigh, type Weights } from "./connectionWeights";
import { clanValue, sumDays, type DailyNetwork } from "./dailyNetwork";
import { computeStory, type DayContacts, type GroupStory } from "./groupStory";
import { detectGroups } from "./network";
import { shiftDay } from "../core/days";

/**
 * Feste Gruppen der Staffel und wann sie untereinander Kontakt hatten (/verbindungen/aktivitaet), dazu was sich
 * darin Tag für Tag änderte (/verbindungen/entwicklung, groupStory.ts). Reine Rechnung; Daten und Zwischenspeicher: groupActivityData.ts.
 *
 * Gruppen: Eine einzelne Louvain-Rechnung ist wackelig (gerade gegen ungerade Tage: ARI 0,35–0,54). Deshalb viele
 * Durchläufe mit je 60 % der Tage und verschiedener Feinheit; wer im Schnitt in mindestens 70 % davon zusammen landet,
 * bildet eine feste Gruppe (gerade gegen ungerade Tage: ARI 0,85). Alle anderen bleiben ohne Gruppe. Ohne
 * Twitch-Regal: das ist ein Zustand erst seit Dezember, kein Kontakt an einem Tag.
 *
 * Aktivität: Kontakt an einem Tag = Raid, mindestens 5 Chat-Nachrichten oder mindestens 15 Minuten zusammen
 * (Voicechat, geteilter Chat, gemeinsam gestreamt, im Stream-Titel genannt). Eine Woche ist die Summe ihrer Tage.
 *
 * Clantag: verstärkt beides, zählt aber nie als Kontakt.
 */

const RUNS = 100;
const KEEP = 0.6;
const TOGETHER = 0.7;
const MIN_SIZE = 3;
const MIN_SECONDS = 15 * 60;
const MIN_MSGS = 5;
/** So viele Wochen am Stück muss jemand vor allem mit einer anderen Gruppe zu tun haben, um dort als Gast zu gelten */
const GUEST_WEEKS = 3;
const WEIGHTS: Weights = { ...DEFAULT_WEIGHTS, shelf: 0 };
type TagPair = [a: string, b: string, points: number];

/** Je Tag des Netzes: Punkte der Paare mit demselben Clantag (mittelstark, siehe BASE_POINTS.clan) */
function tagPairs(daily: DailyNetwork): TagPair[][] {
  const out: TagPair[][] = daily.days.map(() => []);
  for (const c of daily.clans ?? []) {
    const value = clanValue(c, daily.days.length);
    c.members.forEach(([x, xf, xt], i) => {
      for (const [y, yf, yt] of c.members.slice(i + 1)) {
        if (x === y) continue;
        const [a, b] = daily.ids[x] < daily.ids[y] ? [daily.ids[x], daily.ids[y]] : [daily.ids[y], daily.ids[x]];
        for (let d = Math.max(xf, yf); d <= Math.min(xt, yt); d++) out[d].push([a, b, value[d] * BASE_POINTS.clan]);
      }
    });
  }
  return out;
}

/** Clantag-Punkte mehrerer Tage je Paar zusammen, höchstens CLAN_MAX */
function sumTags(tags: TagPair[][]): TagPair[] {
  const sum = new Map<string, TagPair>();
  for (const [a, b, p] of tags.flat()) {
    const e = sum.get(`${a}|${b}`);
    if (e) e[2] = Math.min(CLAN_MAX, e[2] + p);
    else sum.set(`${a}|${b}`, [a, b, Math.min(CLAN_MAX, p)]);
  }
  return [...sum.values()];
}

export interface ActiveGroup {
  /** Mitglieder, die mit den meisten Kontakttagen zuerst */
  members: string[];
  /** Keine festen Mitglieder, aber mehrere Wochen am Stück vor allem mit dieser Gruppe in Kontakt */
  guests: string[];
  /** Je Kalendertag: Paare mit Kontakt (Mitglieder untereinander, Gäste mit Mitgliedern) */
  pairs: [string, string][][];
}
export interface GroupActivity {
  /** Alle Kalendertage der Staffel, lückenlos */
  days: string[];
  /** Tage ganz ohne Verbindungsdaten */
  missing: boolean[];
  groups: ActiveGroup[];
  /** Wer wann wohin gehörte, was in den Gruppen passiert ist, Kern und Springer (groupStory.ts) */
  story: GroupStory;
  /** Spieler mit Verbindungen, aber ohne feste Gruppe */
  loose: string[];
  at: number;
}

/** Farbe einer festen Gruppe, auf beiden Seiten gleich (goldener Winkel: Nachbarn unterscheiden sich deutlich) */
export const groupHue = (i: number) => (i < 0 ? "var(--ga-none)" : `hsl(${Math.round(275 + i * 137.5) % 360} 62% 62%)`);

/** Fester Startwert: gleiche Daten ergeben immer gleiche Gruppen */
function random(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Den Server zwischendurch andere Anfragen bedienen lassen */
const breathe = () => new Promise<void>((r) => setImmediate(r));

async function stableGroups(daily: DailyNetwork, tags: TagPair[][]): Promise<string[][]> {
  const n = daily.ids.length;
  const ix = new Map(daily.ids.map((id, i) => [id, i]));
  const together = new Float64Array(n * n);
  const seen = new Float64Array(n * n);
  const rnd = random(7);
  const last = daily.days.length - 1;
  for (let k = 0; k < RUNS; k++) {
    const keep = daily.days.map(() => rnd() < KEEP);
    const edges = sumDays({ ...daily, shelf: [], clans: [], rows: daily.rows.filter((r) => keep[r[0]]) }, 0, last);
    const extra = sumTags(tags.filter((_, d) => keep[d]));
    const of = [...detectGroups(edges, WEIGHTS, 1 + (2.5 * (k % 10)) / 9, extra)].map(([id, g]) => [ix.get(id)!, g] as const);
    for (const [a, ga] of of)
      for (const [b, gb] of of) {
        seen[a * n + b]++;
        if (ga === gb) together[a * n + b]++;
      }
    await breathe();
  }
  // Zusammenfassen nach mittlerer Übereinstimmung (average linkage): sums = Summe der Anteile zwischen zwei Gruppen
  const sums = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) sums[i] = seen[i] >= RUNS * 0.3 ? together[i] / seen[i] : 0;
  const clusters: (number[] | null)[] = daily.ids.map((_, i) => [i]);
  for (;;) {
    let best = TOGETHER;
    let x = -1;
    let y = -1;
    for (let a = 0; a < n; a++) {
      const ca = clusters[a];
      if (!ca) continue;
      for (let b = a + 1; b < n; b++) {
        const cb = clusters[b];
        if (!cb) continue;
        const s = sums[a * n + b] / (ca.length * cb.length);
        if (s > best || (x < 0 && s === best)) {
          best = s;
          x = a;
          y = b;
        }
      }
    }
    if (x < 0) break;
    clusters[x] = clusters[x]!.concat(clusters[y]!);
    clusters[y] = null;
    for (let c = 0; c < n; c++) {
      sums[x * n + c] += sums[y * n + c];
      sums[c * n + x] = sums[x * n + c];
    }
  }
  return clusters.filter((c): c is number[] => !!c && c.length >= MIN_SIZE).map((c) => c.map((i) => daily.ids[i]));
}

/** Zeile des Tagesnetzes: [Tag, a, b, Raids ab, ba, Chats, Chat-s, Titel-s ab, ba, Nachr. ab, ba, Voice-s, Costream-s] */
const isContact = (r: number[]) =>
  r[3] + r[4] > 0 || r[9] + r[10] >= MIN_MSGS || r[6] >= MIN_SECONDS || r[7] + r[8] >= MIN_SECONDS || (r[11] ?? 0) >= MIN_SECONDS || (r[12] ?? 0) >= MIN_SECONDS;

/** Gäste je Gruppe: wessen stärkste Gruppe mehrere Wochen am Stück eine andere als die eigene ist */
function findGuests(daily: DailyNetwork, dayIx: number[], weeks: number, groupOf: Map<string, number>, count: number): Set<string>[] {
  const guests = Array.from({ length: count }, () => new Set<string>());
  const run = new Map<string, { group: number; n: number }>();
  for (let w = 0; w < weeks; w++) {
    const rows = daily.rows.filter((r) => Math.floor(dayIx[r[0]] / 7) === w && isContact(r));
    const points = new Map<string, Map<number, number>>();
    const add = (id: string, other: string, p: number) => {
      const g = groupOf.get(other);
      if (g == null) return;
      const m = points.get(id) ?? points.set(id, new Map()).get(id)!;
      m.set(g, (m.get(g) ?? 0) + p);
    };
    for (const e of sumDays({ ...daily, shelf: [], clans: [], rows }, 0, daily.days.length - 1)) {
      const p = weigh(e, WEIGHTS).weight;
      add(e.a, e.b, p);
      add(e.b, e.a, p);
    }
    for (const id of [...run.keys()]) if (!points.has(id)) run.delete(id);
    for (const [id, m] of points) {
      const [group] = [...m].sort((a, b) => b[1] - a[1])[0];
      const prev = run.get(id);
      const n = prev?.group === group ? prev.n + 1 : 1;
      run.set(id, { group, n });
      if (n >= GUEST_WEEKS && groupOf.get(id) !== group) guests[group].add(id);
    }
  }
  return guests;
}

/** Kontakte je Kalendertag; ein gemeinsamer Clantag stärkt sie, ist aber selbst keiner */
function dayContacts(daily: DailyNetwork, dayIx: number[], count: number, tags: TagPair[][]): DayContacts[] {
  const out: DayContacts[] = Array.from({ length: count }, () => []);
  const rows = daily.rows.filter(isContact);
  dayIx.forEach((at, d) => {
    const extra = new Map(tags[d].map(([a, b, p]) => [`${a}|${b}`, p]));
    out[at] = sumDays({ ...daily, shelf: [], clans: [], rows }, d, d).map((e) => [e.a, e.b, weigh(e, WEIGHTS).weight + (extra.get(`${e.a}|${e.b}`) ?? 0)]);
  });
  return out;
}

/** `played`: Kalendertage (JJJJ-MM-TT), an denen ein Spieler auf dem Server war */
export async function computeGroupActivity(daily: DailyNetwork, at: number, played: Map<string, Set<string>>): Promise<GroupActivity> {
  if (!daily.days.length) return { days: [], missing: [], groups: [], story: { players: [], events: [] }, loose: [], at };
  const days: string[] = [];
  for (let d = daily.days[0]; d <= daily.days[daily.days.length - 1]; d = shiftDay(d, 1)) days.push(d);
  const calendar = new Map(days.map((d, i) => [d, i]));
  const dayIx = daily.days.map((d) => calendar.get(d)!);
  const have = new Set(daily.days);

  const tags = tagPairs(daily);
  const stable = await stableGroups(daily, tags);
  const groupOf = new Map(stable.flatMap((m, g) => m.map((id) => [id, g] as const)));
  const guests = findGuests(daily, dayIx, Math.ceil(days.length / 7), groupOf, stable.length);

  const pairs: [string, string][][][] = stable.map(() => days.map(() => []));
  const linked = new Set<string>();
  for (const r of daily.rows) {
    if (!isContact(r)) continue;
    const a = daily.ids[r[1]];
    const b = daily.ids[r[2]];
    linked.add(a).add(b);
    const ga = groupOf.get(a);
    const gb = groupOf.get(b);
    for (const g of new Set([ga, gb])) {
      if (g == null) continue;
      if (ga === gb || (ga === g ? guests[g].has(b) : guests[g].has(a))) pairs[g][dayIx[r[0]]].push([a, b]);
    }
  }

  const groups = stable
    .map((ids, g) => {
      const own = new Set(ids);
      const daysOf = new Map<string, number>();
      let sum = 0;
      let weighted = 0;
      pairs[g].forEach((ps, d) => {
        const inner = new Set(ps.filter(([a, b]) => own.has(a) && own.has(b)).flat());
        for (const id of inner) daysOf.set(id, (daysOf.get(id) ?? 0) + 1);
        sum += inner.size;
        weighted += inner.size * d;
      });
      const members = [...ids].sort((a, b) => (daysOf.get(b) ?? 0) - (daysOf.get(a) ?? 0) || a.localeCompare(b));
      return { group: { members, guests: [...guests[g]].sort(), pairs: pairs[g] }, center: sum ? weighted / sum : Infinity };
    })
    // Früh aktive Gruppen oben, späte unten
    .sort((a, b) => a.center - b.center)
    .map((x) => x.group);
  const homeOf = new Map(groups.flatMap((g, i) => g.members.map((id) => [id, i] as const)));

  const playedIx = new Map([...played].map(([id, set]) => [id, days.flatMap((d, i) => (set.has(d) ? [i] : []))]));
  await breathe();
  const story = await computeStory(dayContacts(daily, dayIx, days.length, tags), homeOf, groups.length, playedIx, breathe);

  return { days, missing: days.map((d) => !have.has(d)), groups, story, loose: [...linked].filter((id) => !groupOf.has(id)).sort(), at };
}
