import { PageHead } from "@/components/PageHead";
import { getTrackerGaps } from "@/lib/players/sessions";
import { gapMinutesByDay } from "@/components/GapMark";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import type { Metadata } from "next";
import { craftFilter, loadTracker } from "@/lib/core/data";
import { EVENT_GROUPS, EVENT_META, EVENT_TYPES, LEGACY_EVENT_GROUP, eventPlayers, typesForGroup } from "@/lib/events/events";
import { TopicLabel } from "@/components/TopicLabel";
import { getFeedFilter } from "@/lib/events/feedThresholds";
import { BOARD_KEYS, type BoardKey, type EventType } from "@/lib/core/types";
import { graphHref } from "@/lib/stats/graphQuery";
import { boardHref } from "@/lib/stats/leaderboards";
import { compareHref } from "@/lib/ui/compareHref";
import { num } from "@/lib/ui/format";
import { EventFeed } from "@/components/EventFeed";
import { EVENT_ICON, Icon } from "@/components/Icons";
import { getAllSessions } from "@/lib/players/sessions";
import { getPlayerEventTimeState } from "@/lib/events/playerEventStatus";
import { PlayerMultiNav } from "@/components/PlayerMultiNav";
import { SegCaption, SegLinks } from "@/components/Seg";
import { DayPicker } from "@/components/DayPicker";
import { berlinDay } from "@/lib/core/berlin";
import { isValidDay } from "@/lib/core/days";
import { ScrollToHighlight } from "@/app/ereignisse/ScrollToHighlight";
import { PresenceLegend } from "@/components/HowLink";
import { SCOPE_HINT, SCOPE_LABEL, scopeOf, type Scope } from "@/lib/players/craftScope";


export const metadata: Metadata = {
  title: "Ereignisse",
  description: "Alle Ereignisse von Craft Attack 14 mit Uhrzeit: Tode, Fortschritte, Joins, Streams und Ingame-Chat, oft mit Link zur Stelle im VOD.",
};

const PAGE = 100;

/** Öffnet sofort mit Überschrift und Platzhaltern; die Daten werden nachgestreamt. */
export default function Page(props: PageProps<"/ereignisse">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Chronik" title="Ereignisse" />}>
      <Events searchParams={props.searchParams} />
    </Suspense>
  );
}

type Query = { g?: string; t?: string; wo?: string; spieler?: string; seite?: string; ev?: string; tag?: string };

function qs(o: Query) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

