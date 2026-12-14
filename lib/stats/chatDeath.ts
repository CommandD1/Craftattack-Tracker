/**
 * Todesnachrichten aus dem Ingame-Chat von Stream-Aufnahmen (VOD-Scan, Texterkennung) in die deutsche Fassung des
 * Spiels bringen, damit sie wie Feed-Nachrichten eingeordnet werden (`classify()` in deaths.ts). Die meisten Streamer
 * spielen auf Englisch; die Erkennung verliest sich oft („bu“ statt „by“, „Hither“ statt „Wither“). Was sich nicht
 * sicher lesen lässt, ergibt null – der Tod bleibt dann ohne Ursache.
 */

/** Englische Namen der Monster und Tiere → deutsche Namen wie in den Todesnachrichten */
const MOB_DE: Record<string, string> = {
  zombie: "Zombie", skeleton: "Skelett", creeper: "Creeper", spider: "Spinne", "cave spider": "Höhlenspinne", enderman: "Enderman",
  drowned: "Ertrunkener", husk: "Wüstenzombie", stray: "Eiswanderer", bogged: "Sumpfskelett", witch: "Hexe", slime: "Schleim",
  "magma cube": "Magmawürfel", blaze: "Lohe", ghast: "Ghast", piglin: "Piglin", "piglin brute": "Piglin-Barbar",
  "zombified piglin": "Zombifizierter Piglin", hoglin: "Hoglin", zoglin: "Zoglin", "wither skeleton": "Witherskelett", wither: "Wither",
  phantom: "Phantom", guardian: "Wächter", "elder guardian": "Großer Wächter", warden: "Wärter", pillager: "Plünderer",
  vindicator: "Diener", evoker: "Magier", vex: "Plagegeist", ravager: "Verwüster", shulker: "Shulker", silverfish: "Silberfischchen",
  endermite: "Endermite", bee: "Biene", wolf: "Wolf", "polar bear": "Eisbär", llama: "Lama", "trader llama": "Händlerlama", goat: "Ziege",
  "iron golem": "Eisengolem", "snow golem": "Schneegolem", pufferfish: "Kugelfisch", dolphin: "Delfin", panda: "Panda",
  "zombie villager": "Zombiedorfbewohner", breeze: "Böe", "ender dragon": "Enderdrache", creaking: "Knarz",
};
const DE_MOBS = new Set(Object.values(MOB_DE).map((m) => m.toLowerCase()));

function lev(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9_ ]/g, "").replace(/\s+/g, " ").trim();
/** Lesefehler: bei kurzen Namen 1 Zeichen, ab 7 Zeichen 2 */
const near = (a: string, b: string) => a === b || (b.length >= 4 && lev(a, b) <= (b.length >= 7 ? 2 : 1));

export type Killer = { name: string; playerId: string | null; mob: boolean };

/**
 * Täter aus dem gelesenen Namen: Spieler (Minecraft-Name, auch mit Lesefehler), Monster (englisch → deutsch) oder ein
 * anderer Name (Namensschild, Gast) – den nur, wenn er sauber gelesen ist und `trustNames` gilt.
 */
