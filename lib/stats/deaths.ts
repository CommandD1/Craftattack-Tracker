import { EVENT_LEAD_S, viaMoment } from "@/lib/media/momentHref";
import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";

/**
 * Tode (/tode): alle Ereignisse `death`. Mit Todesnachricht (`meta.deathMessage`), was der offizielle Feed meldete
 * oder was im Ingame-Chat von Stream-Aufnahmen zu lesen war (`meta.deathSource = "chat"`, lib/chat/chatScanEvents.ts); die übrigen kommen aus dem Anstieg der Todeszahl in den Statistiken (Ursache unbekannt, `delta` kann > 1
 * sein). Die Summe je Spieler steht in den offiziellen Statistiken (`stats.deaths`).
 */

export type DeathCause = "pvp" | "mob" | "named" | "fall" | "elytra" | "explosion" | "void" | "fire" | "water" | "other";

export const CAUSES: { key: DeathCause; label: string; color: string }[] = [
  { key: "fall", label: "Sturz", color: "#8a6a3b" },
  { key: "pvp", label: "Andere Spieler", color: "var(--twitch)" },
  { key: "mob", label: "Monster und Tiere", color: "var(--grass)" },
  { key: "explosion", label: "Explosion", color: "#d24a2a" },
  { key: "named", label: "Benannte Wesen und Gäste", color: "#c07ad8" },
  { key: "void", label: "Aus der Welt gefallen", color: "#2b2440" },
  { key: "elytra", label: "Gegen die Wand (Elytren)", color: "var(--diamond)" },
  { key: "fire", label: "Feuer und Lava", color: "var(--gold)" },
  { key: "water", label: "Ertrunken", color: "#3b6fd8" },
  { key: "other", label: "Sonstiges", color: "#9a9aa6" },
];

export interface Death {
  id: string;
  at: number;
  player: string;
  /** Anzahl (Tode ohne Nachricht aus der Statistik können mehrere sein) */
  n: number;
  message: string | null;
  cause: DeathCause | null;
  /** Spieler, der getötet hat */
  killer: string | null;
  /** Monster, Tier oder benanntes Wesen („Zombie“, „Diener“) */
  mob: string | null;
  /** Waffe mit eigenem Namen („[Pfanne]“) */
  weapon: string | null;
  vod: string | null;
  /** Nachricht aus dem Ingame-Chat einer Stream-Aufnahme statt aus dem Feed */
  chat: boolean;
}

/** Monster und Tiere von Minecraft (deutsche Namen wie in den Todesnachrichten); andere Namen = Namensschild oder Gast */
const MOBS = new Set(
  (
    "Creeper Zombie Skelett Phantom Enderman Wüstenzombie Piglin Piglin-Barbar Zombifizierter_Piglin Hoglin Zoglin Wärter Spinne Höhlenspinne Eisbär Wither " +
    "Witherskelett Wither-Skelett Ghast Ertrunkener Schleim Magmawürfel Lohe Hexe Plünderer Diener Magier Plagegeist Verwüster Shulker Wolf Biene Lama Händlerlama " +
    "Silberfischchen Endermite Wächter Großer_Wächter Böe Sumpfskelett Eiswanderer Zombiedorfbewohner Panda Ziege Delfin Kugelfisch Eisengolem Schneegolem " +
    "Enderdrache Knarz Pillager Ravager Bogged Stray Husk Drowned Vindicator Evoker Vex Blaze"
  )
    .split(" ")
    .map((m) => m.replace(/_/g, " ")),
);

/**
 * Ursache aus der deutschen Todesnachricht (ohne den Namen des Opfers am Anfang). `killer` = Täter ist als Spieler
 * bekannt; `isPlayer` erkennt Spieler am Minecraft-Namen, wenn der Feed keinen Täter nennt.
 */
