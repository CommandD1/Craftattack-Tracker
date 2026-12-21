import { MC_ICONS } from "@/lib/ui/mcIcons";

/**
 * Ingame-Bild eines Blocks, Mobs oder Tiers (Textur aus /mc), sonst die Anfangsbuchstaben. Überall gleich: Ereignisse,
 * Item-Auswahl auf /bestenlisten und /graph, Kennzahl-Chips im Graphen.
 */
export function McIcon({ k, name, size = 20, className = "mc-ico" }: { k: string; name: string; size?: number; className?: string }) {
  return MC_ICONS.has(k) ? (
    <img className={className} src={`/mc/${k}.png`} alt={name} title={name} width={size} height={size} loading="lazy" />
  ) : (
    <span className={`${className} ${className}--txt`} aria-hidden="true">
      {name.slice(0, 2)}
    </span>
  );
}
