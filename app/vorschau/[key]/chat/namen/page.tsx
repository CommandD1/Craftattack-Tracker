import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { previewGate } from "@/lib/preview";
import { loadChatNames, type ChatNames } from "@/lib/chatNames";
import { loadTracker } from "@/lib/data";
import { num } from "@/lib/format";
import { NameList } from "./NameList";
import "../../../../youtube/youtube.css";

export const metadata: Metadata = { title: "Ingame-Namen" };

const when = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const KIND: Record<string, string> = { chat: "Nachricht", advancement: "Erfolg", join: "Beitritt", leave: "Abgang", death: "Tod", waypoint: "Wegpunkt" };

/** Für den Browser nur, was die Liste zeigt: 3 Schreibweisen, 3 „auch bei“, ohne Ereignisarten */
const slim = (d: ChatNames): ChatNames => ({
  made: d.made,
  players: d.players.map((p) => ({ ...p, names: p.names.map((n) => ({ ...n, raws: n.raws.slice(0, 3), also: n.also.slice(0, 3), kinds: {} })) })),
});

async function Inner(props: PageProps<"/vorschau/[key]/chat/namen">) {
  const root = await previewGate(props.params);
  const [data, { state }] = await Promise.all([loadChatNames(), loadTracker()]);
  const players = Object.values(state.players)
    .map((p) => ({ id: p.id, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const name = (id: string) => state.players[id]?.name ?? id;
  return (
    <div className="cq">
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">
            Vorschau · <Link href={`${root}/chat`}>Ingame-Chat</Link> · <Link href={`${root}/chat/qualitaet`}>Qualität</Link>
          </p>
          <h1>Ingame-Namen</h1>
          <p className="lead">
            Welche gelesenen Namen welchem Spieler zugeordnet sind. Die Texterkennung verwechselt ähnliche Zeichen (m/n, l/i, 0/O …); diese Varianten sind
            zusammengelegt. Eine Regel gilt für alle Lesungen dieses Namens, auch künftige, und wirkt nach der nächsten Chat-Auswertung.
            {data ? ` Stand ${when.format(new Date(data.made))} Uhr.` : ""}
          </p>
        </div>
      </section>
      <section className="block">
        <div className="wrap">
          {data ? <NameList data={slim(data)} players={players} endpoint={`${root}/chat/namen/daten`} /> : <p>Noch keine Daten (scripts/chat/export-chat-names.mjs).</p>}
        </div>
      </section>
      {data?.mixed && data.mixedStats && (
        <section className="block" data-tone="paper">
          <div className="wrap">
            <h2 className="t-2">Zusammengelegte Ereignisse verschiedener Spieler</h2>
            <p className="yt-lead">
              Schreiben viele gleichzeitig dasselbe („liege wie“, „vote …“), legt die Auswertung die Lesungen zu einem Ereignis zusammen, obwohl sie von verschiedenen
              Spielern stammen. Betroffen: {num(data.mixedStats.mixed)} von {num(data.mixedStats.events)} mehrfach gelesenen Ereignissen, darin etwa{" "}
              {num(data.mixedStats.lost)} Nachrichten anderer Spieler. Das ist ein Fehler der Zusammenfassung, keine Namensfrage – eine Regel hilft hier nicht.
            </p>
            <div className="yt-scroll">
              <table className="yt-table">
                <thead>
                  <tr>
                    <th>Zeit</th>
                    <th>Art</th>
                    <th>Text</th>
                    <th>gezählt für</th>
                    <th>gelesene Spieler (Lesungen)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.mixed.slice(0, 40).map((m) => (
                    <tr key={m.id}>
                      <td>{when.format(new Date(m.at))}</td>
                      <td>{KIND[m.kind] ?? m.kind}</td>
                      <td>{m.text}</td>
                      <td>
                        <b>{name(m.player)}</b>
                      </td>
                      <td>
                        <small>{m.who.map(([p, c]) => `${name(p)} ${c}`).join(", ")}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/chat/namen">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Ingame-Namen" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
