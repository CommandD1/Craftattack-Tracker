import { playerHref } from "@/lib/ui/playerHref";
import { Section } from "@/components/Section";
import { compareHref } from "@/lib/ui/compareHref";
import Link from "next/link";
import { getShelf } from "@/lib/twitch/shelf";
import { Fold } from "@/components/Fold";
import { Explain } from "@/components/Explain";
import { ShowMore } from "@/components/ShowMore";
import { craftFilter } from "@/lib/core/data";
import { chatVodLinks } from "@/lib/events/events";
import { duration, num } from "@/lib/ui/format";
import { FigValue } from "@/components/FigValue";
import { getVoiceProfile } from "@/lib/voice/voiceChat";
import { getCostreamPartners } from "@/lib/twitch/costreamPairs";
import { getPlayerSharedChatSessions, getPlayerTwitchChat } from "@/lib/twitch/chatStore";
import { SharedChatList } from "@/app/spieler/[id]/SharedChatList";
import { ChatFeed, ChatPartners } from "@/components/ChatFeed";
import { Head } from "@/components/Head";
import { HowLink } from "@/components/HowLink";
import { getNetworkSummary } from "@/lib/community/networkSummary";
import { ScopeToggle } from "@/app/spieler/[id]/ScopeToggle";
import { closeness, distancesFrom } from "@/lib/community/network";
import { DEFAULT_WEIGHTS, KIND_INFO, weigh, type LinkKind } from "@/lib/community/connectionWeights";
import { groupName, ROLE_LABEL } from "@/lib/community/groups";
import { EmptySection, type Params, ctxFor, scopeFrom, shortDate } from "./context";

/** Verbindungen, Voicechat und Chat mit anderen Spielern */

