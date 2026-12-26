#!/usr/bin/env node
/**
 * Item-Bilder für die Ereignisse mit Items (lib/events/eventItems.ts) aus dem Minecraft-Katalog
 * (~/minecraft-katalog/site/icons, aus den offiziellen Mojang-Dateien gerendert) nach public/mc/<key>.png kopieren und
 * die Liste vorhandener Bilder in lib/ui/mcIcons.ts schreiben. Kopiert alle Keys, die je in den Top-Listen standen
 * (player_top_history, players.detail), dazu alle Spawn-Eier (als Mob-Key) und alle reinen Block-Bilder.
 *
 *   DATABASE_URL=… node scripts/mc-icons.mjs ~/minecraft-katalog/build/icons128
 *   (128 px: im Katalog `SIZE=128 OUT=build/icons128 node scripts/render-icons.mjs`; verkleinert angezeigt, daher ohne `pixelated`)
 *
 * Danach committen. Fehlt für einen Key ein Bild, zeigt die Seite nur den Namen.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const SRC = process.argv[2] ?? join(process.env.HOME, "minecraft-katalog/site/icons");
const OUT = "public/mc";
mkdirSync(OUT, { recursive: true });

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const keys = new Set(
  (
    await client.query(`
      SELECT DISTINCT k2 AS key FROM player_top_history, jsonb_each(tops) l(k, v), jsonb_object_keys(v) k2
      UNION SELECT DISTINCT e->>'key' FROM players, jsonb_each(detail->'tops') l(k, v), jsonb_array_elements(v) e`)
  ).rows.map((r) => r.key),
);
await client.end();

const items = join(SRC, "item");
const blocks = join(SRC, "block");
for (const f of readdirSync(items)) if (f.endsWith("_spawn_egg.png")) keys.add(f.replace("_spawn_egg.png", ""));
for (const f of readdirSync(blocks)) if (f.endsWith(".png")) keys.add(f.slice(0, -4));

const have = [];
for (const key of [...keys].sort()) {
  if (!/^[a-z0-9_]+$/.test(key)) continue;
  const src = [join(items, `${key}.png`), join(blocks, `${key}.png`), join(items, `${key}_spawn_egg.png`)].find(existsSync);
  if (!src) continue;
  copyFileSync(src, join(OUT, `${key}.png`));
  have.push(key);
}
writeFileSync(
  "lib/ui/mcIcons.ts",
  `/** Keys mit Bild unter /mc/<key>.png (128 px) (erzeugt von scripts/mc-icons.mjs, nicht von Hand ändern) */\nexport const MC_ICONS = new Set<string>(${JSON.stringify(have)});\n`,
);
console.log(`${have.length} Bilder, ${keys.size - have.length} Keys ohne Bild`);
