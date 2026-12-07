import Link from "next/link";
import { duration, num } from "@/lib/format";
import type { GuestScan } from "@/lib/guestScan";

const when = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const time = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const KIND: Record<string, string> = { advancement: "Fortschritt", chat: "Nachricht", death: "Tod", kill: "Kill", join: "Beigetreten", leave: "Verlassen" };
const vodAt = (vod: string, s: number) => `https://www.twitch.tv/videos/${vod}?t=${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m${s % 60}s`;

/** Auf dem Server laut Stream-Aufnahmen: Skin, Voicechat, Ingame-Chat (lib/guestScan.ts) */
export function ServerScan({ s, names, guests }: { s: GuestScan & { made: string }; names: Record<string, string>; guests: Record<string, string> }) {
  const who = (id: string) =>
    id.startsWith("gast-") ? (
      <a href={`?gast=${encodeURIComponent(id.slice(5))}`}>{guests[id.slice(5)] ?? id.slice(5)} (Gast)</a>
    ) : names[id] ? (
      <Link href={`/spieler/${encodeURIComponent(id)}`}>{names[id]}</Link>
    ) : (
      id
    );
  const list = (l: [string, number][]) =>
    l.map(([id, n], i) => (
      <span key={id}>
        {i > 0 && ", "}
        {who(id)} <span className="muted">{duration(n * 60)}</span>
      </span>
    ));
  return (
    <section className="block" id="server">
      <div className="wrap">
        <h2 className="t-2">Auf dem Server (aus Stream-Aufnahmen)</h2>
        <p style={{ display: "flex", gap: 12, alignItems: "center" }}>
          {s.face && (
             
            <img src={`data:image/png;base64,${s.face}`} alt={`Minecraft-Kopf von ${s.mc}`} width={64} height={64} style={{ imageRendering: "pixelated" }} />
          )}
          <span>
            Ingame-Name <b>{s.mc}</b>
            {s.model && ` · Skin ${s.model === "slim" ? "mit schmalen Armen" : "klassisch"}`}
          </span>
        </p>
        <p className="muted">
          Gelesen aus den Aufnahmen aller Streamer, stündlich ergänzt (Stand {when.format(new Date(s.made))}). Nur was dort zu sehen war, also nicht vollständig.{" "}
          {s.scan.frames ? `Aus dem eigenen Stream: ${num(s.scan.frames)} Bilder gelesen.` : "Eigener Stream bisher nicht gelesen."}
          {s.scan.open > 0 && ` Noch ${num(s.scan.open)} Abschnitte in der Warteschlange.`}
        </p>

        <h3>Voicechat: {s.voice.minutes ? duration(s.voice.minutes * 60) : "noch nichts gesehen"}</h3>
        {s.voice.partners.length > 0 && <p>Mit {list(s.voice.partners.slice(0, 15))}</p>}
        {s.voice.sessions.length > 0 && (
          <div className="yt-scroll">
            <table className="yt-table">
              <thead>
                <tr>
                  <th>Zeit</th>
                  <th className="num">Gesehen</th>
                  <th>Mit</th>
                </tr>
              </thead>
              <tbody>
                {s.voice.sessions.map((x) => (
                  <tr key={x.from}>
                    <td>
                      <a href={vodAt(x.vod, x.sec)} target="_blank" rel="noopener noreferrer">
                        {when.format(new Date(x.from))}–{time.format(new Date(x.to))}
                      </a>
                    </td>
                    <td className="num">{duration(x.minutes * 60)}</td>
                    <td>{list(x.with)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3>Ingame-Chat ({num(s.chat.length)})</h3>
        {s.chat.length > 0 ? (
          <div className="yt-scroll">
            <table className="yt-table">
              <thead>
                <tr>
                  <th>Zeit</th>
                  <th>Art</th>
                  <th>Text</th>
                  <th className="num">Streams</th>
                </tr>
              </thead>
              <tbody>
                {s.chat.map((e, i) => (
                  <tr key={i}>
                    <td>
                      <a href={vodAt(e.vod, e.sec)} target="_blank" rel="noopener noreferrer">
                        {when.format(new Date(e.at))}
                      </a>
                    </td>
                    <td>{KIND[e.kind] ?? e.kind}</td>
                    <td>{e.kind === "kill" ? e.victim ? who(e.victim) : e.text : e.kind === "join" || e.kind === "leave" ? "" : e.text}</td>
                    <td className="num">{num(e.n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Noch nichts gelesen.</p>
        )}
      </div>
    </section>
  );
}
