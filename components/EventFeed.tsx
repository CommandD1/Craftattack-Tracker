import { playerHref } from "@/lib/ui/playerHref";
import { GapMark, gapText } from "@/components/GapMark";
import { dayLongFmt, isoDayFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { BOARD_KEYS, type BoardKey, type EventType, type TrackerEvent } from "@/lib/core/types";
import { EVENT_META, FEED_SPAN_S, eventBadge, eventDetailHref, eventHref, isShownEvent, momentLink, sharedChatPlayers } from "@/lib/events/events";
import { time } from "@/lib/ui/format";
import { Head } from "./Head";
import { BOARD_ICON, EVENT_ICON, Icon } from "./Icons";
import { EXTRA_STATS } from "@/lib/players/playerStats";
import { eventItems, packItems, unpackItems, type EventItem } from "@/lib/events/eventItems";
import { McIcon } from "./McIcon";


function combineGiftSubscriptions(events: TrackerEvent[]): TrackerEvent[] {
  const combined: TrackerEvent[] = [];
  const giftIndexes = new Map<string, number>();

  for (const event of events) {
    const giver = event.meta?.giftGiverPlayerId;
    if (event.type !== "subscription_gift" || typeof giver !== "string") {
      combined.push(event);
      continue;
    }

    const key = JSON.stringify([
      event.player,
      event.meta?.channel,
      event.meta?.streamStartedAt,
      giver,
      Math.floor(Date.parse(event.at) / 60_000),
    ]);
    const existingIndex = giftIndexes.get(key);
    if (existingIndex === undefined) {
      giftIndexes.set(key, combined.length);
      combined.push(event);
      continue;
    }

    const existing = combined[existingIndex];
    const delta = (existing.delta ?? 0) + (event.delta ?? 0);
    combined[existingIndex] = {
      ...existing,
      delta,
      value: (existing.value ?? 0) + (event.value ?? event.delta ?? 0),
      meta: { ...existing.meta, giftCount: delta },
    };
  }

  return combined;
}

/** Zähler, deren direkt aufeinanderfolgende Feed-Ereignisse eine Kachel werden */
const RUN_TYPES = new Set<EventType>(["distance", "blocksBroken", "mobsKilled", "damageDealt", "foodEaten"]);
/** Spielraum zwischen Ende des älteren und Beginn des neueren Zeitraums */
const RUN_SLACK_MS = 90_000;

/**
 * Bis Anfang Dezember kamen die Zähler jede Minute: Eine Elytra-Strecke über 5 Minuten waren dann 5 Ereignisse. Im Feed
 * werden direkt aufeinanderfolgende Ereignisse desselben Spielers und derselben Art (Zeitraum `meta.span` schließt an)
 * zu einer Kachel zusammengezählt; sie verlinkt das letzte, die Detailseite zeigt jedes einzeln.
 * Feeds sind meist absteigend sortiert, manche aufsteigend (Detailseite): dann umgedreht rechnen.
 */
function combineRuns(events: TrackerEvent[]): TrackerEvent[] {
  if (events.length > 1 && Date.parse(events[0].at) < Date.parse(events[events.length - 1].at)) return combineRunsDesc([...events].reverse()).reverse();
  return combineRunsDesc(events);
}

/** combineRuns für absteigend sortierte Ereignisse */
function combineRunsDesc(events: TrackerEvent[]): TrackerEvent[] {
  const out: TrackerEvent[] = [];
  const open = new Map<string, { i: number; start: number; items: Map<string, EventItem>; covered: number }>();
  const startOf = (e: TrackerEvent) => Date.parse(e.at) - (typeof e.meta?.span === "number" && e.meta.span > 0 ? e.meta.span : FEED_SPAN_S) * 1000;
  for (const e of events) {
    if (!RUN_TYPES.has(e.type) || !e.player) {
      out.push(e);
      continue;
    }
    const key = `${e.player}|${e.type}`;
    const run = open.get(key);
    const d = e.delta ?? 0;
    const own = unpackItems(e.meta?.items);
    const cover = typeof e.meta?.itemsCover === "number" ? e.meta.itemsCover * d : 0;
    if (run && run.start - Date.parse(e.at) <= RUN_SLACK_MS) {
      const r = out[run.i];
      const delta = (r.delta ?? 0) + d;
      for (const it of own) {
        const x = run.items.get(it.key);
        run.items.set(it.key, x ? { ...x, n: x.n + it.n, min: x.min || it.min } : it);
      }
      run.covered += cover;
      run.start = startOf(e);
      const items = [...run.items.values()].sort((a, b) => b.n - a.n);
      out[run.i] = {
        ...r,
        delta,
        meta: {
          ...r.meta,
          runCount: Number(r.meta?.runCount ?? 1) + 1,
          runFrom: new Date(run.start).toISOString(),
          items: items.length ? packItems(items) : null,
          itemsCover: delta > 0 ? Math.round((run.covered / delta) * 100) / 100 : null,
        },
      };
      continue;
    }
    open.set(key, { i: out.length, start: startOf(e), items: new Map(own.map((x) => [x.key, x])), covered: cover });
    out.push(e);
  }
  return out;
}

/** Ereignisse ohne Spieler: das Typ-Icon ersetzt den Kopf */
const SERVER_TYPES = new Set<EventType>(["server_online", "server_offline", "tracker_start", "record"]);

/** Spieler, der den Tod verursacht hat (aus Feed bzw. /api/player); Mobs und Stürze haben keinen */
function killerId(e: TrackerEvent): string | null {
  return e.type === "death" && typeof e.meta?.killerId === "string" && e.meta.killerId ? e.meta.killerId : null;
}

/** Todesnachricht ohne den Namen des Opfers vorn: "fiel aus zu großer Höhe" */
function deathCause(message: string, victim: unknown): string {
  return typeof victim === "string" && message.startsWith(`${victim} `) ? message.slice(victim.length + 1) : message;
}

/** Kurzer Zusatz rechts neben dem Wert, nur wenn er woanders nicht steht */
function detail(e: TrackerEvent): string | null {
  switch (e.type) {
    case "stream_start":
    case "stream_title":
      return e.meta?.title ? String(e.meta.title) : null;
    case "record":
      return e.meta?.label ? String(e.meta.label) : null;
    case "server_online":
      return "Server online";
    case "server_offline":
      return "Server offline";
    case "tracker_start":
      return "Tracker gestartet";
    case "first_join":
      return "Neu";
    case "death":
      return killerId(e)
        ? null
        : typeof e.meta?.deathMessage === "string"
          ? deathCause(e.meta.deathMessage, e.meta.victimMinecraft)
          : e.meta?.unknown
          ? "unbekannt"
          : e.meta?.inferred
            ? "zugeordnet"
            : null;
    case "achievement":
      return typeof e.meta?.title === "string" ? e.meta.title : null;
    case "chat":
      return typeof e.meta?.message === "string" ? e.meta.message : null;
    case "afk_start":
      return "AFK";
    case "afk_mobs_start":
      return "AFK Mobs";
    case "afk_mobs_end":
      return "AFK Mobs Ende";
    case "afk_blocks_start":
      return "AFK Blöcke";
    case "afk_blocks_end":
      return "AFK Blöcke Ende";
    default:
      return null;
  }
}

/** Satz ohne den Handelnden (sein Kopf steht auf der Kachel): „hat 339 Diamanten auf die Diabank gelegt“ → „339 Diamanten auf die Diabank gelegt“ */
function withoutSubject(e: TrackerEvent, text: string): string {
  if (!e.player) return text;
  const rest = text.replace(/^(hat|ist|wurde) /, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** Art eines Minecraft-Fortschritts, wie im Spiel auf Deutsch */
const ADVANCEMENT_FRAME: Record<string, string> = { task: "Fortschritt", goal: "Ziel", challenge: "Aufgabe" };

/**
 * Zusatzzeile ohne Rohdaten mit Spielernamen: Todesnachricht ohne den Namen des Opfers, beim Achievement weder die
 * Chat-Meldung (wiederholt den Satz) noch die interne ID, die Art auf Deutsch.
 */
function cleanSub(e: TrackerEvent, sub: string): string {
  return sub
    .split(" · ")
    .map((part) => {
      if (part.startsWith("minecraft:")) return null;
      if (e.type === "achievement") return part === e.meta?.message ? null : (ADVANCEMENT_FRAME[part] ?? part);
      if (e.type === "death" && part === e.meta?.deathMessage) {
        const cause = deathCause(part, e.meta?.victimMinecraft ?? e.playerName);
        return cause.charAt(0).toUpperCase() + cause.slice(1);
      }
      return part;
    })
    .filter(Boolean)
    .join(" · ");
}

/**
 * Hover-Text einer Kachel: Art des Ereignisses, was passiert ist, Einzelheiten – ohne Spielernamen (Kopf) und ohne
 * Uhrzeit (steht links). Zeilen, die nur wiederholen, was darüber steht, entfallen.
 */
function tooltip(e: TrackerEvent, label: string, text: string, sub: string | null | undefined, info: string | null, estimated: boolean): string {
  const lines: string[] = [];
  const add = (line: string | null | undefined) => {
    const t = line?.trim();
    if (!t) return;
    const low = t.toLowerCase();
    if (lines.some((l) => l.toLowerCase() === low || l.toLowerCase().includes(low))) return;
    lines.push(t);
  };
  add(label);
  add(withoutSubject(e, text));
  add(sub ? cleanSub(e, sub) : null);
  add(info && e.type === "chat" ? `„${info}“` : info);
  if (estimated) add("Geschätzt (Datenlücke)");
  return lines.join("\n");
}

/**
 * Kompakte Kachel für ein Ereignis. Der volle Satz steht im Tooltip. Überall gleich aufgebaut: Kopf des Handelnden,
 * Pfeil bzw. Schwert zum zweiten Beteiligten, Icon und Wert. Nur der Kopf des Spielers, um den es auf der Seite geht
 * (`focus`), entfällt, wenn er selbst handelt – Beteiligte auf der anderen Seite bleiben immer sichtbar.
 * Ein Klick auf die Kachel öffnet die Detailseite des Ereignisses; ein Klick auf das Symbol (die Art des Ereignisses)
 * zeigt alle Ereignisse dieser Art von diesem Spieler, mit diesem hervorgehoben.
 */
function EventTile({ e, focus, highlight, hrefFor }: { e: TrackerEvent; focus?: string; highlight?: boolean; hrefFor?: (e: TrackerEvent) => string }) {
  const showPlayer = !focus || e.player !== focus;
  const meta = EVENT_META[e.type];
  // Meilensteine eines Zusatzwerts mit dem Icon ihres Werts
  const extraKey = String(e.meta?.board ?? "");
  const IconCmp = Icon[e.type === "milestone" && extraKey in EXTRA_STATS ? (EXTRA_STATS[extraKey as keyof typeof EXTRA_STATS].icon as keyof typeof Icon) : EVENT_ICON[e.type]];
  const sub = meta.sub?.(e);
  const text = meta.text(e);
  const estimated = e.meta?.estimated === true;
  const sentence = [e.player ? `${e.playerName ?? e.player} ${text}` : text, sub, estimated ? "Geschätzt (Datenlücke)" : null].filter(Boolean).join(" · ");
  const badge = e.type === "stream_title" ? null : eventBadge(e);
  // Items aus den Top-10-Listen: ersetzen den Wert, wenn sie fast alles erklären, sonst klein daneben
  const items = eventItems(e);
  const info = detail(e);
  const moment = momentLink(e);
  const vod = moment && !moment.youtube ? moment.href : null;
  const ytMoment = moment?.youtube ? moment.href : null;
  const liveUrl = typeof e.meta?.liveUrl === "string" ? e.meta.liveUrl : null;
  const ytUrl = e.type.startsWith("youtube_") && typeof e.meta?.url === "string" ? e.meta.url : null;
  const link = ytUrl
    ? { href: ytUrl, title: e.type === "youtube_stream_start" || e.type === "youtube_stream_end" ? "Livestream auf YouTube ansehen" : "Auf YouTube ansehen", live: false, youtube: true }
    : ytMoment && !liveUrl
      ? { href: ytMoment, title: "Diesen Moment im YouTube-Livestream ansehen", live: false, youtube: true }
      : liveUrl
        ? { href: liveUrl, title: "Läuft gerade – Stream auf Twitch ansehen", live: true }
        : vod
          ? {
              href: vod,
              title: `${e.type === "clip" ? "Clip auf Twitch ansehen" : e.type === "death" || e.type === "chat" ? "Diesen Moment im VOD ansehen" : "Aufzeichnung auf Twitch ansehen"}${vod.startsWith("/moment") ? " – ist es gelöscht: YouTube oder Clip" : ""}`,
              live: false,
            }
          : null;
  const isShared = e.type === "shared_chat_start" || e.type === "shared_chat_end";
  const withHead = Boolean(e.player) && !SERVER_TYPES.has(e.type) && !isShared;
  // Geteilter Chat: Köpfe aller beteiligten Spieler (höchstens vier), auf jeder Seite
  const sharedIds = isShared ? sharedChatPlayers(e) : [];
  const sharedUuids = isShared ? String(e.meta?.sharedChatUuids ?? "").split(",") : [];
  const sharedNames = isShared ? String(e.meta?.sharedChatNames ?? "").split(", ") : [];
  const offServer = e.type === "stream_start" && e.meta?.onServer === false;
  // Rang / Meilenstein: statt des Listennamens nur das Icon der Liste (Name steht im Tooltip)
  const board = (e.type === "rank" || e.type === "milestone") && BOARD_KEYS.includes(e.meta?.board as BoardKey) ? (e.meta!.board as BoardKey) : null;
  const BoardIcon = board ? Icon[BOARD_ICON[board]] : null;
  const killer = killerId(e);
  const killerName = typeof e.meta?.killerName === "string" ? e.meta.killerName : killer;
  const runCount = Number(e.meta?.runCount ?? 1);
  const run = runCount > 1 && typeof e.meta?.runFrom === "string" ? `${runCount} Abrufe in Folge, ${time(e.meta.runFrom)}–${time(e.at)} Uhr` : null;

  return (
    <li className="tile" id={`ev-${e.id}`} data-tone={meta.tone} data-type={e.type} data-highlight={highlight || undefined} data-full={tooltip(e, meta.label, text, sub, info, estimated) + (run ? `\n${run}` : "")}>
      <Link className="tile__hit" href={hrefFor ? hrefFor(e) : eventDetailHref(e.id)} aria-label={`„${meta.label}“${e.player ? ` von ${e.playerName ?? e.player}` : ""} im Detail`} />
      {withHead && showPlayer ? (
        <Link className="tile__head" href={playerHref(e.player!)} aria-label={e.playerName ?? e.player}>
          <Head id={e.player!} uuid={e.uuid} name={e.playerName} size={32} className="" decorative />
        </Link>
      ) : null}
      {sharedIds.length > 0 && (
        <span className="tile__heads" aria-label={`Geteilter Chat: ${sharedNames.join(", ")}`}>
          {sharedIds.slice(0, 4).map((pid, i) => (
            <Link key={pid} className="tile__head" href={playerHref(pid)} aria-label={sharedNames[i] ?? pid}>
              <Head id={pid} uuid={sharedUuids[i] || null} name={sharedNames[i]} size={32} className="" decorative />
            </Link>
          ))}
        </span>
      )}
      {e.type === "subscription_gift" && typeof e.meta?.giftGiverPlayerId === "string" && (
        <Link
          className="tile__head tile__head--gift"
          href={playerHref(e.meta.giftGiverPlayerId)}
          aria-label={`Geschenk von ${String(e.meta.giftGiverName ?? e.meta.giftGiverPlayerId)}`}
        >
          <Head
            id={e.meta.giftGiverPlayerId}
            uuid={typeof e.meta.giftGiverUuid === "string" ? e.meta.giftGiverUuid : null}
            name={`Geschenk von ${String(e.meta.giftGiverName ?? e.meta.giftGiverPlayerId)}`}
            size={32}
            className=""
            decorative
          />
        </Link>
      )}
      {e.type === "raid" && typeof e.meta?.raidTargetPlayerId === "string" && (
        <span className="tile__raid-arrow" aria-hidden="true">
          <svg viewBox="0 0 16 10" width={12} height={8}>
            <path d="M0 4h11V1l5 4-5 4V6H0z" fill="currentColor" />
          </svg>
        </span>
      )}
      {e.type === "raid" && typeof e.meta?.raidTargetPlayerId === "string" && (
        <Link
          className="tile__head tile__head--raid-target"
          href={playerHref(e.meta.raidTargetPlayerId)}
          aria-label={`Raid-Ziel: ${String(e.meta.raidTargetName ?? e.meta.raidTargetPlayerId)}`}
        >
          <Head
            id={e.meta.raidTargetPlayerId}
            uuid={typeof e.meta.raidTargetUuid === "string" ? e.meta.raidTargetUuid : null}
            name={`Raid-Ziel: ${String(e.meta.raidTargetName ?? e.meta.raidTargetPlayerId)}`}
            size={32}
            className=""
            decorative
          />
        </Link>
      )}
      {e.type === "chat" && typeof e.meta?.channelId === "string" && (
        <>
          <span className="tile__raid-arrow" aria-hidden="true">
            <svg viewBox="0 0 16 10" width={12} height={8}>
              <path d="M0 4h11V1l5 4-5 4V6H0z" fill="currentColor" />
            </svg>
          </span>
          <Link className="tile__head" href={playerHref(e.meta.channelId)} aria-label={`Im Chat von ${String(e.meta.channelName ?? e.meta.channelId)}`}>
            <Head
              id={e.meta.channelId}
              uuid={typeof e.meta.channelUuid === "string" ? e.meta.channelUuid : null}
              name={`Im Chat von ${String(e.meta.channelName ?? e.meta.channelId)}`}
              size={32}
              className=""
              decorative
            />
          </Link>
        </>
      )}
      <Link
        className="tile__icon"
        data-tone={meta.tone}
        href={eventHref(e)}
        title={`Alle „${meta.label}“${e.player ? ` von ${e.playerName ?? e.player}` : ""}`}
        aria-label={`Alle „${meta.label}“${e.player ? ` von ${e.playerName ?? e.player}` : ""} zeigen`}
      >
        <IconCmp aria-hidden="true" />
      </Link>
      {items?.replace ? (
        <span className="tile__items">
          {items.items.map((it) => (
            <span key={it.key} className="tile__item" title={`${it.min ? "mind. " : ""}${it.n.toLocaleString("de-DE")} ${it.name}`}>
              <ItemPic k={it.key} name={it.name} />
              <span className="num">
                {it.min ? "≥" : ""}
                {compact(it.n)}
              </span>
            </span>
          ))}
        </span>
      ) : (
        badge && <span className="tile__val num">{badge}</span>
      )}
      {items && !items.replace && (
        <span className="tile__items tile__items--hint" title={items.items.map((it) => `${it.n.toLocaleString("de-DE")} ${it.name}`).join(", ") + (items.rest ? ` und weitere` : "")}>
          {items.items.map((it) => (
            <ItemPic key={it.key} k={it.key} name={it.name} />
          ))}
          {items.rest > 0 && <span aria-hidden>…</span>}
        </span>
      )}
      {run && (
        <span className="tile__run num" title={run} aria-label={run}>
          {runCount}×
        </span>
      )}
      {estimated && (
        <span className="tile__est" title="Geschätzt (Datenlücke)" aria-label="geschätzt">
          ≈
        </span>
      )}
      {killer && (
        <>
          <span className="tile__raid-arrow tile__killed-by" aria-hidden="true">
            <Icon.sword width={14} height={14} />
          </span>
          <Link className="tile__head tile__head--killer" href={playerHref(killer)} aria-label={`Getötet von ${killerName}`}>
            <Head id={killer} uuid={typeof e.meta?.killerUuid === "string" ? e.meta.killerUuid : null} name={`Getötet von ${killerName}`} size={32} className="" decorative />
          </Link>
        </>
      )}
      {info && <span className="tile__info">{info}</span>}
      {BoardIcon && (
        <span className="tile__board" title={e.meta?.label ? String(e.meta.label) : undefined}>
          <BoardIcon aria-hidden="true" />
        </span>
      )}
      {offServer && (
        <span className="tile__flag" title="Nicht auf dem Server">
          ⌂
        </span>
      )}
      {link && (
        <a className={"youtube" in link ? "tile__link tile__link--youtube" : "tile__link"} href={link.href} target="_blank" rel="noopener" title={link.title} aria-label={link.title}>
          {link.live ? <span className="dot dot--live" /> : "youtube" in link ? <Icon.youtube aria-hidden="true" /> : <Icon.twitch aria-hidden="true" />}
        </a>
      )}
      <span className="sr-only">{sentence}</span>
    </li>
  );
}

/** Bild eines Items (Textur aus /mc), sonst die Anfangsbuchstaben */
function ItemPic({ k, name }: { k: string; name: string }) {
  return <McIcon k={k} name={name} className="tile__pic" />;
}
/** 1.800 → 1,8k ab 10.000, sonst ausgeschrieben */
const compact = (n: number) => (n >= 10_000 ? `${(n / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 })}k` : n.toLocaleString("de-DE"));

/** Feed: links die Minute, rechts alle Ereignisse dieser Minute als Kacheln. */
export function EventFeed({
  events,
  focus,
  highlight,
  empty = "Noch nichts passiert. Der Tracker braucht erst zwei Abfragen, um Unterschiede zu sehen.",
  getTimeState,
  isShown = isShownEvent,
  hrefFor,
  gapDays,
}: {
  events: TrackerEvent[];
  /** Spieler, um den es auf der Seite geht: sein eigener Kopf entfällt, wenn er selbst handelt */
  focus?: string;
  /** Hervorgehobenes Ereignis (nach einem Klick auf eine Kachel) */
  highlight?: string;
  empty?: string;
  getTimeState?: (at: string) => { server: boolean; live: boolean; href?: string };
  /** Was im Feed erscheint (Standard: feste Schwellen; Seiten übergeben die Tages-Schwellen, lib/events/feedThresholds.ts) */
  isShown?: (e: TrackerEvent) => boolean;
  /** Ziel beim Klick auf eine Kachel (Standard: Detailseite des Ereignisses, lib/events/events.ts eventDetailHref) */
  hrefFor?: (e: TrackerEvent) => string;
  /** Minuten ohne Tracker-Daten je Tag (JJJJ-MM-TT): Hinweis an der Tagesüberschrift */
  gapDays?: Record<string, number>;
}) {
  const shown = events.filter(isShown);
  if (shown.length === 0) return <p className="st-online__empty">{empty}</p>;
  // Strecke: kurze Elytra-/Bootsfahrten schaffen die Minuten-Schwelle leicht, deshalb muss der ganze Lauf die volle
  // Schwelle (5-Minuten-Wert) erreichen
  const visibleEvents = combineRuns(combineGiftSubscriptions(shown)).filter((e) => e.type !== "distance" || isShown({ ...e, meta: { ...e.meta, span: FEED_SPAN_S } }));
  const out: React.ReactNode[] = [];
  let lastDay = "";
  let lastMin = "";
  let bucket: TrackerEvent[] = [];
  const flush = () => {
    if (bucket.length === 0) return;
    const first = bucket[0];
    const timeState = getTimeState?.(first.at);
    const presence = timeState ? (timeState.server && timeState.live ? "both" : timeState.server ? "server" : timeState.live ? "live" : "none") : undefined;
    const timeTitle = timeState
      ? `${timeState.server ? "Auf dem Server" : "Nicht auf dem Server"} · ${timeState.live ? "Live auf Twitch" : "Nicht live"}${timeState.href ? " · Im VOD ansehen" : ""}`
      : undefined;
    out.push(
      <li key={`m-${first.id}`} className="feed__min">
        {timeState?.href ? (
          <a className="feed__time" data-presence={presence} href={timeState.href} target="_blank" rel="noopener noreferrer" title={timeTitle} aria-label={`${time(first.at)} · ${timeTitle}`}>
            {time(first.at)}
          </a>
        ) : (
          <time className="feed__time" data-presence={presence} dateTime={first.at} title={timeTitle}>
            {time(first.at)}
          </time>
        )}
        <ul className="tiles">
          {bucket.map((e) => (
            <EventTile key={e.id} e={e} focus={focus} highlight={e.id === highlight} hrefFor={hrefFor} />
          ))}
        </ul>
      </li>,
    );
    bucket = [];
  };
  for (const e of visibleEvents) {
    const d = new Date(e.at);
    const k = isoDayFmt.format(d);
    const m = `${k} ${time(e.at)}`;
    if (m !== lastMin) {
      flush();
      lastMin = m;
    }
    if (k !== lastDay) {
      lastDay = k;
      out.push(
        <li key={`day-${k}`} className="feed__day">
          <span aria-hidden="true">{dayLongFmt.format(d)}</span>
          {(gapDays?.[k] ?? 0) >= 15 && <GapMark text={`${gapText(gapDays![k])}: Ereignisse fehlen`} />}
        </li>,
      );
    }
    bucket.push(e);
  }
  flush();
  return <ol className="feed">{out}</ol>;
}
