import { GanttHead } from "@/components/GanttHead";
import { DayLinks } from "@/components/DayLinks";
import { dayLinkKinds } from "@/lib/ui/dayLinkKinds";
import { SegLinks } from "@/components/Seg";
import { playerHref } from "@/lib/ui/playerHref";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/Skeletons";
import type { Metadata } from "next";
import { loadTracker } from "@/lib/core/data";
import { getDayTimeline, getTimelapse } from "@/lib/stats/dayTimeline";
import { duration, num, time } from "@/lib/ui/format";
import { DayPicker } from "@/components/DayPicker";
import { daysFor, getEventDays, getOnlineDays, spanDays, type DaySets } from "@/lib/players/activeDays";
import { getCostreamSpans } from "@/lib/twitch/costreamPairs";
import { loadAllSessions } from "@/lib/players/sessions";
import { caSpans, onlineIndex } from "@/lib/players/onlineSpans";
import { Timelapse } from "@/components/Timelapse";
import { GanttLiveSegment } from "@/components/GanttLiveSegment";
import { findVodAt } from "@/lib/twitch/twitch";
import { clipsBetween, vodsOverlapping } from "@/lib/media/moments";
import { getYoutubeLives } from "@/lib/youtube/youtubeLive";
import type { LiveVod } from "@/components/GanttLiveSegment";
import { Head } from "@/components/Head";
import { HowLink } from "@/components/HowLink";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerMultiNav } from "@/components/PlayerMultiNav";
import { PickBand } from "@/components/PickBand";
import { VoiceView } from "./VoiceView";
import { CostreamView } from "./CostreamView";
import { CaFilter } from "@/components/CaFilter";
import { caModeOf } from "@/lib/players/onlineSpans";

export const metadata: Metadata = {
  title: "Zeitstrahl",
  description: "Wer bei Craft Attack 14 wann auf dem Server war und gestreamt hat, Tag für Tag als Zeitstrahl.",
};

const dayLong = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" });
const HOURS = [0, 3, 6, 9, 12, 15, 18, 21];

/** Sortierung der Gantt-Liste (?sortieren=…) */
const SORTS = [
  { key: "spielzeit", label: "Spielzeit", hint: "Online-Zeit an diesem Tag, inklusive AFK" },
  { key: "aktiv", label: "Aktiv auf dem Server", hint: "Online-Zeit ohne AFK" },
  { key: "afk", label: "AFK-Zeit", hint: "Laut Server: online, aber mindestens 5 Minuten keine Bewegung" },
  { key: "afkmobs", label: "AFK Mobs farmen", hint: "AFK-Zeit, in der trotzdem ≥ 10 Mobs pro Minute gestorben sind" },
  { key: "afkblocks", label: "AFK Blöcke farmen", hint: "AFK-Zeit, in der trotzdem ≥ 10 Blöcke pro Minute abgebaut wurden" },
  { key: "live", label: "Live auf Twitch", hint: "Stream-Dauer an diesem Tag" },
] as const;
type SortKey = (typeof SORTS)[number]["key"];
const sortValue = (r: { seconds: number; afkSeconds: number; afkMobsSeconds: number; afkBlocksSeconds: number; liveSeconds: number }, key: SortKey) =>
  key === "aktiv" ? r.seconds - r.afkSeconds : key === "afk" ? r.afkSeconds : key === "afkmobs" ? r.afkMobsSeconds : key === "afkblocks" ? r.afkBlocksSeconds : key === "live" ? r.liveSeconds : r.seconds;
const AFK_TIP: Record<string, string> = { mobs: "AFK, farmt Mobs", blocks: "AFK, baut Blöcke ab" };

/** Ansichten (?ansicht=…): Standard = auf dem Server und live, dazu die Voicechat-Gruppen */
const nowMs = () => Date.now();
const mergeSets = (a: DaySets, b: DaySets): DaySets => {
  const by: Record<string, string[]> = { ...a.by };
  for (const [p, d] of Object.entries(b.by)) by[p] = [...new Set([...(by[p] ?? []), ...d])];
  return { all: [...new Set([...a.all, ...b.all])], by };
};

/** Tage mit gemeinsamem Stream; bei CraftAttack nur Zeit, in der einer der beiden auf dem Server war (wie CostreamView) */
async function costreamDays(mode: "einer" | "alle"): Promise<DaySets> {
  const spans = await getCostreamSpans(mode === "alle" ? "alle" : "ca");
  const idx = mode === "alle" ? null : onlineIndex(await loadAllSessions(), nowMs());
  return spanDays(spans.flatMap((s) => (idx ? caSpans(idx, "einer", s.a, s.b, s.from, s.to) : [[s.from, s.to]]).map(([from, to]) => ({ from, to, who: [s.a, s.b] }))));
}

