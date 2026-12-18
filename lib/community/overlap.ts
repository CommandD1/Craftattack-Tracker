import type { StoredSession } from "../players/sessions";

interface Overlap {
  player: string;
  /** Gemeinsame Online-Zeit in Sekunden */
  seconds: number;
  /** Anzahl Sessions, in denen man sich überschnitten hat */
  sessions: number;
  /** Gerade gleichzeitig online */
  now: boolean;
}

interface Interval {
  player: string;
  s: number;
  e: number;
  open: boolean;
}

/* Die Sessions aller Spieler (zehntausende) kommen 60 s lang als dasselbe Array (getAllSessions). Einmal je Array
   umrechnen und nach Beginn sortieren; je Abfrage nur die Sessions ansehen, die zeitlich in Frage kommen. Vorher lief
   jede Spielerseite für ihre 40 Sitzungen 40-mal über alle Sessions. */
interface Prepared {
  /** Abgeschlossene Sessions, nach Beginn sortiert */
  closed: Interval[];
  /** Längste abgeschlossene Session in ms */
  maxDur: number;
  /** Laufende Sessions (Ende = jetzt) */
  open: { player: string; s: number }[];
}
const prepared = new WeakMap<StoredSession[], Prepared>();
function prepare(sessions: StoredSession[]): Prepared {
  let p = prepared.get(sessions);
  if (p) return p;
  const closed: Interval[] = [];
  const open: { player: string; s: number }[] = [];
  let maxDur = 0;
  for (const x of sessions) {
    const s = Date.parse(x.start);
    if (x.end === null) {
      open.push({ player: x.player, s });
      continue;
    }
    const e = Date.parse(x.end);
    if (!(e > s)) continue;
    closed.push({ player: x.player, s, e, open: false });
    if (e - s > maxDur) maxDur = e - s;
  }
  closed.sort((a, b) => a.s - b.s);
  p = { closed, maxDur, open };
  prepared.set(sessions, p);
  return p;
}
/** Alle Sessions, die [a, b) berühren könnten (laufende mit Ende `now`) */
function* near(p: Prepared, a: number, b: number, now: number): Generator<Interval> {
  // erste Session, die nicht vor a - maxDur beginnt (früher Beginnende sind vor a zu Ende)
  let lo = 0;
  let hi = p.closed.length;
  const from = a - p.maxDur;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (p.closed[mid].s < from) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < p.closed.length && p.closed[i].s < b; i++) yield p.closed[i];
  for (const o of p.open) if (now > o.s) yield { player: o.player, s: o.s, e: now, open: true };
}

/** Mit wem war `id` wie lange gleichzeitig online? Absteigend nach gemeinsamer Zeit. */
export function overlapsFor(id: string, sessions: StoredSession[], now = Date.now()): Overlap[] {
  const p = prepare(sessions);
  const mine: Interval[] = [
    ...p.closed.filter((x) => x.player === id),
    ...p.open.filter((o) => o.player === id && now > o.s).map((o) => ({ player: id, s: o.s, e: now, open: true })),
  ];
  const acc = new Map<string, Overlap>();
  for (const m of mine) {
    const seen = new Set<string>();
    for (const o of near(p, m.s, m.e, now)) {
      if (o.player === id) continue;
      const s = Math.max(m.s, o.s);
      const e = Math.min(m.e, o.e);
      if (e <= s) continue;
      let v = acc.get(o.player);
      if (!v) acc.set(o.player, (v = { player: o.player, seconds: 0, sessions: 0, now: false }));
      v.seconds += (e - s) / 1000;
      if (!seen.has(o.player)) {
        seen.add(o.player);
        v.sessions += 1;
      }
      if (m.open && o.open) v.now = true;
    }
  }
  return [...acc.values()].sort((a, b) => b.seconds - a.seconds);
}

/** Wer war während einer konkreten Session (start–end) mit dabei? Sortiert nach gemeinsamer Zeit. */
export function companionsOf(
  id: string,
  start: string,
  end: string | null,
  sessions: StoredSession[],
  now = Date.now(),
): { player: string; seconds: number }[] {
  const s0 = Date.parse(start);
  const e0 = end ? Date.parse(end) : now;
  const acc = new Map<string, number>();
  for (const o of near(prepare(sessions), s0, e0, now)) {
    if (o.player === id) continue;
    const s = Math.max(s0, o.s);
    const e = Math.min(e0, o.e);
    if (e <= s) continue;
    acc.set(o.player, (acc.get(o.player) ?? 0) + (e - s) / 1000);
  }
  return [...acc].map(([player, seconds]) => ({ player, seconds })).sort((a, b) => b.seconds - a.seconds);
}
