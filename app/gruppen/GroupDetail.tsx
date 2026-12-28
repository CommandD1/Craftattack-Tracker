import type { CSSProperties } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Head } from "@/components/Head";
import { TeamBoard } from "@/components/team/TeamBoard";
import type { ActiveGroup } from "@/lib/community/groupActivity";
import type { TeamBoardData } from "@/lib/community/teamBoard";
import { playerHref } from "@/lib/ui/playerHref";
import { Axis, Bars, Cells, type Slot } from "./GroupBars";
import { GroupChip, type ChipGroup, type ChipPlayer } from "./GroupChip";

/** Eine Gruppe im Einzelnen: wer an welchem Tag dabei war und ihre Auswertung im Vergleich */
export function GroupDetail({ group, chip, person, slots, days, board, player, close, children }: { group: ActiveGroup; chip: ChipGroup; person: (id: string) => ChipPlayer; slots: Slot[]; days: string[]; board: TeamBoardData | null; player: string | null; close: string; /** Ereignisse der Gruppe */ children: React.ReactNode }) {
  const name = (id: string) => person(id).name;
  return (
    <section className="gd" id="gruppe" style={{ "--ga-c": chip.color, "--g": chip.color } as CSSProperties} aria-label={`Gruppe ${chip.members.slice(0, 2).map((m) => m.name).join(", ")}`}>
      <div className="gd-head">
        <GroupChip g={chip} />
        <Link href={close} scroll={false} prefetch={false} title="Gruppe schließen">
          <X size={18} aria-hidden /> Schließen
        </Link>
      </div>
      {children}
      <h3>Wer war wann dabei?</h3>
      <div className="gd-days">
        <span />
        <Axis slots={slots} days={days} every={14} />
        <span className="gd-all">Alle {group.members.length}</span>
        <Bars group={group} slots={slots} name={name} label="Aktivität je Tag" />
        {[...group.members, ...group.guests].map((id, i) => (
          <div key={id} className={`gd-row${id === player ? " ga-row--me" : ""}${i >= group.members.length ? " ga-row--guest" : ""}`}>
            <Link className="ga-member" href={playerHref(id)} prefetch={false}>
              <Head id={id} uuid={person(id).uuid} name={name(id)} size={20} src={40} decorative /> <span>{name(id)}</span>
              {i >= group.members.length && <em title="Kein festes Mitglied, aber mindestens 3 Wochen am Stück vor allem mit dieser Gruppe in Kontakt">Gast</em>}
            </Link>
            <Cells id={id} group={group} slots={slots} name={name} />
          </div>
        ))}
      </div>
      {board && (
        <>
          <h3>Auswertung</h3>
          <TeamBoard key={chip.members[0].id} d={board} others="Gruppen" />
        </>
      )}
    </section>
  );
}
