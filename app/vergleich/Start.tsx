import { playerHref } from "@/lib/ui/playerHref";
import Link from "next/link";
import { Explain } from "@/components/Explain";
import { Head } from "@/components/Head";
import { Icon } from "@/components/Icons";
import { num, percent } from "@/lib/ui/format";
import { STRENGTH_MIN_HOURS, startData } from "@/lib/players/playerCompare";
import type { Names } from "./parts";

/* ------------------------------------------------------------------ Einstieg */

export async function Start({ bad, focus, names }: { bad: boolean; focus?: string; names: Names }) {
  const { pairs, strongest, of } = await startData(8, focus);
  const top = strongest[0];
  return (
    <section className="block" data-tone="paper">
      <div className="wrap stack" style={{ "--stack": "28px" } as React.CSSProperties}>
        {bad && (
          <p className="box" data-tone="redstone">
            Diese zwei Spieler lassen sich nicht vergleichen (unbekannt oder zweimal derselbe).
          </p>
        )}
        <div className="cmp-two">
          <div className="box" data-tone="white">
            <h2 className="t-3 cmp-h">
              <Icon.crown width={22} height={22} aria-hidden="true" /> Stärkste Spieler
            </h2>
            <p className="muted cmp-note">
              ab {STRENGTH_MIN_HOURS} Std Spielzeit · {num(of)} Spieler{" "}
              <Explain label="Wie die Stärke berechnet wird">
                Für jede Kennzahl zählt, wie viele Spieler man übertrifft; die Stärke ist der Schnitt darüber. Bei Toden, erlittenem Schaden, Totems und AFK zählt
                umgekehrt, wie viele man unterbietet.
              </Explain>
            </p>
            <ol className="cmp-strong">
              {strongest.map((s, i) => (
                <li key={s.id}>
                  <span className="cmp-strong__place num">{s.place}</span>
                  <Head id={s.id} uuid={names.uuidOf(s.id)} name={names.nameOf(s.id)} size={28} src={32} decorative />
                  <span className="cmp-strong__who">
                    <Link href={playerHref(s.id)}>{names.nameOf(s.id)}</Link>
                    <small className="muted">stärkste Kennzahl: {s.best.label}</small>
                  </span>
                  <span className="cmp-strong__bar" title={`Übertrifft im Schnitt ${percent(s.score)} der Spieler`}>
                    <span style={{ width: `${s.score * 100}%` }} />
                  </span>
                  <span className="num cmp-strong__score">{percent(s.score)}</span>
                  {focus ? (
                    s.id !== focus && (
                      <Link className="btn btn--small" data-tone="white" href={names.pair(focus, s.id)} title={`${names.nameOf(focus)} mit ${names.nameOf(s.id)} vergleichen`}>
                        Vergleichen
                      </Link>
                    )
                  ) : top && strongest.length > 1 && (
                    <Link
                      className="btn btn--small"
                      data-tone="white"
                      href={names.pair(s.id, i === 0 ? strongest[1].id : top.id)}
                      title={i === 0 ? "Mit Platz 2 vergleichen" : `Mit ${names.nameOf(top.id)} vergleichen`}
                    >
                      Vergleichen
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </div>
          <div className="box" data-tone="white">
            <h2 className="t-3 cmp-h">
              <Icon.users width={22} height={22} aria-hidden="true" /> {focus ? `Engste Verbindungen von ${names.nameOf(focus)}` : "Engste Paare"}
            </h2>
            <p className="muted cmp-note">
              {focus
                ? "Mit wem er im Netz am meisten zu tun hat (Raids, geteilte Chats, Voicechat, Titel, Chat-Nachrichten) – oder oben Spieler 2 wählen."
                : "Die stärksten Verbindungen im Netz (Raids, geteilte Chats, Voicechat, Titel, Chat-Nachrichten) – oder oben zwei beliebige Spieler wählen."}
            </p>
            {focus && !pairs.length && <p className="muted">Keine Verbindungen im Netz.</p>}
            <ul className="cmp-pairs">
              {pairs.map((p) => (
                <li key={`${p.a}|${p.b}`}>
                  <Link className="cmp-pair" href={names.pair(p.a, p.b)}>
                    <Head id={p.a} uuid={names.uuidOf(p.a)} name={names.nameOf(p.a)} size={24} src={32} decorative />
                    <span>{names.nameOf(p.a)}</span>
                    <span className="muted">&</span>
                    <Head id={p.b} uuid={names.uuidOf(p.b)} name={names.nameOf(p.b)} size={24} src={32} decorative />
                    <span>{names.nameOf(p.b)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