const VIEWS = [
  { key: "online", label: "Online & Live", hint: "Wer wann auf dem Server, AFK und live war, mit Zeitraffer" },
  { key: "voicechat", label: "Voicechat", hint: "Wer mit wem in einer Gruppe von Simple Voice Chat war" },
  { key: "gemeinsam", label: "Gemeinsam live", hint: "Wer mit wem über „Gemeinsam streamen“ auf Twitch zusammen live war" },
] as const;
type ViewKey = (typeof VIEWS)[number]["key"];

async function Timeline(props: PageProps<"/zeitstrahl">) {
  const sp = await props.searchParams;
  const { state } = await loadTracker();
  const tag = typeof sp.tag === "string" ? sp.tag : undefined;
  const sort: SortKey = SORTS.find((s) => s.key === sp.sortieren)?.key ?? "spielzeit";
  const view: ViewKey = VIEWS.find((v) => v.key === sp.ansicht)?.key ?? "online";
  const caMode = caModeOf(sp) === "alle" ? "alle" : "einer";
  // gewählter Spieler (seitenübergreifend gemerkt, components/PlayerMemory.tsx); leer = bewusst alle
  // Mehrere Spieler: `spieler=a,b` werden hervorgehoben; Voicechat und Gemeinsam live zeigen die Gruppen des ersten
  const sels = typeof sp.spieler === "string" ? [...new Set(sp.spieler.split(",").map((x) => x.trim().toLowerCase()))].filter((id) => state.players[id]) : [];
  const S = new Set(sels);
  const player = sels[0] ?? null;
  const [{ nav, rows: unsorted, now }, lapse] = await Promise.all([getDayTimeline(tag), view === "online" ? getTimelapse(tag) : null]);
  // Nach gewähltem Wert sortieren, Gleichstand nach Spielzeit, dann Name; der gewählte Spieler oben
  const rows = [...unsorted].sort(
    (a, b) => Number(S.has(b.id)) - Number(S.has(a.id)) || sortValue(b, sort) - sortValue(a, sort) || b.seconds - a.seconds || a.name.localeCompare(b.name, "de"),
  );
  const lives = await getYoutubeLives();
  /** YouTube-Livestream des Spielers, der sich mit [a, b] überschneidet, mit Position am Zeitpunkt a */
  const ytOver = (player: string, a: number, b: number): { vod: LiveVod; offset: number } | null => {
    const l = lives.find((x) => x.player === player && x.start < b && x.end > a);
    return l ? { vod: { kind: "youtube", id: l.id }, offset: Math.max(0, (a - l.start) / 1000) } : null;
  };
  // Twitch-VOD zuerst; fehlt es (gelöscht oder nie gespeichert), der gleichzeitige YouTube-Livestream
  // VOD-Stellen nur für die Live-Balken der Standardansicht
  const vodOffsets = await Promise.all(
    (view === "online" ? rows : []).map(async (r) => {
      const login = state.players[r.id]?.twitchLogin ?? state.players[r.id]?.live?.login;
      return Promise.all(
        r.live.map(async ([a, b]) => {
          const tw = login ? await findVodAt(login, a).catch(() => null) : null;
          if (tw) return { vod: { kind: "twitch", id: tw.vodId } as LiveVod, offset: tw.offset };
          const yt = ytOver(r.id, a, b);
          if (yt) return yt;
          // Bei Twitch gelöscht: über /moment zum YouTube-Upload des VODs oder zu einem Clip ±5 Minuten
          const gone = (await vodsOverlapping(r.id, a, b)).find((v) => a >= v.start - 60_000 && a <= v.end);
          return gone ? { vod: { kind: "twitch", id: gone.id, gone: true } as LiveVod, offset: Math.max(0, (a - gone.start) / 1000) } : null;
        }),
      );
    }),
  );
  // Clips je Spieler an diesem Tag: Markierungen auf den Live-Balken (nur dort), Klick öffnet den Clip; je 0,5 % der
  // Breite nur der meistgesehene, damit dichte Stellen nicht verschwimmen
  const dayClips = await Promise.all(
    (view === "online" ? rows : []).map(async (r) => {
      const spans = [...r.live, ...lives.filter((x) => x.player === r.id).map((x) => [x.start, x.end] as const)];
      const best = new Map<number, Awaited<ReturnType<typeof clipsBetween>>[number]>();
      for (const c of await clipsBetween(r.id, nav.from, nav.to)) {
        if (!spans.some(([a, b]) => c.start >= a - 60_000 && c.start <= b + 60_000)) continue;
        const k = Math.round(((c.start - nav.from) / (nav.to - nav.from)) * 200);
        if ((best.get(k)?.views ?? -1) < c.views) best.set(k, c);
      }
      return [...best.values()];
    }),
  );
  // Streams nur auf YouTube (kein Twitch-Stream zur selben Zeit), auf den Tag zugeschnitten
  const ytOnly = rows.map((r) =>
    lives
      .filter((x) => x.player === r.id && x.start < nav.to && x.end > nav.from && !r.live.some(([a, b]) => x.start < b && x.end > a))
      .map((x) => {
        const a = Math.max(x.start, nav.from);
        const b = Math.min(x.end, nav.to, now);
        return { a, b, vod: { kind: "youtube", id: x.id } as LiveVod, offset: (a - x.start) / 1000, title: x.title };
      })
      .filter((x) => x.b > x.a),
  );
  /** Adresse mit den aktuellen Einstellungen, einzelne überschrieben (null = weglassen) */
  const href = (o: { tag?: string | null; sortieren?: string | null; ansicht?: string | null; spieler?: string | null; alle?: string | null; ca?: string | null } = {}) => {
    const q = new URLSearchParams();
    const put = (k: keyof typeof o, cur: string | null | undefined) => {
      const v = k in o ? o[k] : cur;
      if (v !== null && v !== undefined) q.set(k, v);
    };
    put("tag", tag ?? null);
    put("sortieren", sort !== "spielzeit" ? sort : null);
    put("ansicht", view !== "online" ? view : null);
    // ohne Spieler ein leeres „spieler=“, damit der gemerkte nicht wieder eingesetzt wird
    put("spieler", sels.length ? sels.join(",") : typeof sp.spieler === "string" ? "" : null);
    put("alle", null);
    put("ca", caMode === "alle" ? "alle" : null);
    const s = q.toString();
    return `/zeitstrahl${s ? `?${s}` : ""}`;
  };
  const sortHref = (key: SortKey) => `${href({ sortieren: key === "spielzeit" ? null : key })}#balken`;
  // Tag wechseln, Ansicht, Sortierung und Spieler behalten
  // Nur Tage mit Daten für Ansicht und Auswahl (ohne Spieler: irgendwer)
  const daySets =
    view === "voicechat"
      ? await getEventDays(["voice_session"])
      : view === "gemeinsam"
        ? await costreamDays(caMode)
        : mergeSets(await getOnlineDays(), await getEventDays(["stream_start"]));
  const dayHrefs = Object.fromEntries(
    daysFor(daySets, sels, nav.day)
      .filter((d) => d >= nav.firstDay && d <= nav.today)
      .map((d) => [d, href({ tag: d === nav.today ? null : d })]),
  );
  const pick = Object.values(state.players).map((p) => ({ id: p.id, name: p.name, uuid: p.uuid }));
  const names = Object.fromEntries(pick.map((p) => [p.id, { name: p.name, uuid: p.uuid ?? "" }]));
  const span = nav.to - nav.from;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - nav.from) / span) * 100));
  const nowPct = now < nav.to && now > nav.from ? pct(now) : null;
  /** „12:30–14:05“ bzw. „… – jetzt“ für einen Balken */
  const fmtSpan = (a: number, b: number) => `${time(new Date(a).toISOString())}–${b >= now - 60_000 && !nav.next ? "jetzt" : time(new Date(b).toISOString())}`;
  /** Tooltip am Rand nach innen ausrichten */
  const edge = (a: number, b: number) => ((pct(a) + pct(b)) / 2 > 72 ? "right" : (pct(a) + pct(b)) / 2 < 18 ? "left" : undefined);
  const total = rows.reduce((s, r) => s + r.seconds, 0);
  const afkTotal = rows.reduce((s, r) => s + r.afkSeconds, 0);
  const farmTotal = rows.reduce((s, r) => s + r.afkMobsSeconds + r.afkBlocksSeconds, 0);
  const liveCount = rows.filter((r) => r.live.length).length;
  const peak = lapse ? lapse.frames.reduce((m, f) => Math.max(m, f.online.length), 0) : null;

  return (
    <>
      <PageHead eyebrow="Ein Tag auf dem Server" title="Zeitstrahl">
        <p>
          Server, live und Voicechat an einem Tag
          {nav.dataFrom && <> · Daten ab {time(new Date(nav.dataFrom).toISOString())} Uhr</>}
        </p>
      </PageHead>
      <PickBand>
        <PlayerMultiNav players={pick} selected={sels} path="/zeitstrahl" query={{ tag: tag ?? undefined, sortieren: sort !== "spielzeit" ? sort : undefined, ansicht: view !== "online" ? view : undefined }} />
        <PlayerMemory value={player} known={pick.map((p) => p.id)} />
      </PickBand>

      <Section tone="paper" tight>
        <div className="section-head">
          <div>
            <h2 className="t-2">{dayLong.format(nav.from + 12 * 3600_000)}</h2>
            <p style={{ marginTop: 6 }}>
              <DayLinks day={nav.day} players={sels} kinds={await dayLinkKinds(nav.day, ["weltkarte", "chat", "treffpunkt"])} />
            </p>
            <p className="muted num" style={{ marginTop: 8 }}>
              {num(rows.length)} Spieler · {duration(total)} Spielzeit zusammen{afkTotal > 0 ? ` (davon ${duration(afkTotal)} AFK${farmTotal > 0 ? `, ${duration(farmTotal)} AFK-Farm` : ""})` : ""} · {num(liveCount)} mit Stream
              {peak !== null && <> · Spitze {num(peak)} gleichzeitig</>}
            </p>
          </div>
          <DayPicker hrefs={dayHrefs} day={nav.day} today={nav.today} />
        </div>

        <div className="zs-bar">
          <SegLinks label="Ansicht" caption="Ansicht" items={VIEWS} value={view} href={(k) => href({ ansicht: k === "online" ? null : k })} scroll={false} />
          {view === "gemeinsam" && <CaFilter path="/zeitstrahl" sp={sp} mode={caMode} modes={["einer", "alle"]} />}
        </div>

        {view === "gemeinsam" ? (
          <CostreamView
            nav={nav}
            now={now}
            online={unsorted}
            names={names}
            logins={Object.fromEntries(Object.values(state.players).map((p) => [p.id, p.twitchLogin ?? p.live?.login]))}
            player={player}
            ca={caMode !== "alle"}
          />
        ) : view === "voicechat" ? (
          <VoiceView nav={nav} now={now} online={unsorted} names={names} player={player} all={sp.alle === "1"} allHref={`${href({ alle: "1" })}#voicechat`} />
        ) : (
        <>
        <div className="box" data-tone="white" id="zeitraffer" style={{ marginBottom: 24 }}>
          <div className="stat-card__head">
            <h3 className="t-3">Zeitraffer</h3>
            <p className="muted" title="Abspielen oder mit dem Regler durch den Tag ziehen">Ein Bild je 5 Minuten</p>
          </div>
          {lapse && <Timelapse data={lapse} />}
        </div>

        <div className="box" data-tone="white" id="balken">
          <div className="stat-card__head">
            <h3 className="t-3">Wer war wann da</h3>
            </div>
          <div style={{ marginBottom: 12 }}>
            <SegLinks label="Sortieren nach" caption="Sortieren" items={SORTS.map((s) => ({ key: s.key, label: s.label, hint: s.hint }))} value={sort} href={sortHref} scroll={false} />
          </div>
          <ul className="legend" style={{ marginBottom: 12 }}>
            <li>
              <i style={{ background: "var(--presence)" }} /> auf dem Server
            </li>
            <li>
              <i className="legend__afk" /> AFK (laut Server, ≥ 5 Min keine Bewegung)
            </li>
            <li>
              <i className="legend__afk legend__afk--mobs" /> AFK, farmt Mobs (≥ 10 Mobs/Min)
            </li>
            <li>
              <i className="legend__afk legend__afk--blocks" /> AFK, baut Blöcke ab (≥ 10 Blöcke/Min)
            </li>
            <li>
              <i style={{ background: "var(--twitch)" }} /> live auf Twitch
            </li>
            <li>
              <i style={{ background: "var(--youtube)" }} /> live nur auf YouTube
            </li>
            <li title="Klick öffnet den Clip; je Stelle der meistgesehene">
              <i className="legend__clip" /> Clip
            </li>
            {nowPct !== null && (
              <li>
                <i style={{ background: "var(--ink)" }} /> jetzt
              </li>
            )}
          </ul>
          {rows.length === 0 ? (
            <p className="st-online__empty">An diesem Tag war niemand online{nav.dataFrom ? " – zumindest seit der Tracker läuft" : ""}.</p>
          ) : (
            <div className="gantt" role="table" aria-label="Online-Zeiten pro Spieler">
              <GanttHead hours={HOURS} sum={sort === "spielzeit" ? "Summe" : SORTS.find((s) => s.key === sort)!.label} />
              {rows.map((r, rowIndex) => (
                <div className="gantt__row" role="row" key={r.id} data-me={S.has(r.id) || undefined}>
                  <Link className="gantt__name" href={playerHref(r.id)} role="rowheader">
                    <Head id={r.id} uuid={r.uuid} name={r.name} size={24} decorative />
                    <span>{r.name}</span>
                  </Link>
                  <div className="gantt__track" role="cell">
                    {r.online.map(([a, b], k) => (
                      <span key={`o${k}`} className="gantt__on tip" style={{ left: `${pct(a)}%`, width: `${Math.max(0.3, pct(b) - pct(a))}%` }} data-edge={edge(a, b)} data-tip={`${r.name} · ${fmtSpan(a, b)} · ${duration((b - a) / 1000)}`} tabIndex={0} />
                    ))}
                    {r.afk.map(([a, b, kind], k) => (
                      <span key={`a${k}`} className="gantt__afk tip" data-kind={kind} style={{ left: `${pct(a)}%`, width: `${Math.max(0.3, pct(b) - pct(a))}%` }} data-edge={edge(a, b)} data-tip={`${r.name} · ${kind ? AFK_TIP[kind] : "AFK"} ${fmtSpan(a, b)} · ${duration((b - a) / 1000)}`} tabIndex={0} />
                    ))}
                    {ytOnly[rowIndex].map((y, k) => (
                      <GanttLiveSegment
                        key={`y${k}`}
                        youtube
                        vod={y.vod}
                        startOffset={y.offset}
                        start={y.a}
                        end={y.b}
                        style={{ left: `${pct(y.a)}%`, width: `${Math.max(0.3, pct(y.b) - pct(y.a))}%` }}
                        edge={edge(y.a, y.b)}
                        tip={`${r.name} · live auf YouTube ${fmtSpan(y.a, y.b)} · ${duration((y.b - y.a) / 1000)} · „${y.title}“`}
                      />
                    ))}
                    {r.live.map(([a, b], k) => (
                      <GanttLiveSegment
                        key={`l${k}`}
                        vod={vodOffsets[rowIndex]?.[k]?.vod ?? null}
                        player={r.id}
                        startOffset={vodOffsets[rowIndex]?.[k]?.offset ?? null}
                        start={a}
                        end={b}
                        style={{ left: `${pct(a)}%`, width: `${Math.max(0.3, pct(b) - pct(a))}%` }}
                        edge={edge(a, b)}
                        tip={`${r.name} · live ${fmtSpan(a, b)} · ${duration((b - a) / 1000)}`}
                      />
                    ))}
                    {dayClips[rowIndex]?.map((c, k) => (
                      <a
                        key={`c${k}`}
                        className="gantt__clip"
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ left: `${pct(Math.max(nav.from, Math.min(nav.to, c.start)))}%` }}
                        title={`Clip „${c.title}“ · ${time(new Date(c.start).toISOString())} Uhr · ${num(c.views)} Aufrufe`}
                        aria-label={`Clip „${c.title}“ öffnen`}
                      />
                    ))}
                    {nowPct !== null && <span className="gantt__now" style={{ left: `${nowPct}%` }} />}
                  </div>
                  <span
                    className="gantt__sum num"
                    role="cell"
                    title={`${duration(r.seconds)} online${r.afkSeconds > 0 ? ` · davon ${duration(r.afkSeconds)} AFK` : ""}${r.afkMobsSeconds > 0 ? ` · ${duration(r.afkMobsSeconds)} Mobs farmen` : ""}${r.afkBlocksSeconds > 0 ? ` · ${duration(r.afkBlocksSeconds)} Blöcke farmen` : ""}${r.liveSeconds > 0 ? ` · ${duration(r.liveSeconds)} live` : ""}`}
                  >
                    {sort === "spielzeit" ? (
                      <>
                        {duration(r.seconds)}
                        {r.afkSeconds > 0 && <small className="gantt__afk-sum">{duration(r.afkSeconds)} AFK</small>}
                      </>
                    ) : (
                      <>
                        {sortValue(r, sort) > 0 ? duration(sortValue(r, sort)) : "–"}
                        <small className="gantt__afk-sum">{duration(r.seconds)} online</small>
                      </>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
        <HowLink section="afk">Wie Sessions und AFK erkannt werden</HowLink>
        </>
        )}
      </Section>
    </>
  );
}

/** Öffnet sofort mit Überschrift und Platzhaltern; die Daten werden nachgestreamt. */
export default function Page(props: PageProps<"/zeitstrahl">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Ein Tag auf dem Server" title="Zeitstrahl" />}>
      <Timeline {...props} />
    </Suspense>
  );
}
