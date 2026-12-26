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

/**
 * Kategorien der Ebene „Baustellen“ (gebaut und abgebaut in einer Ansicht, Nutzer 26.12.): Blockart → Gruppe mit Farbe.
 * Gebaut aus den Top 10 „platziert“, abgebaut aus RESOURCE; die erste passende Gruppe gewinnt. „Sonstiges“ = bekannte
 * Blockart ohne Gruppe, „Art unbekannt“ = Gebiet ohne genug bekannte Blockarten (Top 10 erst seit 21.10.).
 */
/** HSL → #rrggbb (zum Mischen der Farben) */
function hsl(h: number, sat: number, l: number) {
  const a = (sat / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
export type BuildCat = { key: string; label: string; side: "p" | "b"; color: string; test?: (b: string) => boolean; /** Blöcke als Bild der Gruppe (Texturen unter /mc) */ icons?: string[] };
const WOOD = /(oak|spruce|birch|jungle|acacia|mangrove|cherry|bamboo|crimson|warped|poplar)_|_(log|wood|stem|hyphae|planks)$|bookshelf|barrel|crafting_table|ladder|scaffolding|chest$/;
const RES_ICONS: Record<string, string[]> = {
  netherit: ["nether_quartz_ore"],
  erz: ["deepslate_diamond_ore", "coal_ore"],
  holz: ["oak_log"],
  ernte: ["wheat", "carrots"],
  sand: ["sand", "gravel"],
  terrakotta: ["red_terracotta"],
  eis: ["packed_ice", "snow_block"],
  stein: ["stone", "deepslate"],
  nether: ["netherrack", "basalt"],
  erde: ["grass_block", "dirt"],
};
export const PLACED_CATS: BuildCat[] = [
  { key: "p-glas", label: "Glas", side: "p", color: "#7fd8f0", test: (b) => b.includes("glass"), icons: ["glass", "tinted_glass"] },
  { key: "p-licht", label: "Licht", side: "p", color: "#ffe066", test: (b) => /torch|lantern|lamp|glowstone|froglight|candle|shroomlight|end_rod|campfire/.test(b), icons: ["lantern", "torch"] },
  { key: "p-technik", label: "Technik und Metall", side: "p", color: "#e8453c", test: (b) => /redstone|piston|observer|hopper|repeater|comparator|rail|dispenser|dropper|lever|button|pressure_plate|note_block|target|daylight|furnace|smoker|crafter|tnt|lectern|composter|iron_|gold_block|copper|chain|anvil|bell$/.test(b), icons: ["redstone_lamp", "observer"] },
  { key: "p-farbe", label: "Beton, Wolle, Terrakotta", side: "p", color: "#e05bd0", test: (b) => /concrete|wool|carpet|terracotta|banner|bed$/.test(b), icons: ["red_concrete", "white_wool"] },
  { key: "p-ernte", label: "Pflanzen und Farm", side: "p", color: "#7ccf3a", test: (b) => /sapling|propagule|flower|tulip|rose|daisy|orchid|allium|bluet|poppy|dandelion|lilac|peony|leaves|wheat|carrots|potatoes|beetroot|farmland|sugar_cane|kelp|melon|pumpkin|cactus|vine|lily|azalea|moss|seagrass|bush|nether_wart$|mushroom$|fern|dripleaf|spore/.test(b), icons: ["oak_sapling", "wheat"] },
  { key: "p-holz", label: "Holz", side: "p", color: "#b07a3c", test: (b) => WOOD.test(b), icons: ["oak_planks", "spruce_log"] },
  { key: "p-erde", label: "Erde, Sand, Kies", side: "p", color: "#8a6a4a", test: (b) => /^(dirt|coarse_dirt|grass_block|podzol|mud|rooted_dirt|clay|sand|red_sand|gravel|dirt_path|mycelium|snow|snow_block|ice|packed_ice|blue_ice)$/.test(b), icons: ["dirt", "sand"] },
  { key: "p-stein", label: "Stein und Ziegel", side: "p", color: "#8f96a8", test: (b) => /stone|brick|deepslate|tuff|andesite|diorite|granite|blackstone|quartz|prismarine|basalt|calcite|purpur|obsidian|cobble|sandstone|netherrack|end_stone|mud_bricks|dripstone|magma|sculk|sulfur|cinnabar/.test(b), icons: ["stone_bricks", "bricks"] },
  { key: "p-sonst", label: "Sonstiges gebaut", side: "p", color: "#c9b48a", icons: ["chest"] },
  { key: "p-unbekannt", label: "Gebaut, Art unbekannt", side: "p", color: "#f2c14e" },
];
export const BROKEN_CATS: BuildCat[] = [
  ...RESOURCE.map((r) => ({ icons: RES_ICONS[r.key], key: `b-${r.key}`, label: r.key === "erz" || r.key === "netherit" ? r.label : `${r.label} abgebaut`, side: "b" as const, color: hsl(r.hue, 80, 52), test: r.test as (b: string) => boolean })),
  { key: "b-sonst", label: "Sonstiges abgebaut", side: "b", color: "#5a8fa8", icons: ["chest"] },
  { key: "b-unbekannt", label: "Abgebaut, Art unbekannt", side: "b", color: "#3fa7d6" },
];
export const BUILD_CATS: BuildCat[] = [...PLACED_CATS, ...BROKEN_CATS];
export const CAT_UNKNOWN = { p: BUILD_CATS.findIndex((c) => c.key === "p-unbekannt"), b: BUILD_CATS.findIndex((c) => c.key === "b-unbekannt") };
const CAT_OTHER = { p: BUILD_CATS.findIndex((c) => c.key === "p-sonst"), b: BUILD_CATS.findIndex((c) => c.key === "b-sonst") };
/** Kategorie-Index (BUILD_CATS) einer Blockart */
export function catOf(side: "p" | "b", block: string): number {
  const i = BUILD_CATS.findIndex((c) => c.side === side && c.test?.(block));
  return i >= 0 ? i : CAT_OTHER[side];
}