export function classify(msg: string, killer: string | null, isPlayer: (name: string) => string | null = () => null): { cause: DeathCause; killer: string | null; mob: string | null; weapon: string | null } {
  const weapon = msg.match(/ mit \[([^\]]+)\]/)?.[1] ?? null;
  let by = msg.match(/ (?:von|gegen|vor) (.+?)(?: mit | (?:erschlagen|erschossen|zerschmettert|in die Luft gesprengt|getötet|geröstet|zum Absturz verdammt|aufgespießt|erstochen|gesprengt|verbrannt|zerquetscht)|$)/)?.[1] ?? null;
  // „stürzte von Ranken ab“, „fiel von einer Leiter“: Ort, kein Täter
  if (by && (by.startsWith("[") || /^einem? /.test(by) || / ab$/.test(by) || /(?:stürzte|fiel) von /.test(msg))) by = null;
  const asPlayer = !killer && by ? isPlayer(by) : null;
  killer = killer ?? asPlayer;
  const mob = !killer && by ? by : null;
  const fromMob = mob ? (MOBS.has(mob) ? "mob" : "named") : null;
  let cause: DeathCause = "other";
  if (killer) cause = "pvp";
  else if (/aus der Welt|außerhalb dieser Welt/.test(msg)) cause = "void";
  else if (/kinetische Energie/.test(msg)) cause = "elytra";
  else if (/in die Luft gesprengt|explodiert|Explosion/.test(msg)) cause = fromMob === "named" ? "named" : "explosion";
  else if (/Höhe|Absturz|fiel |aufgeschlagen|stürzte/.test(msg)) cause = fromMob ?? "fall";
  else if (/Lava|verbrannte|Flammen|geröstet|Feuer|verbrannt|heißen Boden/.test(msg)) cause = "fire";
  else if (/ertrank|ertrunken/.test(msg)) cause = "water";
  else if (fromMob) cause = fromMob;
  return { cause, killer, mob, weapon };
}

const swr = createSwrCache("stats/deaths", { maxEntries: 2 });

export function getDeaths(): Promise<Death[]> {
  return swr("deaths", 5 * 60_000, async () => {
    const db = await getDb();
    // Minecraft-Namen der Spieler (Feed), um Täter zu erkennen, die der Feed nicht als Spieler meldet
    const names = await db.query<{ id: string; mc: string }>(
      `SELECT DISTINCT p->>'id' AS id, p->>'minecraft' AS mc FROM feed_items, LATERAL (VALUES (data->'player'), (data->'victim'), (data->'killer')) v(p)
        WHERE p IS NOT NULL AND p->>'minecraft' IS NOT NULL`,
    );
    const byMc = new Map(names.rows.map((n) => [n.mc.toLowerCase(), n.id]));
    const isPlayer = (name: string) => byMc.get(name.toLowerCase()) ?? null;
    const r = await db.query<{ id: string; at: Date; player: string; delta: number | null; meta: Record<string, string | number | boolean | null> | null }>(
      `SELECT id, at, player, delta, meta FROM events WHERE type = 'death' AND player IS NOT NULL ORDER BY at`,
    );
    return r.rows.map((row) => {
      const m = row.meta ?? {};
      const message = typeof m.deathMessage === "string" ? m.deathMessage : null;
      const killer = typeof m.killerId === "string" && m.killerId !== row.player ? m.killerId : null;
      // Nachricht ohne den Namen des Opfers am Anfang
      const text = message ? message.replace(/^\S+\s/, "") : null;
      const c = text ? classify(text, killer, isPlayer) : null;
      return {
        id: String(row.id),
        // Chat kennt den Moment genauer als die Abfrage der Statistik
        at: typeof m.chatAt === "string" ? Date.parse(m.chatAt) : row.at.getTime(),
        player: row.player,
        n: message ? 1 : Math.max(1, row.delta ?? 1),
        message: text,
        cause: c?.cause ?? null,
        killer: c?.killer ?? killer,
        mob: c?.mob ?? null,
        weapon: c?.weapon ?? null,
        vod: typeof m.chatVodUrl === "string" ? viaMoment(m.chatVodUrl, EVENT_LEAD_S) : typeof m.vodUrl === "string" ? viaMoment(m.vodUrl, EVENT_LEAD_S) : null,
        chat: m.deathSource === "chat",
      };
    });
  });
}
