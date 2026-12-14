import { BASE_PATH } from "@/lib/core/estimateMode";

/** Sprite public/fortschritt/icons.png: 16 Spalten, 64-px-Felder (Inventar-Symbole von minecraft.wiki/w/Advancement, © Mojang) */
export const SPRITE_COLS = 16;

/** Symbol eines Fortschritts (Feld `icon` aus lib/players/advancements.ts); Aussehen in app/styles/fortschritte.css */
export function AdvIcon({ index, size = 32 }: { index: number; size?: number }) {
  const f = size / 16;
  return (
    <span
      className="fstree__icon"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${BASE_PATH}/fortschritt/icons.png)`,
        backgroundSize: `${SPRITE_COLS * 16 * f}px auto`,
        backgroundPosition: `-${(index % SPRITE_COLS) * size}px -${Math.floor(index / SPRITE_COLS) * size}px`,
      }}
    />
  );
}
