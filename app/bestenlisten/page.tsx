import { ForecastMark } from "@/components/ForecastCards";
import { getForecast } from "@/lib/stats/forecast";
import { itemForecast, restForecast } from "@/lib/stats/forecastList";
import { FORECAST_KEYS, type ForecastKey } from "@/lib/stats/forecastModel";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Board, BoardPlace } from "@/components/Board";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import type { Metadata } from "next";
import { loadTracker } from "@/lib/core/data";
import { num } from "@/lib/ui/format";
import { SOURCES } from "@/lib/ui/sources";
import type { SpecialKey, TopCategory } from "@/lib/stats/leaderboards";
import { BoardValue } from "@/components/BoardValue";
import { BoardMove } from "@/components/BoardMove";
import { passedPlayers } from "@/lib/stats/boardRows";
import { isAfkKey, listMetric, listRanksBefore, listRows, type ListKey, type ListRow } from "@/lib/stats/leaderboardRows";
import type { Icon } from "@/components/Icons";
import { HowLink } from "@/components/HowLink";
import { ItemPicker } from "@/components/ItemPicker";
import { graphHref } from "@/lib/stats/graphQuery";
import {
  LEADERBOARDS,
  LEADERBOARD_GROUPS,
  LEADERBOARD_KEYS,
  BOARD_SOURCES,
  NO_HISTORY_KEYS,
  boardHref,
  groupSource,
  isLeaderboardKey,
  itemBoardMeta,
  itemOptions,
  itemHref,
  parseItemParam,
  type LeaderboardMeta,
} from "@/lib/stats/leaderboards";

export const metadata: Metadata = {
  title: "Bestenlisten",
  description: "Bestenlisten von Craft Attack 14: meiste Spielzeit, meiste Tode, abgebaute Blöcke, getötete Mobs und viele mehr.",
};

/** Vergleichszeitraum für die ▲/▼-Anzeige */
const SPANS = {
  "1h": { hours: 1, label: "1 Stunde" },
  "6h": { hours: 6, label: "6 Stunden" },
  "12h": { hours: 12, label: "12 Stunden" },
  "24h": { hours: 24, label: "24 Stunden" },
  "7d": { hours: 168, label: "7 Tagen" },
} as const;
type Span = keyof typeof SPANS;

