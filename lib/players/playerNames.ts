/**
 * Namenserkennung für Teilnehmer in Titeln (YouTube-Uploads der Teilnehmer und Fan-Uploads). Rein rechnend, auch im
 * Browser nutzbar (Testfeld auf /vorschau/<key>/namen). Die gepflegten Spitznamen/Abkürzungen stehen in
 * FACE_REVIEW_DIR/player-names.json (lib/players/playerNamesStore.ts).
 *
 * Erkannt werden je Spieler: Spieler-ID, Profilname, Twitch-Login und Ingame-Name (immer), dazu automatische Kurzformen (shortForms,
 * einzeln abschaltbar) sowie die eingetragenen Spitznamen und Abkürzungen. Passt ein Wort auf zwei Spieler, fällt es weg
 * und erscheint auf der Seite als Konflikt; feste Namen (ID/Name/Login) gehen dabei vor.
 */

export interface PlayerNameEntry {
  /** Spitznamen, z. B. „Monte“, „Rewi“ */
  nick: string[];
  /** Abkürzungen und Schreibweisen, z. B. „TJC“, „Esxl“ */
  abbr: string[];
  /** abgeschaltete automatische Kurzformen (klein geschrieben) */
  off: string[];
  /** Ingame-Namen von Hand (ersetzen den aus dem Feed von craftattack.one); leer = Feed gilt */
  mc?: string[];
}
export type PlayerNames = Record<string, PlayerNameEntry>;
/** [Spieler-ID, Profilname (craftattack.one), Twitch-Login, Ingame-Name (Minecraft)] */
export type PersonRow = [string, string, string | null, (string | null)?];

const AUTO_MIN = 4;
const MANUAL_MIN = 3;

/** Kurzformen eines Namens: Zahlen und tv/yt/lp/hd/live am Ende weg, x/yt/lets/its/not/mc/mr/twitch_ am Anfang weg, xX…Xx-Rahmen weg (exsl95 → exsl, xXExslXx → exsl,
 *  xrohat → rohat, letshugotv → hugo, tridanyt → tridan) */
export function shortForms(w: string): string[] {
  const out = new Set<string>();
  let cur = [w.toLowerCase()];
  for (let pass = 0; pass < 3; pass++) {
    const next: string[] = [];
    for (const v of cur) {
      for (const t of [v.replace(/[_-]?\d+$/, ""), v.replace(/[_-]?(tv|yt|lp|hd|live)$/, ""), v.replace(/^(x|yt|lets|its|not|mc|mr|twitch|_)_*(?=[a-z]{4})/, ""), v.replace(/^xx(.{4,})xx$/, "$1"), v.replace(/_+$/, "")]) {
        if (t !== v && t.length >= AUTO_MIN && !out.has(t)) {
          out.add(t);
          next.push(t);
        }
      }
    }
    cur = next;
  }
  return [...out];
}

/** Ingame-Name (Minecraft): 3–16 Zeichen, Buchstaben, Ziffern, Unterstrich; Schreibweise bleibt */
export function cleanMc(s: string): string | null {
  const t = s.trim();
  return /^[A-Za-z0-9_]{3,16}$/.test(t) ? t : null;
}

/** eingetragenes Wort vereinheitlichen (klein, ohne @ und Leerraum an den Rändern); zu kurz → null */
export function normName(s: string): string | null {
  const t = s.trim().replace(/^@+/, "").replace(/\s+/g, " ").toLowerCase();
  return t.length >= MANUAL_MIN && t.length <= 40 ? t : null;
}

export type FormKind = "fest" | "auto" | "spitzname" | "abkürzung";
export interface NameTable {
  /** Wort → Spieler-ID (nur eindeutige, aktive) */
  words: Map<string, string>;
  /** je Spieler die Formen mit Art und Zustand */
  forms: Map<string, { form: string; kind: FormKind; active: boolean; clash: string[] }[]>;
  /** Wörter, die auf mehrere Spieler passen (fallen weg, außer ein fester Name gewinnt) */
  conflicts: { form: string; players: string[] }[];
}

