import { ADV_SOURCE_HINT, ADV_SOURCE_LABEL, type AdvSource } from "@/lib/players/advancements";
import { SOURCE_ICON } from "./advSourceIcons";

/** Woher ein Fortschritt bekannt ist: je Quelle ein Symbol, die Erklärung im Tooltip (Profil, /fortschritte) */
export function AdvSourceLegend({ counts }: { counts?: Partial<Record<AdvSource, number>> }) {
  return (
    <span className="adv-src-legend">
      {(Object.keys(ADV_SOURCE_LABEL) as AdvSource[]).map((k) => {
        const Icon = SOURCE_ICON[k];
        return (
          <span key={k} className={`adv-src adv-src--${k}`} title={ADV_SOURCE_HINT[k]}>
            <Icon size={14} aria-hidden /> {ADV_SOURCE_LABEL[k]}
            {counts?.[k] !== undefined && <b className="num"> {counts[k]}</b>}
          </span>
        );
      })}
    </span>
  );
}