/** Gewählte Liste mit Zeilen, früheren Plätzen und Links */
async function loadBoard(props: PageProps<"/bestenlisten">) {
  const sp = await props.searchParams;
  const raw = typeof sp.liste === "string" ? sp.liste : "playtimeSeconds";
  const item = raw === "top" ? parseItemParam(typeof sp.item === "string" ? sp.item : undefined) : null;
  const key: ListKey | "top" = item ? "top" : isLeaderboardKey(raw) ? raw : "playtimeSeconds";
  const span: Span = typeof sp.seit === "string" && sp.seit in SPANS ? (sp.seit as Span) : "24h";
  const hours = SPANS[span].hours;
  // ▲▼ gibt es überall, wo der Tracker einen früheren Stand kennt (Twitch-Abos zählen erst seit der IRC-Erfassung)
  const hasMovement = key !== "twitchSubs" && key !== "twitchBits" && key !== "twitchEarnings" && !NO_HISTORY_KEYS.includes(key as SpecialKey);
  // Auswahl „Quelle“: zeigt nur die Rubriken dieser Quelle; ohne = alle
  const quelle = BOARD_SOURCES.find((q) => q === sp.quelle) ?? null;
  const [{ state, now }, ranksBefore] = await Promise.all([loadTracker(), listRanksBefore(key, item, hours)]);
  const players = Object.values(state.players);
  const options = itemOptions(players);
  const itemName = item ? (options[item.category]?.find((o) => o.key === item.key)?.name ?? item.key) : "";
  const b: LeaderboardMeta = key === "top" ? itemBoardMeta(item!.category, itemName) : LEADERBOARDS[key];

  const [{ rows, fmt }, fc] = await Promise.all([listRows(key, item, state, now), isForecastKey(key) ? getForecast().then((r) => r.value) : null]);
  // Einzelne Items und Vielfalt: Prognose erst jetzt rechnen (eine Stunde zwischengespeichert)
  const current = () => new Map(rows.map((r) => [r.id, r.value]));
  const lf = item
    ? await itemForecast(item.category, item.key, current()).catch(() => null)
    : key.startsWith("rest-")
      ? await restForecast(key.slice("rest-".length) as TopCategory, current()).catch(() => null)
      : null;
  const forecastOf = (id: string) => (fc && isForecastKey(key) ? fc.players[id]?.[key] : lf?.players[id]);
  const day0 = fc?.day0 ?? lf?.day0 ?? null;
  const people = day0 ? Object.fromEntries(Object.values(state.players).map((p) => [p.id, { name: p.name, uuid: p.uuid ?? undefined }])) : {};
  const graphMetric = listMetric(key, item);
  // Zeitraum wechseln, ohne die gewählte Liste (bei Einzel-Items samt Item) zu verlieren
  const spanHref = (s: Span) =>
    key === "top" ? `${itemHref(item!.category, item!.key)}${s !== "24h" ? `&seit=${s}` : ""}` : boardHref(key, s, quelle);
  const meta = (e: ListRow) => {
    // Listen mit Prognose: nur die nächste Bewegung
    if (day0) return <ForecastMark f={forecastOf(e.id)} day0={day0} people={people} />;
    if (e.note) return e.note;
    if (isAfkKey(key)) return e.afkNow ? (key === "afk" ? "gerade AFK" : "farmt gerade") : "";
    if (key === "tracked") return e.online ? "läuft" : "";
    return "";
  };

  return { quelle, key, spanHref, span, options, item, hasMovement, b, rows, ranksBefore, meta, graphMetric, fmt };
}
type BoardView = Awaited<ReturnType<typeof loadBoard>>;
const isForecastKey = (k: string): k is ForecastKey => (FORECAST_KEYS as readonly string[]).includes(k);

async function Boards(props: PageProps<"/bestenlisten">) {
  const v = await loadBoard(props);
  return (
    <>
      <PageHead eyebrow="Mehr als Top 10" title="Bestenlisten">
        <p>Jeder Spieler, den der Tracker je gesehen hat – nicht nur die Top 10 der API.</p>
      </PageHead>

      <Section tone="paper" tight wrap="bl-layout">
        {/* Auswahl links, die Liste daneben sofort sichtbar (schmal: Liste zuerst) */}
        <Auswahl v={v} />

        <Liste v={v} />
        <HowLink section="bestenlisten" />
        <a className="bl-jump" href="#listen">
          Liste wechseln ↓
        </a>
      </Section>
    </>
  );
}

