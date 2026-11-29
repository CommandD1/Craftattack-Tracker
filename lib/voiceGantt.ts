import { readVoicePublicDay, type VoicePublicDay } from "@/lib/voiceSummary";

/**
 * Voicechat-Ansicht des Zeitstrahls (/zeitstrahl?ansicht=voicechat): Gruppen eines Kalendertags (00–24 Uhr Berlin)
 * als Balken je Spieler. Die Daten liegen je Spieltag 06:00–06:00 vor (scripts/chat/export-voice-public.mjs im
 * Stats-Projekt), ein Kalendertag braucht also den Spieltag davor (00–06 Uhr) und den eigenen (06–24 Uhr).
 * Farbe = Gruppe (bleibt gleich, solange die Gruppe ungefähr dieselbe ist). Mit Spieler: er zuerst, dann alle,
 * mit denen er an dem Tag in einer Gruppe war; Abschnitte ohne ihn sind blass.
 */

export const VOICE_COLORS = ["#4e79a7", "#f28e2b", "#59a14f", "#b07aa1", "#e15759", "#76b7b2", "#edc948", "#9c755f", "#ff9da7", "#17becf", "#bcbd22", "#8c564b"];
const MIN = 60_000;
const MERGE_GAP = 3;
const MIN_BAR = 2;

export interface VoiceBar {
  a: number;
  b: number;
  color: string;
  /** Abschnitt ohne den gewählten Spieler */
  dim: boolean;
  vod: string | null;
  /** Sekunde im VOD bei a */
  offset: number;
  /** Mitspieler in diesem Abschnitt (ohne den Spieler der Zeile) */
  with: string[];
}
export interface VoiceRow {
  id: string;
  bars: VoiceBar[];
  /** Minuten in Gruppen an diesem Tag */
  minutes: number;
  /** Minuten mit dem gewählten Spieler in derselben Gruppe */
  shared: number;
}

const prevDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

async function load(day: string): Promise<VoicePublicDay | null> {
  const raw = await readVoicePublicDay(day);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as VoicePublicDay;
  } catch {
    return null;
  }
}

/** Gruppen des Kalendertags `day` im Bereich [from, to) (ms); `player` = Filter oder null */
export async function getVoiceGantt(day: string, from: number, to: number, player: string | null): Promise<{ rows: VoiceRow[]; groups: number; hasData: boolean }> {
  const files = (await Promise.all([load(prevDay(day)), load(day)])).filter((f): f is VoicePublicDay => !!f);
  // Minute (absolut, ms/60000) → Spieler → Gruppe (Schlüssel „Datei:Gruppe“)
  const at = new Map<number, Map<string, string>>();
  const segs: { p: string; a: number; b: number; g: string; color: number; vod: string | null; sec: number }[] = [];
  for (const [fi, f] of files.entries()) {
    const base = Math.round((f.start * 1000) / MIN);
    for (const [p, list] of Object.entries(f.rows))
      for (const [m0, m1, g, vod, sec] of list) {
        const a = base + m0, b = base + m1 + 1;
        if (b * MIN <= from || a * MIN >= to) continue;
        const key = `${fi}:${g}`;
        segs.push({ p, a, b, g: key, color: f.colors[g] ?? g, vod, sec });
        for (let m = Math.max(a, Math.floor(from / MIN)); m < Math.min(b, Math.ceil(to / MIN)); m++) (at.get(m) ?? at.set(m, new Map()).get(m)!).set(p, key);
      }
  }
  const groups = new Set(segs.map((s) => s.g)).size;
  // Abschnitte derselben Gruppe mit ≤ MERGE_GAP Minuten Lücke zu einem Balken (die Datei teilt bei jedem Wechsel des
  // Quell-VODs, das ergab über 3 000 Balken am Tag). VOD = das mit den meisten Minuten im Balken, Stelle zurückgerechnet.
  segs.sort((x, y) => x.p.localeCompare(y.p) || x.a - y.a);
  const merged: typeof segs = [];
  const vodMin = new Map<(typeof segs)[number], Map<string, { n: number; sec: number; a: number }>>();
  for (const s of segs) {
    const last = merged.at(-1);
    if (last && last.p === s.p && last.g === s.g && s.a - last.b <= MERGE_GAP) last.b = Math.max(last.b, s.b);
    else merged.push({ ...s });
    const m = merged.at(-1)!;
    const vm = vodMin.get(m) ?? vodMin.set(m, new Map()).get(m)!;
    if (s.vod) {
      const e = vm.get(s.vod) ?? { n: 0, sec: s.sec, a: s.a };
      e.n += s.b - s.a;
      vm.set(s.vod, e);
    }
  }
  for (const m of merged) {
    const best = [...(vodMin.get(m) ?? [])].sort((x, y) => y[1].n - x[1].n)[0];
    m.vod = best?.[0] ?? null;
    m.sec = best ? best[1].sec - (best[1].a - m.a) * 60 : 0;
  }
  const sameAs = (p: string, m: number) => (player ? at.get(m)?.get(player) === at.get(m)?.get(p) && at.get(m)?.has(player) : false);
  const rows = new Map<string, VoiceRow>();
  // einzelne Minuten ohne Anschluss (meist ein kurz falsch gelesener Kopf) wären nur dünne Striche
  for (const s of merged.filter((x) => x.b - x.a >= MIN_BAR)) {
    const a = Math.max(s.a, Math.ceil(from / MIN)), b = Math.min(s.b, Math.floor(to / MIN));
    if (b <= a) continue;
    const row = rows.get(s.p) ?? rows.set(s.p, { id: s.p, bars: [], minutes: 0, shared: 0 }).get(s.p)!;
    row.minutes += b - a;
    // beim Spielerfilter: Abschnitt an den Wechseln „mit ihm / ohne ihn“ teilen
    let k = a;
    while (k < b) {
      const dim = !!player && s.p !== player && !sameAs(s.p, k);
      let e = k + 1;
      while (e < b && (!!player && s.p !== player && !sameAs(s.p, e)) === dim) e++;
      const who = new Set<string>();
      for (let m = k; m < e; m++) for (const [q, g] of at.get(m) ?? []) if (g === s.g && q !== s.p) who.add(q);
      if (player && s.p !== player && !dim) row.shared += e - k;
      row.bars.push({ a: k * MIN, b: e * MIN, color: VOICE_COLORS[s.color % VOICE_COLORS.length], dim, vod: s.vod, offset: Math.max(0, s.sec + (k - s.a) * 60), with: [...who] });
      k = e;
    }
  }
  let out = [...rows.values()];
  if (player) {
    const me = rows.get(player);
    out = me ? [me, ...out.filter((r) => r.id !== player && r.shared > 0).sort((x, y) => y.shared - x.shared)] : [];
  } else out.sort((x, y) => y.minutes - x.minutes || x.id.localeCompare(y.id));
  return { rows: out, groups, hasData: files.length > 0 };
}
