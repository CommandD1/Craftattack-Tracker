import { playerHref } from "@/lib/ui/playerHref";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Explain } from "@/components/Explain";
import { Head } from "@/components/Head";
import { Icon } from "@/components/Icons";
import { ROLE_LABEL } from "@/lib/community/groups";
import { duration, num, percent } from "@/lib/ui/format";
import { type CompareData, type Friend } from "@/lib/players/playerCompare";
import { type Names, SideTable, dec } from "./parts";

/* ------------------------------------------------------------------ Netz */

const VERDICT: Record<CompareData["net"]["verdict"], { label: string; tone: string; text: string }> = {
  eng: { label: "Eng verbunden", tone: "grass", text: "Für mindestens einen von beiden unter den drei stärksten Verbindungen." },
  befreundet: { label: "Befreundet", tone: "diamond", text: "Direkt verbunden, für mindestens einen unter den zehn stärksten." },
  bekannt: { label: "Kennen sich", tone: "white", text: "Direkt verbunden, aber für beide keine der wichtigen Verbindungen." },
  fremd: { label: "Keine direkte Verbindung", tone: "paper", text: "Keine Raids, kein geteilter Chat, keine gemeinsame Zeit im Voicechat, keine Nennung im Titel und keine Chat-Nachricht beim anderen." },
};

