import { Head } from "@/components/Head";
import type { CommunityCtx } from "./communityCtx";

/** Spieler in Tabellen: anklicken wählt ihn aus (wie im Graphen) */
export function Person({ c, id, size = 22 }: { c: CommunityCtx; id: string; size?: number }) {
  return (
    <button type="button" className="conn__person" onClick={() => c.select(id)} title={`${c.name(id)} auswählen`} data-active={c.focus === id || undefined}>
      <Head id={id} uuid={c.byId.get(id)?.uuid} name={c.name(id)} size={size} decorative /> <span>{c.name(id)}</span>
    </button>
  );
}
