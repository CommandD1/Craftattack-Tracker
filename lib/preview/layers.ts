import "server-only";
import { getNetworkSummary, type NetworkScope } from "../community/networkSummary";
import { getWorldTravel } from "../world/worldTravel";
import { createSwrCache } from "../core/swrCache";

/**
 * Schichten (/vorschau/<key>/schichten): jede Verbindungsart zweier Spieler einzeln, um zu sehen, wo sie auseinandergehen –
 * reden viel im Voicechat, treffen sich aber nie in der Welt; raiden sich, spielen aber nie zusammen …
 *
 * Werte je Paar in der eigenen Einheit (Stunden, Anzahl, Tage). Vergleichbar macht sie der Rang: Anteil der Paare mit
 * Verbindung dieser Art, die schwächer sind (0 = keine Verbindung dieser Art, 1 = stärkstes Paar). Treffen in der Welt
 * aus den Minimap-Koordinaten (lib/world/worldTravel.ts), alles andere aus dem Staffel-Netz von /verbindungen, wahlweise nur
 * während CraftAttack oder alles.
 * Treffen und Voicechat sieht man nur, solange jemand mit Koordinaten bzw. Voicechat-Anzeige live war.
 */
export const LAYERS = ["welt", "voice", "costream", "shared", "raid", "msgs", "title", "clan"] as const;
export type Layer = (typeof LAYERS)[number];

export const LAYER_INFO: Record<Layer, { label: string; color: string; unit: string }> = {
  welt: { label: "In der Welt", color: "var(--grass)", unit: "Std nah beieinander" },
  voice: { label: "Voicechat", color: "var(--amethyst)", unit: "Std in einer Gruppe" },
  costream: { label: "Gemeinsam gestreamt", color: "var(--redstone)", unit: "Std" },
  shared: { label: "Geteilter Chat", color: "var(--diamond)", unit: "Std" },
  raid: { label: "Raids", color: "var(--twitch)", unit: "Raids" },
  msgs: { label: "Chat-Nachrichten", color: "var(--gold)", unit: "Nachrichten" },
  title: { label: "Im Titel", color: "var(--pink)", unit: "Std im Titel" },
  clan: { label: "Clantag", color: "var(--dirt)", unit: "Tage" },
};

export interface LayerPair {
  a: string;
  b: string;
  /** Wert je Schicht (Reihenfolge LAYERS) */
  v: number[];
  /** Rang je Schicht 0–1 */
  r: number[];
}

export interface Layers {
  pairs: LayerPair[];
  /** Rangkorrelation (Spearman) der Schichten über alle Paare mit irgendeiner Verbindung, [i·L + j] */
  corr: number[];
  /** Stunden mit lesbaren Koordinaten je Spieler (ohne sie kann es kein Treffen geben) */
  seen: Record<string, number>;
}

const swr = createSwrCache("preview/layers", { maxEntries: 2, idleMs: 2 * 3600_000 });

/** `ca`: nur, was geschah, während mindestens einer der beiden auf CraftAttack war; `alles`: alle Twitch-Daten (wie /verbindungen) */
export function getLayers(scope: NetworkScope): Promise<Layers> {
  return swr(scope, 30 * 60_000, () => compute(scope));
}

async function compute(scope: NetworkScope): Promise<Layers> {
  const [net, travel] = await Promise.all([getNetworkSummary(scope), getWorldTravel()]);
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const map = new Map<string, LayerPair>();
  const get = (a: string, b: string) => {
    const k = key(a, b);
    let p = map.get(k);
    if (!p) map.set(k, (p = { a: a < b ? a : b, b: a < b ? b : a, v: LAYERS.map(() => 0), r: LAYERS.map(() => 0) }));
    return p;
  };
  for (const e of net.edges) {
    const p = get(e.a, e.b);
    p.v[1] = (e.voiceSeconds ?? 0) / 3600;
    p.v[2] = (e.costreamSeconds ?? 0) / 3600;
    p.v[3] = e.chatSeconds / 3600;
    p.v[4] = e.raidsAB + e.raidsBA;
    p.v[5] = e.msgsAB + e.msgsBA;
    p.v[6] = (e.titleAB + e.titleBA) / 3600;
    p.v[7] = e.clanDays ?? 0;
  }
  for (const m of travel?.meets ?? []) get(m.a, m.b).v[0] = m.hours;
  const pairs = [...map.values()].filter((p) => p.v.some((x) => x > 0));
  // Rang je Schicht unter den Paaren mit Wert > 0
  LAYERS.forEach((_, i) => {
    const has = pairs.filter((p) => p.v[i] > 0).sort((x, y) => x.v[i] - y.v[i]);
    has.forEach((p, k) => (p.r[i] = (k + 1) / has.length));
  });
  // Spearman über alle Paare (0 zählt als niedrigster Rang)
  const L = LAYERS.length;
  const ranks = LAYERS.map((_, i) => {
    const idx = pairs.map((_, k) => k).sort((x, y) => pairs[x].v[i] - pairs[y].v[i]);
    const r = new Float64Array(pairs.length);
    for (let s = 0; s < idx.length; ) {
      let t = s;
      while (t + 1 < idx.length && pairs[idx[t + 1]].v[i] === pairs[idx[s]].v[i]) t++;
      for (let u = s; u <= t; u++) r[idx[u]] = (s + t) / 2;
      s = t + 1;
    }
    return r;
  });
  const corr: number[] = [];
  for (let i = 0; i < L; i++)
    for (let j = 0; j < L; j++) {
      const a = ranks[i], b = ranks[j], n = a.length;
      let ma = 0, mb = 0;
      for (let k = 0; k < n; k++) {
        ma += a[k];
        mb += b[k];
      }
      ma /= n;
      mb /= n;
      let sab = 0, saa = 0, sbb = 0;
      for (let k = 0; k < n; k++) {
        const x = a[k] - ma, y = b[k] - mb;
        sab += x * y;
        saa += x * x;
        sbb += y * y;
      }
      corr.push(saa && sbb ? Math.round((sab / Math.sqrt(saa * sbb)) * 100) / 100 : 0);
    }
  return { pairs, corr, seen: Object.fromEntries((travel?.players ?? []).map((p) => [p.id, Math.round(p.hours)])) };
}