export function resolveKiller(raw: string, players: Map<string, string>, trustNames: boolean): Killer | null {
  const name = raw.replace(/^a skull from /i, "").replace(/[\s.,;:'"’‘~¥®]+$/u, "").replace(/^[\s.,;:'"’‘~]+/u, "").trim();
  if (!name) return null;
  const k = key(name);
  for (const [mc, id] of players) if (mc.toLowerCase() === name.toLowerCase()) return { name: mc, playerId: id, mob: false };
  for (const [en, de] of Object.entries(MOB_DE)) if (near(k, en)) return { name: de, playerId: null, mob: true };
  if (DE_MOBS.has(k)) return { name: Object.values(MOB_DE).find((m) => m.toLowerCase() === k)!, playerId: null, mob: true };
  for (const [mc, id] of players) if (near(k, key(mc))) return { name: mc, playerId: id, mob: false };
  if (trustNames && /^[\p{L}\d_][\p{L}\d_ '\-]{1,23}$/u.test(name)) return { name, playerId: null, mob: false };
  return null;
}

/** Häufige Lesefehler glätten: „bu/ba/bd“ → „by“, „uhile/white“ → „while“, Satzzeichen weg */
function tidy(t: string): string {
  return t
    .replace(/[“”"‘’`´]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s'.,:;~-]+/, "")
    .replace(/\b(?:bu|ba|bd|bv|BY)\b/g, "by")
    .replace(/\bby\[/g, "by [")
    .replace(/\bslain\.by-?/i, "slain by")
    .replace(/\b(?:uhile|white|whilst)\b/gi, "while")
    .trim();
}

const SIMPLE: [RegExp, string][] = [
  [/^fell from\W{0,2}\S{0,2}\W{0,2}high/i, "fiel aus zu großer Höhe"],
  [/^hit the ground too hard/i, "ist zu hart aufgeschlagen"],
  [/^drowned\b/i, "ertrank"],
  [/^fell out of the world/i, "fiel aus der Welt"],
  [/^tried to swim in lava/i, "versuchte, in Lava zu schwimmen"],
  [/^burned to death/i, "verbrannte"],
  [/^went up in flames/i, "ging in Flammen auf"],
  [/^was burned to.?a crisp/i, "wurde geröstet"],
  [/^walked into fire/i, "lief ins Feuer"],
  [/^discovered the floor was lava/i, "entdeckte, dass der Boden Lava ist"],
  [/^experienced kinetic/i, "erfuhr kinetische Energie"],
  [/^was impaled on a stala[gc]/i, "wurde von einem Stalagmiten aufgespießt"],
  [/^suffocated in a wall/i, "wurde lebendig begraben"],
  [/^withered away/i, "verdorrte"],
  [/^fell off a ladder/i, "fiel von einer Leiter"],
  [/^fell off some vines/i, "stürzte von Ranken ab"],
  [/^starved to death/i, "verhungerte"],
  [/^froze to death/i, "erfror"],
  [/^was struck by lightning/i, "wurde vom Blitz getroffen"],
  [/^was squashed by a falling anvil/i, "wurde von einem fallenden Amboss zerquetscht"],
  [/^was obliterated by a sonical/i, "wurde durch einen Schallschrei ausgelöscht"],
  [/^was killed by magic/i, "wurde durch Magie getötet"],
  [/^was killed by \[?intentional game design/i, "wurde durch [Beabsichtigtes Spieldesign] in die Luft gesprengt"],
  [/^(?:blew\b|was blown up(?: by)?$)/i, "wurde in die Luft gesprengt"],
];

/** Mit Täter: englisches Verb → deutsches Partizip */
const WITH_KILLER: [RegExp, string][] = [
  [/^was slain by (.+)$/i, "erschlagen"],
  [/^was shot by (.+)$/i, "erschossen"],
  [/^was blown up by (.+)$/i, "in die Luft gesprengt"],
  [/^was killed by (.+)$/i, "getötet"],
  [/^was impaled by (.+)$/i, "aufgespießt"],
  [/^was doomed to fall by (.+)$/i, "zum Absturz verdammt"],
  [/^was fireballed by (.+)$/i, "flambiert"],
  [/^was stung to death by (.+)$/i, "zu Tode gestochen"],
  [/^was squashed by (.+)$/i, "zerquetscht"],
  [/^was pummeled by (.+)$/i, "verprügelt"],
];

/** Deutsche Fassung, wie sie der Feed ohne den Namen des Opfers hätte, dazu der Täter; null = nicht sicher lesbar */
export function chatDeathGerman(text: string, players: Map<string, string>, reads: number): { message: string; killer: Killer | null } | null {
  let t = tidy(text);
  // Deutscher Client: so übernehmen, wenn es wie eine Todesnachricht aussieht und keine Lesefehler-Zeichen enthält
  if (/^(?:wurde|fiel|ertrank|verbrannte|erfuhr|versuchte|ist |ging|stürzte|starb|erstickte|verhungerte|erfror)\b/.test(t))
    return /^[A-Za-zÄÖÜäöüß\d_ ,.'\-[\]]+$/.test(t) ? { message: t.replace(/[.,]+$/, ""), killer: null } : null;
  // Zusatz „while fighting X“ / „while trying to escape X“ und Waffe „using [Y]“
  let extra = "";
  const fight = t.match(/ while (fighting|trying to escape) (.+)$/i);
  if (fight) {
    const k = resolveKiller(fight[2], players, reads >= 3);
    if (!k) return null;
    extra = fight[1].toLowerCase() === "fighting" ? ` im Kampf gegen ${k.name}` : ` auf der Flucht vor ${k.name}`;
    t = t.slice(0, fight.index).trim();
  }
  let weapon = "";
  const using = t.match(/ ?using\b\s*\[?([^\]]*)\]?$/i);
  if (using) {
    const w = using[1].trim();
    weapon = /^magic$/i.test(w) ? " mit Magie" : /^[\p{L}\d _'\-]{2,40}$/u.test(w) ? ` mit [${w}]` : "";
    t = t.slice(0, using.index).trim();
  }
  for (const [re, de] of SIMPLE) if (re.test(t)) return { message: de + extra, killer: null };
  for (const [re, verb] of WITH_KILLER) {
    const m = t.match(re);
    if (!m) continue;
    const k = resolveKiller(m[1], players, reads >= 3);
    if (!k) return null;
    return { message: `wurde von ${k.name}${weapon} ${verb}${extra}`, killer: k };
  }
  // Verlesenes Verb, aber Täter erkennbar („wag im algd, by Drowned“): nur Monster und Spieler
  const by = t.match(/\bby (.+)$/i);
  if (by) {
    const k = resolveKiller(by[1], players, false);
    if (k) return { message: `wurde von ${k.name}${weapon} getötet${extra}`, killer: k };
  }
  return null;
}
