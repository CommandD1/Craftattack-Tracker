import { DEFAULT_WEIGHTS, weigh, type Weights } from "./connectionWeights";
import { sumDays, type DailyNetwork } from "./dailyNetwork";
import { detectGroups } from "./network";
import { shiftDay } from "../core/days";

/**
 * Feste Gruppen der Staffel und wann sie untereinander Kontakt hatten (/verbindungen/aktivitaet), dazu die Gruppen
 * jedes einzelnen Tages (/verbindungen/entwicklung). Reine Rechnung; Daten und Zwischenspeicher: groupActivityData.ts.
 *
 * Gruppen: Eine einzelne Louvain-Rechnung ist wackelig (gerade gegen ungerade Tage: ARI 0,35–0,54). Deshalb viele
 * Durchläufe mit je 60 % der Tage und verschiedener Feinheit; wer im Schnitt in mindestens 70 % davon zusammen landet,
 * bildet eine feste Gruppe (gerade gegen ungerade Tage: ARI 0,85). Alle anderen bleiben ohne Gruppe. Ohne
 * Twitch-Regal: das ist ein Zustand erst seit Dezember, kein Kontakt an einem Tag.
 *
 * Aktivität: Kontakt an einem Tag = Raid, mindestens 5 Chat-Nachrichten oder mindestens 15 Minuten zusammen
 * (Voicechat, geteilter Chat, gemeinsam gestreamt, im Stream-Titel genannt). Eine Woche ist die Summe ihrer Tage.
 *
 * Clantag: verstärkt beides, zählt aber nie als Kontakt. In den Tagesgruppen wirkt er nur bei Paaren, die an dem Tag
 * Kontakt hatten.
 *
 * Tagesgruppen: Louvain nur mit den Kontakten dieses Tages. Jeder Spieler behält dort die Farbe seiner festen Gruppe.
 */

const RUNS = 100;
const KEEP = 0.6;
const TOGETHER = 0.7;
const MIN_SIZE = 3;
const MIN_SECONDS = 15 * 60;
const MIN_MSGS = 5;
/** So viele Wochen am Stück muss jemand vor allem mit einer anderen Gruppe zu tun haben, um dort als Gast zu gelten */
const GUEST_WEEKS = 3;
/** Feinheit der Tagesgruppen: 2 = 68 % der Mitglieder aus derselben festen Gruppe, höchstens 13 Gruppen am Tag (28.12.) */
const DAY_RESOLUTION = 2;
const WEIGHTS: Weights = { ...DEFAULT_WEIGHTS, shelf: 0 };
/**
 * Clantag (Präfix im Ingame-Chat): mittelstark. Je Tag mit demselben Tag 0,5 Punkte, höchstens 10 je Paar (halb so viel
 * wie eine gegenseitige Empfehlung im Twitch-Regal). Tragen ihn mehr als TAG_FULL Spieler, zählt er je Paar
 * entsprechend weniger: [GHG] mit gut 20 Trägern sagt weniger als [EVG] mit vier.
 */
const TAG_DAY = 0.5;
const TAG_MAX = 10;
const TAG_FULL = 4;

/** Clantag eines Spielers an einem Tag (JJJJ-MM-TT), null = keiner bekannt */
export type TagOn = (id: string, day: string) => string | null;
type TagPair = [a: string, b: string, points: number];

/** Je Tag des Netzes: Paare mit demselben Clantag */
function tagPairs(daily: DailyNetwork, tagOn: TagOn): TagPair[][] {
  return daily.days.map((day) => {
    const by = new Map<string, string[]>();
    for (const id of daily.ids) {
      const t = tagOn(id, day);
      if (t) (by.get(t) ?? by.set(t, []).get(t)!).push(id);
    }
    return [...by.values()].flatMap((m) => {
      const points = TAG_DAY * Math.min(1, TAG_FULL / m.length);
      return m.flatMap((a, i) => m.slice(i + 1).map((b): TagPair => (a < b ? [a, b, points] : [b, a, points])));
    });
  });
}