export function buildNameTable(people: PersonRow[], names: PlayerNames = {}): NameTable {
  const fixed = new Map<string, Set<string>>();
  const other = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, w: string, id: string) => {
    let s = m.get(w);
    if (!s) m.set(w, (s = new Set()));
    s.add(id);
  };
  const forms: NameTable["forms"] = new Map();
  const rows: { id: string; form: string; kind: FormKind; off: boolean }[] = [];
  for (const [id, name, login, mc] of people) {
    const e = names[id];
    const seen = new Set<string>();
    const push = (form: string, kind: FormKind, off = false) => {
      if (seen.has(form)) return;
      seen.add(form);
      rows.push({ id, form, kind, off });
    };
    const own = [id, name, login, ...(e?.mc?.length ? e.mc : [mc])];
    for (const w of own) if (w && w.length >= AUTO_MIN) push(w.toLowerCase(), "fest");
    for (const w of own) for (const f of w ? shortForms(w) : []) push(f, "auto", !!e?.off.includes(f));
    for (const n of e?.nick ?? []) if (normName(n)) push(normName(n)!, "spitzname");
    for (const n of e?.abbr ?? []) if (normName(n)) push(normName(n)!, "abkürzung");
  }
  for (const r of rows) if (!r.off) add(r.kind === "fest" ? fixed : other, r.form, r.id);
  const words = new Map<string, string>();
  const conflicts: NameTable["conflicts"] = [];
  for (const [w, ids] of fixed) {
    if (ids.size === 1) words.set(w, [...ids][0]);
    else conflicts.push({ form: w, players: [...ids] });
  }
  for (const [w, ids] of other) {
    if (fixed.has(w)) {
      // fester Name gewinnt; andere Spieler mit derselben Kurzform/demselben Spitznamen sind ein Konflikt
      const lose = [...ids].filter((id) => !fixed.get(w)!.has(id));
      if (lose.length) conflicts.push({ form: w, players: [...fixed.get(w)!, ...lose] });
      continue;
    }
    if (ids.size === 1) words.set(w, [...ids][0]);
    else conflicts.push({ form: w, players: [...ids] });
  }
  const clashOf = new Map(conflicts.map((c) => [c.form, c.players]));
  for (const r of rows) {
    const list = forms.get(r.id) ?? [];
    const c = clashOf.get(r.form) ?? [];
    list.push({ form: r.form, kind: r.kind, active: !r.off && words.get(r.form) === r.id, clash: c.filter((p) => p !== r.id) });
    forms.set(r.id, list);
  }
  return { words, forms, conflicts };
}

function wordRegex(words: Iterable<string>): RegExp | null {
  const list = [...words];
  if (!list.length) return null;
  const alt = list
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"))
    .join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}_])@?(${alt})(?![\\p{L}\\p{N}_])`, "giu");
}
const key = (m: string) => m.toLowerCase().replace(/\s+/g, " ");

/** Funktion (Titel, Kanalinhaber) → genannte Spieler-IDs (ohne den Inhaber); Wörter als ganzes Wort, auch mit @ davor */
export function matcherFrom(words: Map<string, string>): (title: string, owner: string) => string[] {
  const re = wordRegex(words.keys());
  if (!re) return () => [];
  return (title, owner) => {
    const hit = new Set<string>();
    for (const m of title.matchAll(re)) {
      const id = words.get(key(m[1]));
      if (id && id !== owner) hit.add(id);
    }
    return [...hit];
  };
}

/** Treffer in Titeln: je Wort (auch inaktive, zum Abschätzen) und je Spieler (nur aktive Wörter) */
export function countHits(table: NameTable, titles: string[]): { byWord: Map<string, number>; byPlayer: Map<string, number> } {
  const all = new Set<string>();
  for (const list of table.forms.values()) for (const f of list) all.add(f.form);
  const re = wordRegex(all);
  const byWord = new Map<string, number>();
  const byPlayer = new Map<string, number>();
  if (!re) return { byWord, byPlayer };
  for (const t of titles) {
    const w = new Set<string>();
    for (const m of t.matchAll(re)) w.add(key(m[1]));
    const p = new Set<string>();
    for (const x of w) {
      byWord.set(x, (byWord.get(x) ?? 0) + 1);
      const id = table.words.get(x);
      if (id) p.add(id);
    }
    for (const id of p) byPlayer.set(id, (byPlayer.get(id) ?? 0) + 1);
  }
  return { byWord, byPlayer };
}

export function nameMatcher(people: PersonRow[], names: PlayerNames = {}): (title: string, owner: string) => string[] {
  return matcherFrom(buildNameTable(people, names).words);
}