/** Quelle, Liste, einzelnes Item und Vergleichszeitraum */
function Auswahl({ v }: { v: BoardView }) {
  const { quelle, key, spanHref, span, options, item, hasMovement } = v;
  return (
    <aside className="bl-side" id="listen" aria-label="Liste wählen">
    <div className="ev-filters">
      <div className="ev-filters__row">
        <p className="eyebrow">Quelle</p>
        <ul className="filters" aria-label="Quelle">
          <li>
            <Link className="tag" data-tone="white" aria-current={!quelle ? "true" : undefined} href={key === "top" ? spanHref(span) : boardHref(key, span)}>
              Alle
            </Link>
          </li>
          {BOARD_SOURCES.map((q) => {
            // Gehört die gewählte Liste nicht zur Quelle, springt die Auswahl auf deren erste Liste
            const own = key !== "top" && groupSource(LEADERBOARDS[key].group) === q;
            const first = LEADERBOARD_KEYS.find((k) => groupSource(LEADERBOARDS[k].group) === q)!;
            return (
              <li key={q}>
                <Link className="tag bl-src" data-tone="white" data-src={q} aria-current={quelle === q ? "true" : undefined} href={boardHref(own ? (key as ListKey) : first, span, q)}>
                  {SOURCES[q].label}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      {LEADERBOARD_GROUPS.filter((g) => !quelle || groupSource(g.key) === quelle).map((g) => {
        const keys = LEADERBOARD_KEYS.filter((k) => LEADERBOARDS[k].group === g.key);
        if (keys.length === 0) return null;
        return (
          <div key={g.key} className="ev-filters__row">
            <p className="eyebrow">{g.label}</p>
            <ul className="filters" aria-label={`Listen: ${g.label}`}>
              {keys.map((k) => (
                <li key={k}>
                  <Link className="tag" data-tone="white" aria-current={k === key ? "true" : undefined} href={boardHref(k, span, quelle)} title={LEADERBOARDS[k].sub}>
                    <span className="swatch" data-tone={LEADERBOARDS[k].tone} aria-hidden="true" />
                    {LEADERBOARDS[k].title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {(!quelle || quelle === "server") && (
      <div className="ev-filters__row">
        <p className="eyebrow">Einzeln</p>
        <ItemPicker options={options} selected={item ? [`${item.category}|${item.key}`] : []} hrefPrefix="/bestenlisten?liste=top&item=" initialCategory={item?.category} />
      </div>
      )}
    </div>
    {hasMovement && (
      <ul className="filters" aria-label="Vergleichszeitraum" style={{ marginTop: 8 }}>
        {(Object.keys(SPANS) as Span[]).map((sKey) => (
          <li key={sKey}>
            <Link className="tag" data-tone={sKey === span ? undefined : "white"} aria-current={sKey === span ? "true" : undefined} href={spanHref(sKey)}>
              ▲▼ vs. {SPANS[sKey].label}
            </Link>
          </li>
        ))}
      </ul>
    )}
    </aside>
  );
}

/** Alle Plätze der gewählten Liste */
function Liste({ v }: { v: BoardView }) {
  const { b, rows, key, ranksBefore, span, meta, graphMetric, fmt, hasMovement } = v;
  const empty = `Noch keiner. ${key === "followers" ? "Die Liste füllt sich, sobald Follower-Zuwächse während Server-Sessions erfasst werden." : "Die Liste füllt sich, sobald Spieler in der API auftauchen."}`;
  const title = (
    <>
      {b.title} <span className="num">({num(rows.length)})</span>
    </>
  );
  return (
    <Board full id="fb-h" tone={b.tone} icon={b.icon as keyof typeof Icon} title={title} sub={b.sub} empty={empty}>
      {rows.map((e, i) => {
        const before = ranksBefore[e.id];
        return (
          <BoardPlace
            key={e.id}
            full
            gap
            rank={i + 1}
            player={e}
            meta={meta(e)}
            value={key === "damageDealt" ? <BoardValue k={key} v={e.value} /> : fmt(e.value)}
            graph={graphMetric && graphHref(graphMetric, [e.id])}
            move={
              hasMovement && (
                <BoardMove
                  diff={before === undefined ? null : before - (i + 1)}
                  title={`Vor ${SPANS[span].label} Platz ${before}`}
                  newTitle={`Vor ${SPANS[span].label} noch nicht erfasst`}
                  href={graphMetric ? graphHref(graphMetric, [e.id, ...passedPlayers(rows, i, ranksBefore)], span) : null}
                />
              )
            }
          />
        );
      })}
    </Board>
  );
}

/** Öffnet sofort mit Überschrift und Platzhaltern; die Daten werden nachgestreamt. */
export default function Page(props: PageProps<"/bestenlisten">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Mehr als Top 10" title="Bestenlisten" />}>
      <Boards {...props} />
    </Suspense>
  );
}
