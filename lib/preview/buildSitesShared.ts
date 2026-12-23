/** Baustellen-Karte, gemeinsam für Server und Karte */

/** „Nur Abbau“: gebaut höchstens so viel im Verhältnis zum Abbau */
export const MINE_RATIO = 0.1;
/** Kantenlänge (Blöcke) eines Abbaugebiets; auch Raster der Blockarten aus den Top 10 */
export const MINE = 64;

/**
 * Art der Ressource aus den abgebauten Blockarten (Top 10 der Spieler). Reihenfolge = Vorrang bei Erzen: schon wenige
 * Erze machen ein Gebiet zum Erzabbau, sonst zählt die größte Gruppe.
 */
export const RESOURCE = [
  { key: "netherit", label: "Netherit", hue: 300, test: (b: string) => b === "ancient_debris" },
  { key: "erz", label: "Erze", hue: 175, test: (b: string) => b.endsWith("_ore") },
  { key: "holz", label: "Holz", hue: 28, test: (b: string) => /_(log|stem|wood|leaves|hyphae)$|^mangrove_roots$/.test(b) },
  { key: "ernte", label: "Ernte", hue: 100, test: (b: string) => /^(wheat|carrots|potatoes|beetroots|sugar_cane|bamboo|melon|pumpkin|kelp|kelp_plant|nether_wart|cactus|cocoa|sweet_berry_bush|torchflower_crop|pitcher_crop)$/.test(b) },
  { key: "sand", label: "Sand und Kies", hue: 52, test: (b: string) => /^(sand|red_sand|sandstone|red_sandstone|gravel|suspicious_sand)$/.test(b) },
  { key: "terrakotta", label: "Terrakotta", hue: 8, test: (b: string) => b.endsWith("terracotta") },
  { key: "eis", label: "Eis und Schnee", hue: 215, test: (b: string) => /^(ice|packed_ice|blue_ice|snow|snow_block|powder_snow)$/.test(b) },
  { key: "stein", label: "Stein", hue: 255, test: (b: string) => /^(stone|deepslate|tuff|andesite|diorite|granite|cobblestone|cobbled_deepslate|calcite|dripstone_block|smooth_basalt|end_stone)$/.test(b) },
  { key: "nether", label: "Netherrack", hue: 340, test: (b: string) => /^(netherrack|basalt|blackstone|soul_sand|soul_soil|magma_block)$/.test(b) },
  { key: "erde", label: "Erde", hue: 140, test: (b: string) => /^(dirt|grass_block|short_grass|tall_grass|coarse_dirt|podzol|mud|rooted_dirt|clay|moss_block|mycelium|dirt_path)$/.test(b) },
] as const;
/** Erze und Netherit gewinnen schon ab diesem Anteil der bekannten Blöcke */
const RARE_SHARE = 0.01;

/** Gruppen-Index (RESOURCE) aus Blockart → Anzahl; -1 ohne Zuordnung */
export function resourceOf(blocks: [string, number][]): number {
  const sum = new Array<number>(RESOURCE.length).fill(0);
  let all = 0;
  for (const [b, n] of blocks) {
    all += n;
    const g = RESOURCE.findIndex((r) => r.test(b));
    if (g >= 0) sum[g] += n;
  }
  if (!all) return -1;
  if (sum[0] >= all * RARE_SHARE) return 0;
  if (sum[1] >= all * RARE_SHARE) return 1;
  let best = -1;
  for (let g = 2; g < sum.length; g++) if (sum[g] > 0 && (best < 0 || sum[g] > sum[best])) best = g;
  return best;
}
