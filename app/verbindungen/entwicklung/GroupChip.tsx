import type { CSSProperties } from "react";
import { Head } from "@/components/Head";

export interface ChipPlayer {
  id: string;
  name: string;
  uuid: string | null;
}
export interface ChipGroup {
  color: string;
  members: ChipPlayer[];
}

/** Eine feste Gruppe als Marke: Farbe, zwei Köpfe, zwei Namen */
export function GroupChip({ g, short }: { g: ChipGroup | undefined; short?: boolean }) {
  if (!g) return <span className="gs-chip gs-chip--none">ohne Gruppe</span>;
  const top = g.members.slice(0, 2);
  return (
    <span className="gs-chip" style={{ "--g": g.color } as CSSProperties} title={`Gruppe: ${g.members.map((m) => m.name).join(", ")}`}>
      {top.map((m) => (
        <Head key={m.id} id={m.id} uuid={m.uuid} name={m.name} size={18} src={36} decorative />
      ))}
      <span>{top.slice(0, short ? 1 : 2).map((m) => m.name).join(", ")}</span>
    </span>
  );
}