/** Clantag-Punkte mehrerer Tage je Paar zusammen, höchstens TAG_MAX */
function sumTags(tags: TagPair[][]): TagPair[] {
  const sum = new Map<string, TagPair>();
  for (const [a, b, p] of tags.flat()) {
    const e = sum.get(`${a}|${b}`);
    if (e) e[2] = Math.min(TAG_MAX, e[2] + p);
    else sum.set(`${a}|${b}`, [a, b, Math.min(TAG_MAX, p)]);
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
  /** Je Kalendertag die Gruppen dieses Tages (Mitglieder), so sortiert, dass sich die Linien wenig kreuzen */
  flow: string[][][];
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
    const edges = sumDays({ ...daily, shelf: [], rows: daily.rows.filter((r) => keep[r[0]]) }, 0, last);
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
    for (const e of sumDays({ ...daily, shelf: [], rows }, 0, daily.days.length - 1)) {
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

/**
 * Gruppen jedes Tages nur aus den Kontakten dieses Tages. Reihenfolge der Gruppen, der Farbblöcke darin und der Spieler
 * nach dem Platz am letzten gezeigten Tag: 39 % weniger Kreuzungen als nach festen Gruppen sortiert.
 */
function dayFlow(daily: DailyNetwork, dayIx: number[], count: number, homeOf: Map<string, number>, tags: TagPair[][]): string[][][] {
  const lanes = new Set(homeOf.values()).size + 1;
  const flow: string[][][] = Array.from({ length: count }, () => []);
  const contacts = { ...daily, shelf: [], rows: daily.rows.filter(isContact) };
  /** Letzter Platz 0–1; wer noch nicht dabei war, beginnt auf Höhe seiner festen Gruppe */
  const last = new Map<string, number>();
  const home = (id: string) => homeOf.get(id) ?? lanes - 1;
  const place = (id: string) => last.get(id) ?? home(id) / lanes;
  const mean = (ids: string[]) => ids.reduce((sum, id) => sum + place(id), 0) / ids.length;
  dayIx.forEach((at, d) => {
    const by = new Map<number, string[]>();
    const edges = sumDays(contacts, d, d);
    // Der Clantag allein ist kein Kontakt: Er stärkt nur Paare, die an dem Tag Kontakt hatten
    const met = new Set(edges.map((e) => `${e.a}|${e.b}`));
    const extra = tags[d].filter(([a, b]) => met.has(`${a}|${b}`));
    for (const [id, g] of detectGroups(edges, WEIGHTS, DAY_RESOLUTION, extra)) (by.get(g) ?? by.set(g, []).get(g)!).push(id);
    const groups = [...by.values()]
      .filter((m) => m.length > 1)
      .map((members) => {
        const blocks = new Map<number, string[]>();
        for (const id of members) (blocks.get(home(id)) ?? blocks.set(home(id), []).get(home(id))!).push(id);
        return [...blocks.values()].sort((a, b) => mean(a) - mean(b)).flatMap((b) => b.sort((x, y) => place(x) - place(y) || x.localeCompare(y)));
      })
      .sort((a, b) => mean(a) - mean(b));
    const order = groups.flat();
    order.forEach((id, i) => last.set(id, i / order.length));
    flow[at] = groups;
  });
  return flow;
}

export async function computeGroupActivity(daily: DailyNetwork, at: number, tagOn: TagOn = () => null): Promise<GroupActivity> {
  if (!daily.days.length) return { days: [], missing: [], groups: [], flow: [], loose: [], at };
  const days: string[] = [];
  for (let d = daily.days[0]; d <= daily.days[daily.days.length - 1]; d = shiftDay(d, 1)) days.push(d);
  const calendar = new Map(days.map((d, i) => [d, i]));
  const dayIx = daily.days.map((d) => calendar.get(d)!);
  const have = new Set(daily.days);

  const tags = tagPairs(daily, tagOn);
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

  return { days, missing: days.map((d) => !have.has(d)), groups, flow: dayFlow(daily, dayIx, days.length, homeOf, tags), loose: [...linked].filter((id) => !groupOf.has(id)).sort(), at };
}
