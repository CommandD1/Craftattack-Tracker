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
      <p className="muted">
        Jeder Raid hat zwei Knoten, einen beim Raider (Ring) und einen beim Geraideten (Punkt), verbunden durch eine lila Linie, so dick wie die Zuschauer, die er
        mitbringt. Knoten desselben Streams verbindet ein Strich in der Farbe des Streamers. Jeder Stream liegt auf einer Zeile, die er sich mit keinem gleichzeitigen
        Stream teilt, und kein Raid geht durch einen anderen Stream; ein Streamer kann deshalb über die Staffel auf verschiedenen Zeilen auftauchen. Namen erscheinen
        beim Überfahren. Mausrad zoomt die Zeit (mit Umschalt die Zeilen), Ziehen verschiebt, ein Klick auf einen Knoten hebt alle Streams des Streamers hervor, ein
        Klick auf einen Raid öffnet den Moment im Treffpunkt. Zeigt immer alle Raids, unabhängig vom Filter oben.
      </p>
      <RaidNetz data={data} />
      {data.crossings > 0 && (
        <p className="rn__note">
          {num(data.crossings)} von {num(data.raids.length)} Raids ließen sich nicht ohne Kreuzung mit einem anderen Stream legen.
        </p>
      )}
    </div>
  );
}