async function Events({ searchParams }: { searchParams: PageProps<"/ereignisse">["searchParams"] }) {
  const sp = await searchParams;
  // Alte Gruppen-Links (?g=death, ?g=server …) auf die gemeinsamen Rubriken abbilden
  const legacy = LEGACY_EVENT_GROUP[str(sp.g) ?? ""];
  const t = EVENT_TYPES.includes(str(sp.t) as EventType) ? (str(sp.t) as EventType) : legacy?.t;
  // Einzeltyp gewinnt über die Gruppe; Gruppe des Typs wird mit angezeigt
  // Früher `wo=twitch` (nur Twitch) – heute die Kategorie Twitch
  const g = t ? EVENT_GROUPS.find((grp) => grp.types.includes(t))?.key : (legacy?.g ?? str(sp.g) ?? (str(sp.wo) === "twitch" ? "twitch" : undefined));
  // Standard CraftAttack: Twitch-Ereignisse nur aus Streams auf dem Server (lib/players/craftScope.ts)
  const scope: Scope = scopeOf(str(sp.wo));
  const where = scope === "alles" ? "alles" : undefined;
  // Sprung zu einem Datum (früher Zeitraum `zeit`, der entfällt): Seite mit dem neuesten Ereignis dieses Tages
  const tag = isValidDay(str(sp.tag)) ? str(sp.tag) : undefined;
  // Hervorgehobenes Ereignis (Klick auf eine Kachel): seine Seite wird gezeigt
  const ev = str(sp.ev);

  const { state, events, now } = await loadTracker();
  // Mehrere Spieler: `spieler=a,b`; ein Ereignis zählt, wenn irgendein gewählter Spieler beteiligt ist
  const players = [...new Set((str(sp.spieler) ?? "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => x && state.players[x]))];
  const player = players.length === 1 ? players[0] : undefined;
  const q: Query = { g, t, wo: where, spieler: players.join(",") || undefined };

  // Basisfilter (ohne Kategorie), damit die Zusammenfassung pro Kategorie stimmt
  const [isShown, gapDays] = await Promise.all([getFeedFilter(), getTrackerGaps().then(gapMinutesByDay)]);
  let base = [...events].reverse().filter(isShown);
  if (scope === "ca") {
    const inCa = await craftFilter(events, state, now);
    base = base.filter(inCa);
  }
  if (players.length) base = base.filter((e) => eventPlayers(e).some((id) => players.includes(id)));

  const types = t ? [t] : typesForGroup(g);
  const list = types ? base.filter((e) => types.includes(e.type)) : base;

  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  // Tage mit Treffern für die Datumsauswahl (Liste ist neueste zuerst)
  const dayOf = (e: (typeof list)[number]) => berlinDay(Date.parse(e.at));
  const listDays = [...new Set(list.map(dayOf))];
  const tagIndex = !ev && tag ? list.findIndex((e) => dayOf(e) <= tag) : -1;
  const focusId = ev ?? (tagIndex >= 0 ? list[tagIndex].id : undefined);
  const evIndex = ev ? list.findIndex((e) => e.id === ev) : tagIndex;
  const page = evIndex >= 0 ? Math.floor(evIndex / PAGE) + 1 : Math.min(pages, Math.max(1, Number(sp.seite ?? 1) || 1));
  const slice = list.slice((page - 1) * PAGE, page * PAGE);
  const getTimeState = player
    ? await getPlayerEventTimeState({
        playerEvents: events.filter((event) => event.player === player),
        displayEvents: slice,
        serverSessions: (await getAllSessions()).filter((session) => session.player === player),
        liveSince: state.players[player]?.liveSince ?? null,
        liveLogin: state.players[player]?.live?.login ?? state.players[player]?.twitchLogin ?? null,
        now,
      })
    : undefined;

  const groupCounts = EVENT_GROUPS.map((grp) => ({ ...grp, n: base.filter((e) => grp.types.includes(e.type)).length }));
  const groupTypes = g ? typesForGroup(g) ?? [] : [];
  const typeCounts = groupTypes.map((ty) => ({ type: ty, n: base.filter((e) => e.type === ty).length }));

  // Bestenliste/Graph zur gewählten Art (Tode, Diamanten …), sonst keine
  const boardKey: BoardKey | null = t && (BOARD_KEYS as string[]).includes(t) ? (t as BoardKey) : null;
  const playerOptions = Object.values(state.players)
    .map((p) => ({ id: p.id, name: p.name, uuid: p.uuid, online: p.online }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  return (
    <>
      <PageHead eyebrow="Chronik" title="Ereignisse">
        <p>
          Jede Änderung in den offiziellen Stats oder im Twitch-Chat, mit Uhrzeit
        </p>
      </PageHead>

      <Section tone="paper" tight>
        <ul className="grid ev-summary" aria-label="Kategorien">
          <li>
            <Link href={`/ereignisse${qs({ ...q, g: undefined, t: undefined })}`} aria-current={!g ? "true" : undefined} data-tone={!g ? "ink" : "white"}>
              <span className="num">{num(base.length)}</span>
              <span className="eyebrow">Alles</span>
            </Link>
          </li>
          {groupCounts.map((grp) => (
            <li key={grp.key}>
              <Link
                href={`/ereignisse${qs({ ...q, g: grp.key, t: undefined })}`}
                aria-current={g === grp.key && !t ? "true" : undefined}
                data-tone={g === grp.key ? "ink" : "white"}
              >
                <span className="num">{num(grp.n)}</span>
                <span className="eyebrow">
                  <TopicLabel t={grp} />
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <div className="ev-filters">
          {typeCounts.length > 1 && (
            <div className="ev-filters__row">
              <p className="eyebrow">Art</p>
              <ul className="filters" aria-label="Art">
                <li>
                  <Link className="tag" aria-current={!t ? "true" : undefined} href={`/ereignisse${qs({ ...q, t: undefined })}`}>
                    Alle
                  </Link>
                </li>
                {typeCounts.map(({ type, n }) => {
                  const IconCmp = Icon[EVENT_ICON[type]];
                  return (
                    <li key={type}>
                      <Link className="tag" aria-current={t === type ? "true" : undefined} href={`/ereignisse${qs({ ...q, t: type })}`}>
                        <IconCmp width={14} height={14} aria-hidden="true" /> {EVENT_META[type].label} <span className="num">({num(n)})</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Gleiche Bausteine wie auf den übrigen Seiten: Schalter (SegLinks) und Spielerauswahl */}
          <div className="ev-segs">
            {listDays.length > 0 && (
              <div className="ca-filter ev-jump">
                <SegCaption caption="Datum" title="Zu einem Tag springen: nur Tage mit Treffern für die aktuellen Filter">
                <DayPicker
                  hrefs={Object.fromEntries(listDays.map((d) => [d, `/ereignisse${qs({ ...q, tag: d })}`]))}
                  day={tagIndex >= 0 ? dayOf(list[tagIndex]) : slice[0] ? dayOf(slice[0]) : listDays[0]}
                  today={berlinDay(now)}
                  label="Zu Datum springen"
                />
                </SegCaption>
              </div>
            )}
            <div className="ca-filter">
              <SegLinks caption="Daten" label="Daten" items={(["ca", "alles"] as const).map((sc) => ({ key: sc, label: SCOPE_LABEL[sc], hint: SCOPE_HINT[sc] }))} value={scope} href={(k) => `/ereignisse${qs({ ...q, wo: k === "alles" ? "alles" : undefined })}`} scroll={false} />
            </div>
          </div>
          <div className="pick-row">
            <PlayerMultiNav players={playerOptions} selected={players} path="/ereignisse" query={{ g, t, wo: where }} />
            {/* Gleiche Links wie neben der Auswahl auf /bestenlisten und /graph */}
            {(players.length > 0 || boardKey) && (
              <p className="pick-row__links">
                {[
                  players.length > 0 && (
                    <Link key="gr" href={graphHref(boardKey ?? "playtimeSeconds", players)}>
                      Im Graph
                    </Link>
                  ),
                  players.length === 2 && (
                    <Link key="cmp" href={compareHref(players[0], players[1])}>
                      ⇄ Vergleichen
                    </Link>
                  ),
                  boardKey && (
                    <Link key="bl" href={`${boardHref(boardKey)}${players.length ? `${boardKey === "playtimeSeconds" ? "?" : "&"}spieler=${players.map(encodeURIComponent).join(",")}` : ""}`}>
                      Bestenliste
                    </Link>
                  ),
                ]
                  .filter(Boolean)
                  .flatMap((x, i) => (i ? [" · ", x] : [x]))}
              </p>
            )}
          </div>
        </div>

        <div className="section-head">
          <p className="muted num">
            {num(total)} Treffer
            {pages > 1 ? ` · Seite ${page} von ${pages}` : ""}
          </p>
          {(g || t || where || players.length > 0) && (
            <Link className="btn btn--small" data-tone="white" href="/ereignisse">
              Filter zurücksetzen
            </Link>
          )}
        </div>

        <EventFeed events={slice} focus={player} highlight={evIndex >= 0 ? focusId : undefined} getTimeState={getTimeState} isShown={isShown} gapDays={gapDays} />
        {evIndex >= 0 && <ScrollToHighlight id={`ev-${focusId}`} />}
        {player && (
          <PresenceLegend />
        )}

        {pages > 1 && (
          <nav className="pagination" aria-label="Seiten">
            {page > 1 && (
              <Link className="btn btn--small" data-tone="white" href={`/ereignisse${qs({ ...q, seite: String(page - 1) })}`}>
                ← Neuer
              </Link>
            )}
            <span className="btn btn--small" data-tone="ink" aria-current="true">
              {page} / {pages}
            </span>
            {page < pages && (
              <Link className="btn btn--small" data-tone="white" href={`/ereignisse${qs({ ...q, seite: String(page + 1) })}`}>
                Älter →
              </Link>
            )}
          </nav>
        )}
      </Section>
    </>
  );
}
