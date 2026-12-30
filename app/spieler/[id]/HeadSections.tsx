import { Award, Clapperboard, Clock, Euro, Eye, Gem, ListOrdered, LogIn, MessageSquare, MessagesSquare, Mic, MonitorPlay, Pickaxe, Radio, Rocket, Star, TrendingUp, Trophy, UserPlus, Video } from "lucide-react";
import { playerHref } from "@/lib/ui/playerHref";
import { compareHref } from "@/lib/ui/compareHref";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ago, dateTime, duration, num, skinUrl } from "@/lib/ui/format";
import { getSubsTotals } from "@/lib/twitch/earnings";
import { SourceBand, SourceTile } from "@/app/spieler/[id]/SourceBand";
import { Icon } from "@/components/Icons";
import { getYoutubeStats } from "@/lib/youtube/youtubeStats";
import { getVoiceProfile } from "@/lib/voice/voiceChat";
import { TwitchEmbed } from "@/app/spieler/[id]/TwitchEmbed";
import { playtimeOf } from "@/lib/players/playtime";
import { getNetworkSummary } from "@/lib/community/networkSummary";
import { type Params, ctxFor } from "./context";
import { guestsOf, hostsOf, loadInvitedBy } from "@/lib/guests/invitedBy";
import { dayDm, getPrefixHistory } from "@/lib/players/prefixHistory";
import { PrefixTag } from "@/components/PrefixTag";

/** Kopf, Kacheln der Quellen und Bänder darüber */

export async function HeadSection({ params }: { params: Params }) {
  const [{ p, state }, invitedBy, ph] = await Promise.all([ctxFor(params), loadInvitedBy(), getPrefixHistory().catch(() => null)]);
  if (!p) notFound();
  // Präfix im Ingame-Chat (aus den Stream-Aufnahmen gelesen): das zuletzt getragene, Verlauf im Tooltip
  const periods = ph?.players[p.id] ?? [];
  const nowPf = periods.at(-1)?.prefix ? ph!.styles[periods.at(-1)!.prefix!] : null;
  const pfTip = periods.map((x) => `${dayDm(x.from)}–${dayDm(x.to)}: ${x.prefix ? `[${ph!.styles[x.prefix]?.text}]` : "ohne"}`).join("\n");
  const hosts = hostsOf(invitedBy, p.id);
  const invited = guestsOf(invitedBy, p.id);
  const twitchLogin = p.live?.login ?? p.twitchLogin;
  const twitchUrl = twitchLogin ? `https://www.twitch.tv/${encodeURIComponent(twitchLogin)}` : null;
  return (
    <>
    <section className="block page-head" data-tone="ender">
      <div className="wrap">
        <p className="eyebrow">
          <Link href="/spieler" style={{ textDecoration: "none" }}>
            Spieler
          </Link>{" "}
          / Profil
        </p>
        <div className="player-head" style={{ marginTop: 8 }}>
          <img className="skin" src={skinUrl(p.uuid, 256, p.id)} alt={`Skin von ${p.name}`} width={180} height={200} />
          <div>
            <h1 className="t-1">
              {nowPf && (
                <Link href={`/praefixe/${nowPf.id}`} style={{ textDecoration: "none" }}>
                  <PrefixTag p={nowPf} title={`Präfix im Ingame-Chat (aus den Streams gelesen)\n${pfTip}`} />
                </Link>
              )}
              {p.name}
            </h1>
            <div className="player-head__tags">
              {p.online ? (
                <span className="tag" data-tone="grass">
                  <span className="dot" /> Online seit {p.sessionStart ? ago(p.sessionStart).replace("vor ", "") : "–"}
                </span>
              ) : (
                <span className="tag" data-tone="paper">
                  Offline · zuletzt {ago(p.lastSeen)}
                </span>
              )}
              {p.online && p.afkSince && (
                <span className="tag" data-tone="idle" title={p.afkFarm ? `Die Strecke steigt nicht, aber ${p.afkFarm === "mobs" ? "Mobs sterben" : "Blöcke fallen"} – eine AFK-Farm` : "Der Server zählt den Spieler als AFK (ab 5 Minuten ohne Bewegung)"}>
                  AFK seit {ago(p.afkSince).replace("vor ", "")}
                  {p.afkFarm ? ` · ${p.afkFarm === "mobs" ? "farmt Mobs" : "baut Blöcke ab"}` : ""}
                </span>
              )}
              {p.live && twitchUrl ? (
                <a className="tag" data-tone="ink" href={twitchUrl} target="_blank" rel="noopener">
                  <span className="dot dot--live" /> Live · {num(p.live.viewers)} Zuschauer
                  {p.live.onServer === false ? " · nicht auf dem Server" : ""}
                </a>
              ) : twitchUrl ? (
                <a className="tag" data-tone="twitch" href={twitchUrl} target="_blank" rel="noopener" title="Twitch-Kanal öffnen (gerade nicht live)">
                  <Icon.twitch width={14} height={14} aria-hidden="true" /> twitch.tv/{twitchLogin}
                </a>
              ) : (
                <span className="tag" data-tone="paper">
                  Nicht live
                </span>
              )}
              {hosts.map((host) => (
                <Link key={host} className="tag" data-tone="amethyst" href={playerHref(host)} title={`Als Gast vorgeschlagen von ${state.players[host]?.name ?? host}`}>
                  ✉ Gast von {state.players[host]?.name ?? host}
                </Link>
              ))}
              {invited.map((g) =>
                state.players[g] ? (
                  <Link key={g} className="tag" data-tone="amethyst" href={playerHref(g)} title={`Hat ${state.players[g].name} als Gast vorgeschlagen`}>
                    ✉ Lud {state.players[g].name} ein
                  </Link>
                ) : (
                  <span key={g} className="tag" data-tone="amethyst" title={`Hat ${g} als Gast vorgeschlagen`}>
                    ✉ Lud {g} ein
                  </span>
                ),
              )}
              <span className="tag" data-tone="white">
                Erfasst seit {dateTime(p.firstSeen)}
              </span>
              <Link className="tag" data-tone="gold" href={`${playerHref(p.id)}/rueckblick`} title="Die Staffel dieses Spielers in Zahlen">
                ★ Staffel-Rückblick
              </Link>
              <Link className="tag" data-tone="white" href={compareHref(p.id)} title={`${p.name} mit einem anderen Spieler vergleichen`}>
                ⇄ Vergleichen
              </Link>
            </div>
          </div>
        </div>
        {p.live && (
          <p style={{ marginTop: 20, fontWeight: 600 }} title={p.live.title}>
            „{p.live.title}“
          </p>
        )}
      </div>
    </section>

    {p.live && <TwitchEmbed login={p.live.login} name={p.name} />}
    </>
  );
}

