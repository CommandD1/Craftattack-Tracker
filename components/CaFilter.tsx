import { SegLinks } from "@/components/Seg";
import { CA_HINT, CA_LABEL, CA_MODES, caParam, type CaMode } from "@/lib/players/onlineSpans";

/**
 * Auswahl „CraftAttack / Alles“ für Zuschauer und Raids (Verbindungen hat dieselbe Auswahl in der Seitenleiste). Steht
 * als `?ca=alle|beide` in der Adresse (ohne = CraftAttack); die Reiter der Community behalten sie beim Wechsel (components/layout/NavLinks.tsx).
 */
export function CaFilter({ path, sp, mode }: { path: string; sp: Record<string, string | string[] | undefined>; mode: CaMode }) {
  const href = (m: CaMode) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "ca" && k !== "server") q.set(k, v);
    if (caParam(m)) q.set("ca", caParam(m));
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
  return (
    <div className="ca-filter">
      <span className="ca-filter__label">Daten</span>
      <SegLinks label="Daten" items={CA_MODES.map((m) => ({ key: m, label: CA_LABEL[m], hint: CA_HINT[m] }))} value={mode} href={href} scroll={false} replace />
    </div>
  );
}