export async function ChatSection({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const [{ id, state, events, now, p }, { scope, keep }] = await Promise.all([ctxFor(params), scopeFrom(searchParams)]);
  if (!p) return null;
  // CraftAttack: Nachrichten und geteilte Chats nur aus Streams, in denen der Streamer auf dem Server war (lib/players/craftScope.ts)
  const inCa = scope === "ca" ? await craftFilter(events, state, now) : null;
  const [chat, allShared] = await Promise.all([
    getPlayerTwitchChat(id, 20, inCa ? (m) => inCa({ id: "", at: m.at, type: "chat", where: "twitch", player: m.senderId, meta: { channelId: m.channelId } }) : undefined),
    getPlayerSharedChatSessions(id, inCa ? 100 : 20),
  ]);
  const sharedSessions = inCa
    ? allShared.filter((s) => inCa({ id: "", at: s.startedAt, type: "shared_chat_start", where: "twitch", meta: { sharedChatPlayers: s.participants.join(",") } })).slice(0, 20)
    : allShared;
  const chatVods = chatVodLinks(events);
  return (
    <>
    {(chat.sentTotal > 0 || chat.receivedTotal > 0 || sharedSessions.length > 0) && (
      <Section labelledBy="chat-h" tone="paper" tight>
        <Fold
          id="profil.chat"
          titleId="chat-h"
          aside={<ScopeToggle path={playerHref(id)} scope={scope} keep={keep} hash="chat-h" />}
          title={
            <>
              Chat <Explain>Nachrichten zwischen {p.name} und anderen Spielern in Twitch-Chats.</Explain>
            </>
          }
        >
        {sharedSessions.length > 0 && (
          <div className="box chatbox sharedbox" data-tone="white">
            <div className="chatbox__head">
              <p className="eyebrow">
                Geteilter Chat · Stream Together <span className="num">({num(sharedSessions.length)})</span>
              </p>
            </div>
            <ShowMore height={260} label="Sessions">
              <SharedChatList sessions={sharedSessions} self={id} players={state.players} now={now} />
            </ShowMore>
          </div>
        )}
        {(chat.sentTotal > 0 || chat.receivedTotal > 0) && (
          <div className="chatpair">
            <div className="box chatbox" data-tone="white">
              <div className="chatbox__head">
                <p className="eyebrow">
                  Schreibt bei anderen <span className="num">({num(chat.sentTotal)})</span>
                </p>
                <ChatPartners partners={chat.writesIn} label={`In wessen Chat ${p.name} schreibt`} />
              </div>
              <div className="chatbox__scroll">
                <ChatFeed
                  messages={chat.sent}
                  uuidOf={(pid) => state.players[pid]?.uuid}
                  nameOf={(pid) => state.players[pid]?.name ?? pid}
                  now={now}
                  empty={`${p.name} hat noch in keinem Spieler-Chat geschrieben.`}
                  vodOf={(mid) => chatVods.get(mid)}
                  label={`Nachrichten von ${p.name}`}
                />
              </div>
            </div>
            <div className="box chatbox" data-tone="white">
              <div className="chatbox__head">
                <p className="eyebrow">
                  Im eigenen Chat <span className="num">({num(chat.receivedTotal)})</span>
                </p>
                <ChatPartners partners={chat.visitors} label={`Wer im Chat von ${p.name} schreibt`} />
              </div>
              <div className="chatbox__scroll">
                <ChatFeed
                  messages={chat.received}
                  uuidOf={(pid) => state.players[pid]?.uuid}
                  nameOf={(pid) => state.players[pid]?.name ?? pid}
                  now={now}
                  empty={`Im Chat von ${p.name} hat noch kein Spieler geschrieben.`}
                  vodOf={(mid) => chatVods.get(mid)}
                  label={`Nachrichten im Chat von ${p.name}`}
                />
              </div>
            </div>
          </div>
        )}
        </Fold>
      </Section>
    )}
    </>
  );
}

/**
 * Auszug aus „Community“: wer diesem Spieler im Netz am nächsten ist und in welcher Gruppe er ist (Standard-Gewichte,
 * ganze Staffel). Ausführlich auf /naehe und /gruppen.
 */
export async function NetworkSection({ params, searchParams }: { params: Params; searchParams: PageProps<"/spieler/[id]">["searchParams"] }) {
  const [{ id, state }, { scope, keep }] = await Promise.all([ctxFor(params), scopeFrom(searchParams)]);
  const [{ nodes, edges, out, analysis }, shelf] = await Promise.all([getNetworkSummary(scope), getShelf(state)]);
  if (!edges.some((e) => e.a === id || e.b === id))
    return (
      <EmptySection
        title="Verbindungen"
        text={scope === "ca" ? "Noch keine Raids, geteilten Chats, Voicechat oder Chat-Nachrichten mit anderen Spielern, während einer der beiden auf CraftAttack war." : "Noch keine Raids, geteilten Chats, Voicechat oder Chat-Nachrichten mit anderen Spielern."}
      />
    );
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const name = (x: string) => byId.get(x)?.name ?? x;
  const near = [...distancesFrom(id, out, "von").values()].filter((r) => r.id !== id).sort((a, b) => a.dist - b.dist).slice(0, 10);
  const g = analysis.groups[analysis.groupOf.get(id) ?? -1];
  const me = g?.members.find((m) => m.id === id);
  const members = g ? [...g.members].sort((a, b) => b.rank - a.rank) : [];
  const best = strongestOf(edges);
  const mine = best.get(id);
  const mutual = mine ? best.get(mine.to)?.to === id : false;
  const recs = shelf.recommends.get(id) ?? [];
  const recBy = shelf.recommendedBy.get(id) ?? [];
  const shelfHeads = (list: string[], other: string[]) => (
    <ul className="pnet__heads">
      {list.map((x) => (
        <li key={x}>
          <Link href={playerHref(x)} title={`${state.players[x]?.name ?? x}${other.includes(x) ? " · gegenseitig" : ""}`} data-mutual={other.includes(x) || undefined}>
            <Head id={x} uuid={state.players[x]?.uuid} name={state.players[x]?.name ?? x} size={28} src={32} decorative />
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <Section labelledBy="net-h" tone="paper" tight>
      <Fold
        id="profil.netz"
        titleId="net-h"
        title="Verbindungen"
        aside={
          <>
          <ScopeToggle path={playerHref(id)} scope={scope} keep={keep} hash="net-h" />
          <Link className="btn btn--small" data-tone="white" href={`/verbindungen?ansicht=distanz&spieler=${encodeURIComponent(id)}${scope === "alles" ? "&ca=alle" : ""}`}>
            Ringe ansehen
          </Link>
          <Link className="btn btn--small" data-tone="white" href={`/verbindungen?ansicht=baum&spieler=${encodeURIComponent(id)}${scope === "alles" ? "&ca=alle" : ""}`}>
            Baum ansehen
          </Link>
          </>
        }
      >
        <div className="pnet">
          {mine && (
            <div className="box pnet__best" data-tone="white" style={{ "--kind": KIND_INFO[mine.kind].color } as React.CSSProperties}>
              <h3 className="eyebrow">
                Stärkste Verbindung{" "}
                <Explain>Der Spieler mit den meisten Punkten zusammen (Standard-Gewichte). ↔: beide sind füreinander die stärkste Verbindung.</Explain>
              </h3>
              <p className="pnet__bestrow">
                <Head id={id} uuid={byId.get(id)?.uuid} name={name(id)} size={28} src={32} decorative />
                <span className="pnet__arrow" title={mutual ? "Gegenseitig am stärksten" : `Für ${name(mine.to)} ist jemand anderes stärker`}>
                  {mutual ? "↔" : "→"}
                </span>
                <Link href={playerHref(mine.to)}>
                  <Head id={mine.to} uuid={byId.get(mine.to)?.uuid} name={name(mine.to)} size={28} src={32} decorative /> <span>{name(mine.to)}</span>
                </Link>
              </p>
              <p className="muted num">
                {num(Math.round(mine.weight))} Punkte · meist {KIND_INFO[mine.kind].label}
              </p>
            </div>
          )}
          <div className="box" data-tone="white">
            <h3 className="eyebrow">
              Am nächsten{" "}
              <Explain>Über den kürzesten Weg im Netz aus Raids, geteiltem Chat, Voicechat, Namen im Titel und Chat-Nachrichten, in Richtung der anderen.</Explain>
            </h3>
            <ol className="pnet__near">
              {near.map((r) => (
                <li key={r.id}>
                  <Link href={playerHref(r.id)}>
                    <Head id={r.id} uuid={byId.get(r.id)?.uuid} name={name(r.id)} size={22} src={32} decorative /> <span>{name(r.id)}</span>
                  </Link>
                  <span className="muted num">{Math.round(closeness(r.dist) * 100)} %</span>
                  <Link className="pnet__cmp" href={compareHref(id, r.id)} title={`Mit ${name(r.id)} vergleichen`} aria-label={`Mit ${name(r.id)} vergleichen`}>
                    ⇄
                  </Link>
                </li>
              ))}
            </ol>
          </div>
          {g && me && (
            <div className="box pnet__group" data-tone="white" style={{ "--grp": `var(${g.color})` } as React.CSSProperties}>
              <h3 className="eyebrow">Gruppe</h3>
              <p className="t-3">
                <Link href={`/gruppen?gruppe=${encodeURIComponent(id)}&spieler=${encodeURIComponent(id)}`}>{groupName(g, name)}</Link>
              </p>
              <p className="muted">
                {ROLE_LABEL[me.role]} · {num(g.members.length)} Mitglieder · {Math.round(me.belonging * 100)} % der Verbindungen in der Gruppe
              </p>
              <ul className="pnet__heads">
                {members.slice(0, 24).map((m) => (
                  <li key={m.id}>
                    <Link href={playerHref(m.id)} title={`${name(m.id)} · ${ROLE_LABEL[m.role]}`} data-role={m.role}>
                      <Head id={m.id} uuid={byId.get(m.id)?.uuid} name={name(m.id)} size={28} src={32} decorative />
                    </Link>
                  </li>
                ))}
                {members.length > 24 && <li className="muted">+{num(members.length - 24)}</li>}
              </ul>
            </div>
          )}
          {(recs.length > 0 || recBy.length > 0) && (
            <div className="box pnet__shelf" data-tone="white">
              <h3 className="eyebrow">
                Twitch-Regal <Explain>Kanäle, die Streamer auf ihrer Twitch-Startseite empfehlen („Streamer-Regal“). Umrandet: empfehlen sich gegenseitig.</Explain>
              </h3>
              {recs.length > 0 && (
                <>
                  <p className="muted">Empfiehlt</p>
                  {shelfHeads(recs, recBy)}
                </>
              )}
              {recBy.length > 0 && (
                <>
                  <p className="muted">Empfohlen von</p>
                  {shelfHeads(recBy, recs)}
                </>
              )}
            </div>
          )}
        </div>
      </Fold>
    </Section>
  );
}

/** Voicechat (Simple Voice Chat) aus dem VOD-Scan: Zeit in Gruppen, Sitzungen, mit wem (lib/voice/voiceChat.ts) */
export async function VoiceSection({ params }: { params: Params }) {
  const { id, p, state } = await ctxFor(params);
  if (!p) return null;
  const v = await getVoiceProfile(id);
  if (!v) return null;
  const nameOf = (x: string) => state.players[x]?.name ?? x;
  const q = encodeURIComponent(id);
  const tiles: { label: string; value: string; sub: string | null; href: string }[] = [
    { label: "Zeit im Voicechat", value: duration(Math.round(v.hours * 3600)), sub: `in einer Gruppe mit mindestens einem weiteren Spieler${v.days ? ` · an ${num(v.days)} Tagen` : ""}`, href: `/voicechat?spieler=${q}` },
    { label: "Sitzungen", value: num(v.sessions), sub: v.longest ? `längste ${duration(v.longest.seconds)} am ${shortDate(v.longest.at)}` : "ab 10 Minuten", href: `/ereignisse?g=voice&spieler=${q}` },
    { label: "Mitspieler", value: num(v.partners.filter(([, s]) => s >= 600).length), sub: "ab 10 Minuten zusammen", href: `/verbindungen?spieler=${q}` },
    { label: "Spricht", value: v.talk == null ? "–" : `${v.talk} %`, sub: v.deaf ? `der Zeit in Gruppen · hört ${v.deaf} % nicht zu` : "der Zeit in Gruppen", href: `/voicechat?spieler=${q}` },
  ];
  return (
    <Section labelledBy="voice-h" tone="paper" tight>
      <Fold
        id="profil.voicechat"
        titleId="voice-h"
        title="Voicechat"
        aside={
          <>
            <Link className="btn btn--small" data-tone="white" href={`/ereignisse?g=voice&spieler=${encodeURIComponent(id)}`}>
              Alle Sitzungen
            </Link>{" "}
            <Link className="btn btn--small" data-tone="white" href={`/zeitstrahl?ansicht=voicechat&spieler=${encodeURIComponent(id)}`}>
              Zeitstrahl
            </Link>{" "}
            <Link className="btn btn--small" data-tone="white" href="/voicechat">
              Voicechat-Übersicht
            </Link>
          </>
        }
      >
        <p className="muted" style={{ marginBottom: 16 }}>
          Wer mit {p.name} im Voicechat war.{" "}
          <Explain label="Woher die Daten kommen">
            Gruppen von Simple Voice Chat, gelesen aus der Gruppenliste in Stream-Aufnahmen. Zu sehen ist nur, was ein gescannter Streamer im Bild hatte – die
            echte Zeit ist eher länger.
          </Explain>
        </p>
        <dl className="grid st-figs st-figs--auto">
          {tiles.map((t) => (
            <Link key={t.label} href={t.href} prefetch={false} className="box st-fig" data-tone={t.label === "Zeit im Voicechat" ? "amethyst" : "white"}>
              <dt>
                {t.label}
                {t.sub && (
                  <span className="muted" style={{ display: "block", fontFamily: "var(--font-body)", textTransform: "none", letterSpacing: 0, fontWeight: 400, fontSize: ".8rem", marginTop: 4 }}>
                    {t.sub}
                  </span>
                )}
              </dt>
              <FigValue>{t.value}</FigValue>
            </Link>
          ))}
        </dl>
        {v.partners.length > 0 && (
          <section className="box st-board st-board--plain" data-tone="white" aria-labelledby="voice-with" style={{ marginTop: 24 }}>
            <header className="pbox__head">
              <h3 className="eyebrow" id="voice-with">
                Meist im Voicechat mit
              </h3>
              <p className="muted">⇄ vergleicht beide</p>
            </header>
            <ol className="st-board__list">
              {v.partners.slice(0, 10).map(([o, s], i) => (
                <li key={o} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Link className="st-board__row" style={{ flex: 1 }} href={playerHref(o)} title={`${nameOf(o)}: ${duration(s)} in derselben Gruppe`}>
                    <span className="st-board__rank num">{i + 1}</span>
                    <Head id={o} uuid={state.players[o]?.uuid} name={nameOf(o)} decorative />
                    <span className="st-board__name">{nameOf(o)}</span>
                    <span className="st-board__val num">{duration(s)}</span>
                  </Link>
                  <Link href={compareHref(id, o)} title={`${p.name} und ${nameOf(o)} vergleichen`} aria-label={`${p.name} und ${nameOf(o)} vergleichen`}>
                    ⇄
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}
        <HowLink section="voicechat" />
      </Fold>
    </Section>
  );
}

/** Mit wem der Spieler über Twitch „Gemeinsam streamen“ zusammen live war (lib/twitch/costreamPairs.ts) */
export async function CostreamSection({ params }: { params: Params }) {
  const { id, p, state } = await ctxFor(params);
  if (!p) return null;
  const partners = (await getCostreamPartners(id)).filter((x) => state.players[x.partner] && x.seconds >= 600);
  if (!partners.length) return null;
  const nameOf = (x: string) => state.players[x]?.name ?? x;
  const total = partners.reduce((a, x) => a + x.seconds, 0);
  const max = partners[0].seconds;
  return (
    <Section labelledBy="costream-h" tone="paper" tight>
      <Fold
        id="profil.costream"
        titleId="costream-h"
        title="Gemeinsam gestreamt"
        aside={
          <Link className="btn btn--small" data-tone="white" href={`/zeitstrahl?ansicht=gemeinsam&spieler=${encodeURIComponent(id)}`}>
            Zeitstrahl
          </Link>
        }
      >
        <p className="muted" style={{ marginBottom: 16 }}>
          {duration(Math.round(total))} gemeinsam live mit {num(partners.length)} {partners.length === 1 ? "Spieler" : "Spielern"}{" "}
          <Explain label="Woher die Daten kommen">
            Twitch zeigt bei „Gemeinsam streamen“ (Stream Together), wer zusammen live ist. Der Tracker liest das seit 13.11.2026 jede Minute mit. Davor ist es aus
            Clips geschätzt (schraffiert): Jeder Clip verrät, wer in dem Moment mitgestreamt hat; zwischen zwei Clips wechselt der Zustand in der Mitte. Es zählen nur Clips, bei denen jemand darauf gerade auf CraftAttack online war. Gezählt
            wird nur die Zeit, in der beide wirklich live waren, ab 10 Minuten je Paar. Paare können sich überschneiden (zu dritt live zählt für jedes Paar).
          </Explain>
        </p>
        <ol className="st-board__list cs-list">
          {partners.slice(0, 12).map((x) => (
            <li key={x.partner} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Link
                className="st-board__row"
                style={{ flex: 1 }}
                href={playerHref(x.partner)}
                title={`${nameOf(x.partner)}: ${duration(Math.round(x.seconds))} gemeinsam live${x.estSeconds >= 60 ? `, davon ${duration(Math.round(x.estSeconds))} aus Clips geschätzt` : ""} · ${num(x.times)}× · zuletzt ${shortDate(new Date(x.last).toISOString())}`}
              >
                <Head id={x.partner} uuid={state.players[x.partner]?.uuid} name={nameOf(x.partner)} decorative />
                <span className="st-board__name">{nameOf(x.partner)}</span>
                <span className="cs-bar" aria-hidden="true">
                  <i style={{ width: `${Math.max(3, (x.seconds / max) * 100)}%` }}>
                    {x.estSeconds > 0 && <b className="cs-bar__est" style={{ width: `${(x.estSeconds / x.seconds) * 100}%` }} />}
                  </i>
                </span>
                <span className="st-board__val num">{duration(Math.round(x.seconds))}</span>
              </Link>
              <Link href={compareHref(id, x.partner)} title={`${p.name} und ${nameOf(x.partner)} vergleichen`} aria-label={`${p.name} und ${nameOf(x.partner)} vergleichen`}>
                ⇄
              </Link>
            </li>
          ))}
        </ol>
      </Fold>
    </Section>
  );
}

/**
 * Stärkste Verbindung je Spieler (Standard-Gewichte); bei Gleichstand entscheidet der Paar-Schlüssel, wie im Baum
 * auf /verbindungen (TreeView.tsx), damit beide dasselbe zeigen.
 */
function strongestOf(edges: Parameters<typeof weigh>[0][]) {
  const best = new Map<string, { to: string; weight: number; kind: LinkKind; key: string }>();
  for (const e of edges) {
    const { weight, kind } = weigh(e, DEFAULT_WEIGHTS);
    if (weight <= 0) continue;
    const key = e.a < e.b ? `${e.a}|${e.b}` : `${e.b}|${e.a}`;
    for (const [x, y] of [
      [e.a, e.b],
      [e.b, e.a],
    ]) {
      const cur = best.get(x);
      if (!cur || weight > cur.weight || (weight === cur.weight && key > cur.key)) best.set(x, { to: y, weight, kind, key });
    }
  }
  return best;
}