const compactViews = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Mio.` : n >= 10_000 ? `${Math.round(n / 1000).toLocaleString("de-DE")} Tsd.` : num(n);

/** Quellen-Übersicht unter dem Kopf: je Quelle eine Kachel mit der wichtigsten Zahl, Klick springt zum Abschnitt */
export async function SourcesSection({ params, teil }: { params: Params; teil?: string }) {
  const { id, now, p } = await ctxFor(params);
  if (!p) return null;
  const [subs, yt, voice, net] = await Promise.all([getSubsTotals(), getYoutubeStats(id), getVoiceProfile(id), getNetworkSummary("ca")]);
  const playtime = playtimeOf(p, now);
  const streamOn = p.streamOnServerSeconds ?? 0;
  const partners = new Set(net.edges.flatMap((e) => (e.a === id ? [e.b] : e.b === id ? [e.a] : []))).size;
  const hours = (sec: number) => Math.round(sec / 3600).toLocaleString("de-DE");
  return (
    <section className="block block--tight" data-tone="ink" aria-label="Quellen im Überblick">
      <div className="wrap">
        <nav className="src-strip" aria-label="Zu den Abschnitten">
          <SourceTile
            src="server"
            current={teil === "server"}
            value={playtime.seconds > 0 ? hours(playtime.seconds) : "–"}
            unit={playtime.seconds > 0 ? "h" : undefined}
            sub={`Spielzeit${p.online ? " · gerade online" : ` · zuletzt ${ago(p.lastSeen)}`}`}
          />
          <SourceTile
            src="twitch"
            current={teil === "twitch"}
            empty={streamOn === 0}
            value={streamOn > 0 ? hours(streamOn) : "–"}
            unit={streamOn > 0 ? "h" : undefined}
            sub={streamOn > 0 ? `live auf dem Server · ${num(subs.get(id)?.value ?? 0)} Subs${p.live ? " · gerade live" : ""}` : p.twitchLogin ? "noch nicht auf dem Server gestreamt" : "kein Twitch-Kanal bekannt"}
          />
          <SourceTile
            src="youtube"
            current={teil === "youtube"}
            empty={!yt}
            value={yt ? num(yt.uploads) : "–"}
            sub={yt ? `CraftAttack-Uploads · ${compactViews(yt.views)} Aufrufe` : "keine CraftAttack-Uploads"}
          />
          <SourceTile
            src="community"
            current={teil === "community"}
            empty={partners === 0}
            value={num(partners)}
            sub={`Verbindungen${voice ? ` · ${duration(Math.round(voice.hours * 3600))} Voicechat` : ""}`}
          />
        </nav>
      </div>
    </section>
  );
}

/** Kopfzeile eines Quellen-Abschnitts mit den Links auf die Seiten dieser Quelle */
export async function BandFor({ src, params }: { src: "server" | "twitch" | "youtube" | "community" | "chronik"; params: Params }) {
  const { id, p } = await ctxFor(params);
  if (!p) return null;
  const q = encodeURIComponent(id);
  if (src === "server")
    return (
      <SourceBand
        src="server"
        kinds={[
          { icon: Clock, label: "Spielzeit" },
          { icon: Trophy, label: "Bestenlisten" },
          { icon: TrendingUp, label: "Ränge" },
          { icon: Award, label: "Fortschritte" },
          { icon: Pickaxe, label: "Lieblings-Items" },
        ]}
        links={[
          { href: `/statistik?spieler=${q}`, label: "Statistik" },
          { href: `/events?spieler=${q}`, label: "Events" },
          { href: `/zeitstrahl?spieler=${q}`, label: "Zeitstrahl" },
          { href: "/bestenlisten?quelle=server", label: "Bestenlisten" },
        ]}
      />
    );
  if (src === "twitch")
    return (
      <SourceBand
        src="twitch"
        kinds={[
          { icon: UserPlus, label: "Follower", hint: "Gezählt während der Zeit auf dem Server" },
          { icon: Star, label: "Subs", hint: "Gezählt während der Zeit auf dem Server" },
          { icon: Gem, label: "Bits" },
          { icon: Euro, label: "Einnahmen" },
          { icon: Clapperboard, label: "Clips" },
        ]}
        links={[
          { href: `/twitch?spieler=${q}`, label: "Alles zu Twitch" },
          { href: `/zuschauer?ansicht=streamer&spieler=${q}`, label: "Zuschauer" },
          { href: "/bestenlisten?liste=viewerHours&quelle=twitch", label: "Bestenlisten" },
        ]}
      />
    );
  if (src === "youtube")
    return <SourceBand src="youtube" kinds={[
          { icon: Video, label: "Uploads", hint: "Zu CraftAttack 14, auf selbst verlinkten Kanälen" },
          { icon: Eye, label: "Aufrufe" },
          { icon: MonitorPlay, label: "Livestreams" },
        ]} links={[
          { href: `/youtube?spieler=${q}`, label: "Alles zu YouTube" },
          { href: "/bestenlisten?liste=youtubeViews&quelle=youtube", label: "Bestenlisten" },
        ]} />;
  if (src === "community")
    return (
      <SourceBand
        src="community"
        kinds={[
          { icon: Rocket, label: "Raids" },
          { icon: MessagesSquare, label: "Geteilte Chats" },
          { icon: Mic, label: "Voicechat" },
          { icon: MessageSquare, label: "Nachrichten", hint: "Zwischen den Teilnehmern" },
        ]}
        links={[
          { href: `/verbindungen?spieler=${q}`, label: "Verbindungen" },
          { href: "/voicechat", label: "Voicechat" },
          { href: `/treffpunkt?spieler=${q}`, label: "Treffpunkt" },
          { href: compareHref(id), label: "Vergleichen" },
        ]}
      />
    );
  return (
    <SourceBand
      src="chronik"
      kinds={[
        { icon: LogIn, label: "Sessions" },
        { icon: Radio, label: "Streams", hint: "Twitch und YouTube-Livestreams" },
        { icon: ListOrdered, label: "Ereignisse" },
      ]}
      links={[{ href: `/ereignisse?spieler=${q}`, label: "Alle Ereignisse" }]}
    />
  );
}
