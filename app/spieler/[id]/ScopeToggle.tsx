import { SegLinks } from "@/components/Seg";
import { SCOPE_HINT, SCOPE_LABEL, type Scope } from "@/lib/players/craftScope";

/**
 * Auswahl „CraftAttack / Alles“ (lib/players/craftScope.ts) als zwei Links; steht als `?wo=alles` in der Adresse,
 * CraftAttack ist der Standard. `hash` springt zurück zum Abschnitt.
 */
export function ScopeToggle({ path, scope, hash, keep }: { path: string; scope: Scope; hash?: string; keep?: Record<string, string | undefined> }) {
  const href = (sc: Scope) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(keep ?? {})) if (v && k !== "wo") q.set(k, v);
    if (sc === "alles") q.set("wo", "alles");
    const s = q.toString();
    return `${path}${s ? `?${s}` : ""}${hash ? `#${hash}` : ""}`;
  };
  return (
    <SegLinks label="Daten" caption="Daten" className="scope-toggle" items={(["ca", "alles"] as const).map((sc) => ({ key: sc, label: SCOPE_LABEL[sc], hint: SCOPE_HINT[sc] }))} value={scope} href={href} scroll={false} replace />
  );
}