function FriendList({ list, max, names, mark, other, title, empty = "Keine." }: { list: Friend[]; max: number; names: Names; mark?: Set<string>; other: string; title: React.ReactNode; empty?: string }) {
  return (
    <div className="box cmp-friends" data-tone="white">
      <h3 className="eyebrow">{title}</h3>
      {list.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ol>
          {list.map((f) => (
            <li key={f.id}>
              <Head id={f.id} uuid={names.uuidOf(f.id)} name={names.nameOf(f.id)} size={22} src={32} decorative />
              <span className="cmp-friends__name">
                <Link href={names.pair(other, f.id)} title={`${names.nameOf(other)} mit ${names.nameOf(f.id)} vergleichen`}>
                  {names.nameOf(f.id)}
                </Link>
                {mark?.has(f.id) && (
                  <span className="cmp-chip" title="Auch mit dem anderen verbunden">
                    beide
                  </span>
                )}
              </span>
              <span className="cmp-friends__bar" aria-hidden="true">
                <span style={{ width: `${(f.w / max) * 100}%` }} />
              </span>
              <span className="num muted cmp-friends__w">{dec(f.w)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function NetworkSection({ d, names }: { d: CompareData; names: Names }) {
  const n = d.net;
  const { a, b, link } = d;
  const v = VERDICT[n.verdict];
  // Je Seite eigener Maßstab: sonst verschwinden die Balken des Spielers mit den schwächeren Verbindungen
  const maxA = Math.max(1, ...n.a.friends.map((f) => f.w), ...n.common.map((c) => c.wa));
  const maxB = Math.max(1, ...n.b.friends.map((f) => f.w), ...n.common.map((c) => c.wb));
  const commonSet = new Set(n.common.map((c) => c.id));
  const group = (g: CompareData["net"]["a"]["group"]) => (g ? `${names.nameOf(g.leader)}s Gruppe · ${ROLE_LABEL[g.role]} (${g.size})` : "keine");
  const chat = link.chats ? `${num(link.chats)}× · ${duration(link.chatSeconds)}` : "–";
  const costream = (link.costreamSeconds ?? 0) >= 60 ? duration(link.costreamSeconds ?? 0) : "–";
  const voice = (link.voiceSeconds ?? 0) >= 60 ? duration(link.voiceSeconds ?? 0) : "–";
  return (
    <Section tone="paper" wrap="stack">
      <div className="section-head">
        <h2 className="t-3 cmp-h">
          <Icon.users width={22} height={22} aria-hidden="true" /> Netz
        </h2>
        <p className="tag" data-tone={v.tone} title={v.text}>
          {v.label}
        </p>
      </div>
      <p className="muted">
        Klick auf einen Namen = vergleichen{" "}
        <Explain label="Was als Verbindung zählt">
          Wie auf der Seite Verbindungen: Raids, geteilte Chats, gemeinsames Streamen, Zeit im Voicechat, Namen im Stream-Titel und Chat-Nachrichten beim anderen, als Punkte.
        </Explain>
      </p>
      <dl className="grid st-figs">
        <Link href={`/verbindungen?spieler=${encodeURIComponent(a.id)}`} prefetch={false} className="box st-fig" data-tone="white">
          <dt>Direkte Verbindung</dt>
          <dd className="num">{n.direct ? `${dec(n.direct)} Punkte` : "keine"}</dd>
          <p className="muted cmp-fig__note">
            {n.a.otherPlace || n.b.otherPlace ? `${b.name} ist Nr. ${n.a.otherPlace ?? "–"} bei ${a.name}, ${a.name} Nr. ${n.b.otherPlace ?? "–"} bei ${b.name}` : "Kein direkter Kontakt erfasst"}
          </p>
        </Link>
        <Link href={`/verbindungen?spieler=${encodeURIComponent(a.id)}`} prefetch={false} className="box st-fig" data-tone="white">
          <dt>Abstand</dt>
          <dd className="num">{n.hops === null ? "getrennt" : n.hops === 1 ? "direkt" : `${n.hops} Schritte`}</dd>
          <p className="muted cmp-fig__note">Kürzester Weg im Netz (starke Verbindungen zählen als kürzer)</p>
        </Link>
        <Link href="#bekannte" prefetch={false} className="box st-fig" data-tone="white">
          <dt>Gemeinsame Bekannte</dt>
          <dd className="num">{num(n.commonCount)}</dd>
          <p className="muted cmp-fig__note">
            von {num(n.a.degree)} bzw. {num(n.b.degree)} Verbindungen
          </p>
        </Link>
        <Link href="#bekannte" prefetch={false} className="box st-fig" data-tone="white">
          <dt>Freundeskreis deckt sich</dt>
          <dd className="num">{percent(n.overlap)}</dd>
          <p className="muted cmp-fig__note">Wie ähnlich sich die Verbindungsstärke auf dieselben Leute verteilt</p>
        </Link>
      </dl>

      {n.hops !== null && n.hops > 1 && (
        <p className="cmp-path">
          <span className="muted">Wer sie verbindet:</span>
          {n.path.map((id, i) => (
            <span key={id} className="cmp-path__step">
              {i > 0 && <span className="muted">→</span>}
              <Link href={playerHref(id)} className="cmp-path__who">
                <Head id={id} uuid={names.uuidOf(id)} name={names.nameOf(id)} size={20} src={32} decorative /> {names.nameOf(id)}
              </Link>
            </span>
          ))}
        </p>
      )}

      <div className="box" data-tone="white">
        <SideTable
          d={d}
          rows={[
            { label: "Gruppe im Netz", a: group(n.a.group), b: group(n.b.group) },
            { label: "Direkte Verbindungen", a: num(n.a.degree), b: num(n.b.degree) },
            { label: "Gesamtstärke im Netz", a: `${dec(n.a.strength)} · Platz ${n.a.strengthRank ?? "–"}`, b: `${dec(n.b.strength)} · Platz ${n.b.strengthRank ?? "–"}`, hint: `Platz unter ${n.nodes} verbundenen Spielern` },
            { label: "Raids an den anderen", a: num(link.raidsAB), b: num(link.raidsBA) },
            { label: "Chat-Nachrichten beim anderen", a: num(link.msgsAB), b: num(link.msgsBA) },
            { label: "Anderen im Stream-Titel genannt", a: link.titleAB ? duration(link.titleAB) : "–", b: link.titleBA ? duration(link.titleBA) : "–" },
            { label: "Geteilter Chat (zusammen)", a: chat, b: chat },
            { label: "Gemeinsam gestreamt", a: costream, b: costream, hint: "Zeit, in der beide über „Gemeinsam streamen“ zusammen live waren" },
            { label: "Voicechat (zusammen)", a: voice, b: voice, hint: "Zeit in derselben Voicechat-Gruppe, aus den Stream-Aufnahmen" },
            { label: "Empfiehlt den anderen im Twitch-Regal", a: link.shelfAB ? "ja" : "–", b: link.shelfBA ? "ja" : "–", hint: "Streamer-Regal auf der Twitch-Startseite, aktueller Stand" },
            { label: "Derselbe Clantag", a: link.clanDays ? `${num(link.clanDays)} Tage` : "–", b: link.clanDays ? `${num(link.clanDays)} Tage` : "–", hint: "Tage mit demselben Präfix im Ingame-Chat" },
          ]}
        />
      </div>

      <div className="cmp-three" id="bekannte">
        <FriendList list={n.a.friends} max={maxA} names={names} mark={commonSet} other={a.id} title={<>Stärkste Verbindungen von {a.name}</>} />
        <div className="box cmp-friends" data-tone="white">
          <h3 className="eyebrow">Gemeinsame Bekannte</h3>
          {n.common.length === 0 ? (
            <p className="muted">Niemand, mit dem beide verbunden sind.</p>
          ) : (
            <ol>
              {n.common.map((c) => (
                <li key={c.id} title={`${a.name}: ${dec(c.wa)} · ${b.name}: ${dec(c.wb)} Punkte`}>
                  <Head id={c.id} uuid={names.uuidOf(c.id)} name={names.nameOf(c.id)} size={22} src={32} decorative />
                  <span className="cmp-friends__name">
                    <Link href={playerHref(c.id)}>{names.nameOf(c.id)}</Link>
                  </span>
                  <span className="cmp-common__bars" aria-hidden="true">
                    <span data-side="a" style={{ width: `${(c.wa / maxA) * 100}%` }} />
                    <span data-side="b" style={{ width: `${(c.wb / maxB) * 100}%` }} />
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <FriendList list={n.b.friends} max={maxB} names={names} mark={commonSet} other={b.id} title={<>Stärkste Verbindungen von {b.name}</>} />
      </div>
      {(n.a.ownCircle.length > 0 || n.b.ownCircle.length > 0) && (
        <div className="cmp-two">
          <FriendList list={n.a.ownCircle} max={maxA} names={names} other={a.id} title={<>Nur im Kreis von {a.name}</>} empty={`Alle Verbindungen von ${a.name} kennen auch ${b.name}.`} />
          <FriendList list={n.b.ownCircle} max={maxB} names={names} other={b.id} title={<>Nur im Kreis von {b.name}</>} empty={`Alle Verbindungen von ${b.name} kennen auch ${a.name}.`} />
        </div>
      )}
    </Section>
  );
}
