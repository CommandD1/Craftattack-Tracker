"use client";

import { useUrlState } from "@/lib/ui/useUrlState";
import { Anchor, ArrowRight, ArrowRightLeft, DoorOpen, Link2, LogOut, Moon, Shuffle, Sparkles, Unlink, UserPlus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Head } from "@/components/Head";
import { Seg } from "@/components/Seg";
import type { StoryEvent } from "@/lib/community/groupStory";
import { GroupChip, type ChipGroup, type ChipPlayer } from "./GroupChip";

type Kind = StoryEvent["kind"];
const KIND: Record<Kind, { icon: LucideIcon; label: string; hint: string }> = {
  wechsel: { icon: ArrowRightLeft, label: "wechselt", hint: "Mindestens 4 Tage mit Kontakt in der alten und in der neuen Gruppe" },
  neu: { icon: UserPlus, label: "findet eine Gruppe", hint: "Kam nach dem Start dazu und hatte an mindestens 4 Tagen Kontakt mit dieser Gruppe" },
  verlassen: { icon: LogOut, label: "verlässt die Gruppe", hint: "Spielt weiter, hatte danach aber keinen Kontakt mehr mit der Gruppe, obwohl sie aktiv blieb" },
  weg: { icon: DoorOpen, label: "ist weg", hint: "Seitdem nicht mehr auf dem Server, die Gruppe machte weiter" },
  kern: { icon: Anchor, label: "wird Kern", hint: "Vorher viel mit anderen Gruppen unterwegs, jetzt fast nur noch mit der eigenen" },
  springer: { icon: Shuffle, label: "wird Springer", hint: "Vorher fast nur mit der eigenen Gruppe, jetzt überwiegend mit anderen" },
  zusammen: { icon: Link2, label: "finden sich", hint: "Mindestens 30 % der Kontakte einer Gruppe entfallen auf die andere" },
  getrennt: { icon: Unlink, label: "trennen sich", hint: "Kaum noch Kontakt untereinander, beide Gruppen sind weiter aktiv" },
  entsteht: { icon: Sparkles, label: "entsteht", hint: "Zum ersten Mal mindestens 3 Mitglieder an einem Tag zusammen" },
  schlaeft: { icon: Moon, label: "schläft ein", hint: "Danach waren nie wieder 3 Mitglieder an einem Tag zusammen" },
};
const FILTERS = [
  { key: "alles", label: "Alles", kinds: Object.keys(KIND) as Kind[] },
  { key: "spieler", label: "Spieler", kinds: ["wechsel", "neu", "verlassen", "weg"] as Kind[] },
  { key: "gruppen", label: "Gruppen", kinds: ["zusammen", "getrennt", "entsteht", "schlaeft"] as Kind[] },
  { key: "rollen", label: "Kern / Springer", kinds: ["kern", "springer"] as Kind[] },
] as const;
const FIRST = 12;

/** Was passiert ist, neueste zuerst; mit gewähltem Spieler nur seine Ereignisse */
export function StoryFeed({ events, days, groups, players, player }: { events: StoryEvent[]; days: string[]; groups: ChipGroup[]; players: Record<string, ChipPlayer>; player: string | null }) {
  const [filter, setFilter] = useUrlState<(typeof FILTERS)[number]["key"]>("filter", "alles", FILTERS.map((f) => f.key));
  const [all, setAll] = useState(false);
  const kinds = FILTERS.find((f) => f.key === filter)!.kinds;
  const list = events.filter((e) => (player ? "player" in e && e.player === player : kinds.includes(e.kind))).reverse();
  const shown = all || player ? list : list.slice(0, FIRST);
  if (player && !list.length) return null;
  return (
    <div className="gs-feed">
      {!player && (
        <Seg
          label="Ereignisse"
          items={FILTERS.map((f) => ({ key: f.key, label: `${f.label} ${events.filter((e) => f.kinds.includes(e.kind)).length}` }))}
          value={filter}
          onPick={(k) => {
            setFilter(k);
            setAll(false);
          }}
        />
      )}
      <ol>
        {shown.map((e) => {
          const { icon: Icon, label, hint } = KIND[e.kind];
          const p = "player" in e ? players[e.player] : null;
          const pct = (v: number) => `${Math.round(v * 100)} %`;
          return (
            <li key={`${e.kind}-${e.day}-${p?.id ?? ""}-${"from" in e ? e.from : ""}-${"to" in e ? e.to : ""}`} data-kind={e.kind}>
              <span className="gs-feed__top">
                <Icon size={16} aria-hidden /> <time>{days[e.day]}</time>
              </span>
              <span className="gs-feed__what" title={hint}>
                {p ? (
                  <Link href={`/gruppen?spieler=${encodeURIComponent(p.id)}`} prefetch={false} scroll={false}>
                    <Head id={p.id} uuid={p.uuid} name={p.name} size={28} src={56} decorative /> <b>{p.name}</b>
                  </Link>
                ) : (
                  <GroupChip g={groups["from" in e ? e.from : 0]} />
                )}{" "}
                {!p && "to" in e && (
                  <>
                    <span aria-hidden>+</span> <GroupChip g={groups[e.to]} />{" "}
                  </>
                )}
                <span>{label}</span>
              </span>
              {p && (
                <span className="gs-feed__groups">
                  {"from" in e && <GroupChip g={groups[e.from]} />}
                  {e.kind === "wechsel" && <ArrowRight size={16} aria-label="nach" />}
                  {"to" in e && <GroupChip g={groups[e.to]} />}
                  {(e.kind === "kern" || e.kind === "springer") && (
                    <span className="num" title="Anteil der Kontakte in der eigenen Gruppe, vorher und nachher">
                      {pct(e.before)} → {pct(e.after)}
                    </span>
                  )}
                </span>
              )}
              {e.kind === "zusammen" && <span className="gs-feed__groups">{e.until >= days.length - 1 ? "bis heute" : `bis ${days[e.until]}`}</span>}
            </li>
          );
        })}
      </ol>
      {shown.length < list.length && (
        <button type="button" className="linkbtn" onClick={() => setAll(true)}>
          Alle {list.length} zeigen
        </button>
      )}
    </div>
  );
}
