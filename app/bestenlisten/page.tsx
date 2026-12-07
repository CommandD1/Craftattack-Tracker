import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import type { Metadata } from "next";
import { loadTracker } from "@/lib/data";
import { ago, num } from "@/lib/format";
import { SOURCES } from "@/lib/sources";
import type { SpecialKey } from "@/lib/leaderboards";
import { BoardValue } from "@/components/BoardValue";
import { BoardMove } from "@/components/BoardMove";
import { BoardValLink } from "@/components/BoardValLink";
import { passedPlayers } from "@/lib/boardRows";
import { isAfkKey, isBoardKey, listMetric, listRanksBefore, listRows, type ListKey, type ListRow } from "@/lib/leaderboardRows";
import { Icon } from "@/components/Icons";
import { Head } from "@/components/Head";
import { HowLink } from "@/components/HowLink";
import { ItemPicker } from "@/components/ItemPicker";
import { graphHref } from "@/lib/graphQuery";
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
} from "@/lib/leaderboards";

export const metadata: Metadata = { title: "Bestenlisten" };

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

  const { rows, fmt } = await listRows(key, item, state, now);
  const inApi = new Set((isBoardKey(key) ? (state.latest?.boards?.[key] ?? []) : []).map((e) => e.id));
  const IconCmp = Icon[b.icon as keyof typeof Icon] ?? Icon.trophy;
  const graphMetric = listMetric(key, item);
  // Zeitraum wechseln, ohne die gewählte Liste (bei Einzel-Items samt Item) zu verlieren
  const spanHref = (s: Span) =>
    key === "top" ? `${itemHref(item!.category, item!.key)}${s !== "24h" ? `&seit=${s}` : ""}` : boardHref(key, s, quelle);
  const meta = (e: ListRow) => {
    if (e.note) return e.note;
    if (isAfkKey(key)) return e.afkNow ? (key === "afk" ? "gerade AFK" : "farmt gerade") : "";
    if (key === "tracked") return e.online ? "läuft" : "";
    if (key === "playtimeSeconds") return inApi.has(e.id) ? "" : e.playtimeSource === "estimate" ? "geschätzt" : e.playtimeSource === "tracker" ? "Tracker" : "API-Wert";
    if (isBoardKey(key) && inApi.has(e.id)) return "";
    // Älter als eine Stunde: Stand dazuschreiben
    return e.at && now - Date.parse(e.at) > 3600_000 ? `Stand ${ago(e.at, now)}` : "";
  };

  return { quelle, key, spanHref, span, options, item, hasMovement, b, IconCmp, rows, ranksBefore, meta, graphMetric, fmt };
}
type BoardView = Awaited<ReturnType<typeof loadBoard>>;

async function Boards(props: PageProps<"/bestenlisten">) {
  const v = await loadBoard(props);
  return (
    <>
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">Mehr als Top 10</p>
          <h1 className="t-1">Bestenlisten</h1>
          <p>Jeder Spieler, den der Tracker je gesehen hat – nicht nur die Top 10 der API.</p>
        </div>
      </section>

      <section className="block block--tight" data-tone="paper">
        <div className="wrap bl-layout">
          {/* Auswahl links, die Liste daneben sofort sichtbar (schmal: Liste zuerst) */}
          <Auswahl v={v} />

          <Liste v={v} />
          <HowLink section="bestenlisten" />
          <a className="bl-jump" href="#listen">
            Liste wechseln ↓
          </a>
        </div>
      </section>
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
  const { b, IconCmp, rows, key, ranksBefore, span, meta, graphMetric, fmt, hasMovement } = v;
  return (
    <section className="box st-board bl-main" data-tone={b.tone} aria-labelledby="fb-h">
      <header className="st-board__head">
        <span className="st-board__icon">
          <IconCmp aria-hidden="true" />
        </span>
        <div>
          <h2 className="t-3" id="fb-h">
            {b.title} <span className="num">({num(rows.length)})</span>
          </h2>
          <p className="st-board__sub">
            {b.sub}

          </p>
        </div>
      </header>
      <ol className="st-board__list st-board__list--full">
        {rows.length === 0 ? (
          <li className="st-board__note">
            Noch keiner. {key === "followers" ? "Die Liste füllt sich, sobald Follower-Zuwächse während Server-Sessions erfasst werden." : "Die Liste füllt sich, sobald Spieler in der API auftauchen."}
          </li>
        ) : (
          rows.map((e, i) => {
            const before = ranksBefore[e.id];
            const diff = before === undefined ? null : before - (i + 1);
            const title = `Vor ${SPANS[span].label} Platz ${before}`;
            return (
              <li key={e.id}>
                <Link className="st-board__row st-board__row--full" href={`/spieler/${encodeURIComponent(e.id)}`}>
                  <span className="st-board__rank num">{i + 1}</span>
                  <Head id={e.id} uuid={e.uuid} name={e.name} decorative />
                  <span className="st-board__name">
                    {e.name}
                    {e.online && <span className="dot" style={{ display: "inline-block", marginLeft: 8, verticalAlign: "middle" }} title="online" />}
                  </span>
                  <span className="st-board__meta">{meta(e)}</span>
                  <span className="st-board__val num" data-linked={graphMetric ? true : undefined} aria-hidden={graphMetric ? true : undefined}>
                    {key === "damageDealt" ? <BoardValue k={key} v={e.value} /> : fmt(e.value)}
                  </span>
                  {/* Platzhalter: der Pfeil liegt als eigener Link darüber */}
                  <span className="st-board__mv" aria-hidden="true" />
                </Link>
                {graphMetric && (
                  <BoardValLink href={graphHref(graphMetric, [e.id])} name={e.name}>
                    {key === "damageDealt" ? <BoardValue k={key} v={e.value} /> : fmt(e.value)}
                  </BoardValLink>
                )}
                {hasMovement && (
                  <BoardMove
                    diff={diff}
                    title={title}
                    newTitle={`Vor ${SPANS[span].label} noch nicht erfasst`}
                    href={graphMetric ? graphHref(graphMetric, [e.id, ...passedPlayers(rows, i, ranksBefore)], span) : null}
                  />
                )}
              </li>
            );
          })
        )}
      </ol>
    </section>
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
