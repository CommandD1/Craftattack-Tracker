import { Circle, CircleDot, Maximize2, MousePointerClick, Users } from "lucide-react";
import { Explain } from "@/components/Explain";
import { getRaidNetwork } from "@/lib/community/raidNetwork";
import { num } from "@/lib/ui/format";
import { RaidNetz } from "./RaidNetz";

/** Abschnitt „Alle Raids auf einer Zeitleiste“ auf /raids */
export async function RaidNetzBox() {
  const data = await getRaidNetwork();
  if (!data.raids.length) return null;
  return (
    <div className="box" data-tone="white" id="netz">
      <h3 className="t-3">Alle Raids auf einer Zeitleiste</h3>
      <ul className="ctl-hints muted" aria-label="Legende und Bedienung">
        <li title="Knoten beim Raider">
          <Circle size={14} aria-hidden /> Raider
        </li>
        <li title="Knoten beim Geraideten">
          <CircleDot size={14} aria-hidden /> Geraidet
        </li>
        <li title="Lila Linie zwischen den Knoten, so dick wie die mitgebrachten Zuschauer">
          <Users size={14} aria-hidden /> Dicke = Zuschauer
        </li>
        <li title="Mausrad zoomt die Zeit, mit Umschalt die Zeilen; Ziehen verschiebt">
          <Maximize2 size={14} aria-hidden /> Rad / Ziehen
        </li>
        <li title="Klick auf einen Knoten hebt alle Streams des Streamers hervor, Klick auf einen Raid öffnet den Moment im Treffpunkt">
          <MousePointerClick size={14} aria-hidden /> Klick
        </li>
        <li>
          <Explain label="Wie das Bild aufgebaut ist">
            Knoten desselben Streams verbindet ein Strich in der Farbe des Streamers. Jeder Stream liegt auf einer Zeile, die er sich mit keinem gleichzeitigen
            Stream teilt, und kein Raid geht durch einen anderen Stream; ein Streamer kann deshalb über die Staffel auf verschiedenen Zeilen auftauchen. Namen
            erscheinen beim Überfahren. Zeigt immer alle Raids, unabhängig vom Filter oben.
          </Explain>
        </li>
      </ul>
      <RaidNetz data={data} />
      {data.crossings > 0 && (
        <p className="rn__note">
          {num(data.crossings)} von {num(data.raids.length)} Raids ließen sich nicht ohne Kreuzung mit einem anderen Stream legen.
        </p>
      )}
    </div>
  );
}
