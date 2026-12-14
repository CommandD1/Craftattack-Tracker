import { Hand, Maximize2, MousePointer2, MousePointerClick, UserRound } from "lucide-react";

/** Bedienung eines Netzes als Icon-Reihe statt Satz; was genau passiert, steht im Tooltip */
export function ControlHints({ hover, click }: { hover: string; click: string }) {
  const items = [
    { I: MousePointer2, short: "Überfahren", tip: hover },
    { I: MousePointerClick, short: "Klick", tip: click },
    { I: UserRound, short: "Rechtsklick", tip: "Rechtsklick öffnet das Profil" },
    { I: Hand, short: "Ziehen", tip: "Ziehen verschiebt die Ansicht" },
    { I: Maximize2, short: "Strg + Rad", tip: "Strg + Mausrad zoomt" },
  ];
  return (
    <ul className="ctl-hints muted" aria-label="Bedienung">
      {items.map(({ I, short, tip }) => (
        <li key={short} title={tip}>
          <I size={14} aria-hidden /> {short}
        </li>
      ))}
    </ul>
  );
}
