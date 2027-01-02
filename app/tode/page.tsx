import { Suspense } from "react";
import { ListOrdered, Skull, Swords, Users } from "lucide-react";
import { getWorldMarks } from "@/lib/world/worldMarks";
import type { Metadata } from "next";
import Link from "next/link";
import { Explain } from "@/components/Explain";
import { DataTable } from "@/components/DataTable";
import { Fig } from "@/components/Fig";
import { Head } from "@/components/Head";
import { Bar, DayChart, WeekHeatmap, type Segment } from "@/components/HubCharts";
import { PageHead } from "@/components/PageHead";
import { pageTab, PageTabs } from "@/components/PageTabs";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerMultiNav } from "@/components/PlayerMultiNav";
import { Section } from "@/components/Section";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { dayKey, shiftDay } from "@/lib/core/days";
import { SEASON_START_MS } from "@/lib/core/season";
import { EVENT_DETAIL_BASE } from "@/lib/events/events";
import { CAUSES, getDeaths, type Death, type DeathCause } from "@/lib/stats/deaths";
import { compareHref } from "@/lib/ui/compareHref";
import { dMonTimeFmt, utcDmFmt } from "@/lib/ui/dateFormats";
import { dec, num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import "../youtube/youtube.css";
import "./tode.css";

export const metadata: Metadata = {
  title: "Tode",
  description: "Alle Tode auf Craft Attack 14: Ursachen, Monster, wer wen getötet hat, Tode je Tag und Uhrzeit und je Spieler.",
};

const TABS = [
  { key: "ursachen", label: "Ursachen", icon: Skull, hint: "Woran und wann gestorben wird", anchors: ["verlauf", "ursachen"] },
  { key: "pvp", label: "PvP", icon: Swords, hint: "Spieler gegen Spieler", anchors: ["pvp"] },
  { key: "spieler", label: "Spieler", icon: Users, hint: "Alle Spieler im Vergleich", anchors: ["spieler"] },
  { key: "liste", label: "Liste", icon: ListOrdered, hint: "Die letzten Tode", anchors: ["liste"] },
] as const;

const LABEL = Object.fromEntries(CAUSES.map((c) => [c.key, c.label])) as Record<DeathCause, string>;
/** Tode ohne Nachricht (aus der Statistik): Ursache unbekannt */
const UNKNOWN = "td-c-unknown";

function Causes({ list }: { list: Death[] }) {
  const counts = new Map<DeathCause, number>();
  for (const d of list) if (d.cause) counts.set(d.cause, (counts.get(d.cause) ?? 0) + 1);
  const total = [...counts.values()].reduce((s, v) => s + v, 0);
  const max = Math.max(1, ...counts.values());
  if (!total) return <p>Keine Todesnachrichten.</p>;
  return (
    <table className="td-causes">
      <tbody>
        {CAUSES.filter((c) => counts.get(c.key)).sort((a, b) => counts.get(b.key)! - counts.get(a.key)!).map((c) => (
          <tr key={c.key}>
            <th scope="row">
              <i className={`td-dot td-c-${c.key}`} aria-hidden="true" /> {c.label}
            </th>
            <td className="yt-num">{num(counts.get(c.key)!)}</td>
            <td className="yt-num muted">{Math.round((counts.get(c.key)! / total) * 100)} %</td>
            <td className="td-causes__bar">
              <Bar v={counts.get(c.key)!} max={max} cls={`td-bar td-c-${c.key}`} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function topOf<T extends string>(list: (T | null)[], n: number): [T, number][] {
  const m = new Map<T, number>();
  for (const v of list) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
}

/** Jetzt (nur zur Anfrage: loadTracker() hat connection() schon aufgerufen) */
const nowMs = () => Date.now();

async function Inner({ searchParams }: PageProps<"/tode">) {
  const { state } = await loadTracker();
  const [all, sp, marks] = await Promise.all([getDeaths(), searchParams, getWorldMarks().catch(() => null)]);
  // Tode mit Ort auf der Weltkarte (Position kurz davor im Stream zu sehen)
  const located = new Set(marks?.deaths.map((d) => d.id) ?? []);
  const known = (id: string) => Boolean(state.players[id]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const uuid = (id: string) => state.players[id]?.uuid ?? undefined;
  // Name des Täters in der Nachricht zum Profil verlinken
  const linkKiller = (msg: string | null, killer: string | null) => {
    const kname = killer ? state.players[killer]?.name : undefined;
    const i = msg && kname ? msg.toLowerCase().indexOf(kname.toLowerCase()) : -1;
    if (!msg || !killer || i < 0) return msg;
    return (
      <>
        {msg.slice(0, i)}
        <Link href={playerHref(killer)}>{msg.slice(i, i + kname!.length)}</Link>
        {msg.slice(i + kname!.length)}
      </>
    );
  };
  const who = (id: string, size = 22) => (
    <Link href={`/tode?spieler=${encodeURIComponent(id)}`} className="td-who">
      <Head id={id} uuid={uuid(id)} name={name(id)} size={size} decorative /> {name(id)}
    </Link>
  );
  const deaths = all.filter((d) => known(d.player));
  const players = Object.values(state.players);
  const pick = players
    .filter((p) => (p.stats.deaths ?? 0) > 0 || deaths.some((d) => d.player === p.id))
    .sort((a, b) => a.name.localeCompare(b.name, "de"))
    .map((p) => ({ id: p.id, name: p.name, uuid: p.uuid }));
  // Mehrere Spieler: `spieler=a,b`; `sel` = genau einer (für Angaben, die nur für einen Sinn ergeben)
  const sels = typeof sp.spieler === "string" ? [...new Set(sp.spieler.split(",").map((x) => x.trim().toLowerCase()))].filter((id) => pick.some((p) => p.id === id)) : [];
  const S = new Set(sels);
  const sel = sels.length === 1 ? sels[0] : null;
  const any = sels.length > 0;
  const selName = sels.map(name).join(", ");
  // Mit gewählten Spielern gibt es keinen Vergleich aller
  const tabs = any ? TABS.filter((t) => t.key !== "spieler") : TABS;
  const tab = pageTab<(typeof TABS)[number]["key"]>(tabs, sp.ansicht);

  const mine = any ? deaths.filter((d) => S.has(d.player)) : deaths;
  const kills = any ? deaths.filter((d) => d.killer && S.has(d.killer)) : [];
  const withMsg = mine.filter((d) => d.message);
  const official = (any ? sels.map((id) => state.players[id]).filter((p) => p !== undefined) : players).reduce((s, p) => s + (p.stats.deaths ?? 0), 0);
  const counted = mine.reduce((s, d) => s + d.n, 0);
  const total = Math.max(official, counted);
  const pvp = mine.filter((d) => d.cause === "pvp").length;
  const topCause = topOf(withMsg.map((d) => d.cause), 1)[0];
  const playH = sels.reduce((s, id) => s + (state.players[id]?.stats.playtimeSeconds ?? 0), 0) / 3600;

  // Tode je Tag (Berlin), gestapelt nach Ursache; ohne Nachricht grau
  const now = nowMs();
  const today = dayKey(now);
  const days: string[] = [];
  for (let d = dayKey(SEASON_START_MS); d <= today; d = shiftDay(d, 1)) days.push(d);
  const perDay = new Map(days.map((d) => [d, new Map<string, number>()]));
  for (const d of mine) {
    const m = perDay.get(dayKey(d.at));
    if (!m) continue;
    const k = d.cause ? `td-c-${d.cause}` : UNKNOWN;
    m.set(k, (m.get(k) ?? 0) + d.n);
  }
  const order = [...CAUSES.map((c) => `td-c-${c.key}`), UNKNOWN];
  const dayBars = days.map((day) => {
    const m = perDay.get(day)!;
    const sum = [...m.values()].reduce((s, v) => s + v, 0);
    return {
      day,
      segs: order.map((k) => [m.get(k) ?? 0, k]) as Segment[],
      tip: `${utcDmFmt.format(new Date(`${day}T12:00:00Z`))}: ${num(sum)} ${sum === 1 ? "Tod" : "Tode"}`,
    };
  });
  const worst = [...dayBars].map((b) => ({ day: b.day, n: b.segs.reduce((s, [v]) => s + v, 0) })).sort((a, b) => b.n - a.n)[0];

  // Spieler gegen Spieler
  const pairs = new Map<string, { killer: string; victim: string; n: number; weapons: Set<string> }>();
  for (const d of deaths) {
    if (!d.killer || !known(d.killer)) continue;
    const k = `${d.killer}>${d.player}`;
    const p = pairs.get(k) ?? pairs.set(k, { killer: d.killer, victim: d.player, n: 0, weapons: new Set() }).get(k)!;
    p.n++;
    if (d.weapon) p.weapons.add(d.weapon);
  }
  const pvpPairs = [...pairs.values()].filter((p) => !any || S.has(p.killer) || S.has(p.victim)).sort((a, b) => b.n - a.n);
  const killers = topOf(deaths.filter((d) => d.killer && known(d.killer)).map((d) => d.killer!), 10);
  const mobs = topOf(withMsg.filter((d) => d.cause === "mob").map((d) => d.mob), 12);
  const named = topOf(withMsg.filter((d) => d.cause === "named").map((d) => d.mob), 12);
  const weapons = topOf(deaths.filter((d) => d.weapon && (!any || (d.killer !== undefined && d.killer !== null && S.has(d.killer)))).map((d) => d.weapon), 12);

  // Je Spieler
  const rows = players
    .map((p) => {
      const ds = deaths.filter((d) => d.player === p.id);
      const n = Math.max(p.stats.deaths ?? 0, ds.reduce((s, d) => s + d.n, 0));
      const hours = (p.stats.playtimeSeconds ?? 0) / 3600;
      return {
        id: p.id,
        n,
        per10: hours >= 5 ? (n / hours) * 10 : null,
        cause: topOf(ds.map((d) => d.cause), 1)[0]?.[0] ?? null,
        byPlayers: ds.filter((d) => d.cause === "pvp").length,
        killed: deaths.filter((d) => d.killer === p.id).length,
        last: ds.at(-1)?.at ?? null,
      };
    })
    .filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n);
  const maxN = Math.max(1, ...rows.map((r) => r.n));
  const recent = [...withMsg].reverse();

  return (
    <>
      <PageHead eyebrow="Server" title="Tode">
        <p className="lead">
          Wie, wo und durch wen auf CraftAttack gestorben wird.{" "}
          <Explain label="Woher die Ursache kommt">
            Die Ursache steht in der Todesnachricht des offiziellen Feeds oder im Ingame-Chat von Stream-Aufnahmen (<span className="td-chat">Chat</span>); Tode,
            die nur in der Statistik auftauchen, zählen mit, aber ohne Ursache.
          </Explain>
        </p>
        <p className="muted">
          <Link href="/ereignisse?t=death">Alle Tode als Ereignisse</Link> · <Link href="/bestenlisten">Bestenlisten</Link>
        </p>
      </PageHead>

      <Section tone="ink" tight>
        <PlayerMemory value={sels[0] ?? null} known={pick.map((p) => p.id)} />
        <div className="pick-row">
          <PlayerMultiNav players={pick} selected={sels} path="/tode" query={{ ansicht: tab === TABS[0].key || tab === "spieler" ? undefined : tab }} />
          {any && (
            <p className="pick-row__links">
              <Link href={`/ereignisse?t=death&spieler=${encodeURIComponent(sels.join(","))}`}>Als Ereignisse</Link> ·{" "}
              <Link href={`/weltkarte?spieler=${encodeURIComponent(sels.join(","))}&tode=1`}>Auf der Weltkarte</Link>
            </p>
          )}
        </div>
        <dl className="grid st-figs">
          <Fig tone="white" label="Tode" href={`/ereignisse?t=death${any ? `&spieler=${encodeURIComponent(sels.join(","))}` : ""}`} hint={`Laut offizieller Statistik; ${num(withMsg.length)} davon mit Todesnachricht`}>{num(total)}</Fig>
          {any ? (
            <Fig tone="white" label="je 10 Std Spielzeit" hint={`${dec(playH, 0)} Std Spielzeit`}>{playH >= 1 ? dec((total / playH) * 10) : "–"}</Fig>
          ) : (
            <Fig tone="white" label="Tödlichster Tag" href="#verlauf" hint={worst ? `${num(worst.n)} Tode` : undefined} unit={worst ? `${num(worst.n)} Tode` : undefined}>{worst ? utcDmFmt.format(new Date(`${worst.day}T12:00:00Z`)) : "–"}</Fig>
          )}
          <Fig tone="white" label="Häufigste Ursache" href="#ursachen" hint={topCause ? `${num(topCause[1])} von ${num(withMsg.length)} Tode mit Nachricht` : undefined}>{topCause ? LABEL[topCause[0]] : "–"}</Fig>
          {any ? (
            <Fig tone="white" label="Getötet / gestorben durch Spieler" href="#pvp" hint="Andere Spieler getötet · selbst von Spielern getötet">{`${num(kills.length)} / ${num(pvp)}`}</Fig>
          ) : (
            <Fig tone="white" label="Durch Spieler" href="#pvp" hint="Tode, bei denen ein anderer Spieler der Täter war">{num(pvp)}</Fig>
          )}
        </dl>
        <div style={{ marginTop: 20 }}>
          <PageTabs path="/tode" tabs={tabs} value={tab} keep={{ spieler: sels.join(",") }} />
        </div>
      </Section>

      {tab === "ursachen" && (
      <>
      <Section title="Woran gestorben wird" id="ursachen" tone="paper">
        <div className="td-cols">
        <div className="box" data-tone="white">
          <h3 className="t-3">Ursachen</h3>
          <p className="td-note">Nur Tode mit Todesnachricht ({num(withMsg.length)}).</p>
          <Causes list={withMsg} />
        </div>
        <div className="box" data-tone="white">
          <h3 className="t-3">Monster und Tiere</h3>
          {mobs.length ? (
            <ol className="td-list">
              {mobs.map(([m, n]) => (
                <li key={m}>
                  <span>{m}</span> <b>{num(n)}</b>
                </li>
              ))}
            </ol>
          ) : (
            <p>Keine.</p>
          )}
          {named.length > 0 && (
            <>
              <h3 className="t-3">Benannte Wesen und Gäste</h3>
              <p className="td-note" title="Tiere und Monster mit Namensschild, oder Spieler, die nicht auf der offiziellen Liste stehen">Namensschild oder nicht auf der Liste</p>
              <ol className="td-list">
                {named.map(([m, n]) => (
                  <li key={m}>
                    <span>{m}</span> <b>{num(n)}</b>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
        </div>
      </Section>

      <Section title={any ? `Tode von ${selName} je Tag` : "Tode je Tag"} id="verlauf" tone="white">
        <DayChart days={dayBars} lines={[]} label="Tode je Tag nach Ursache" barUnit={(m) => `${num(m)} Tode`}>
          {CAUSES.map((c) => (
            <span key={c.key}>
              <i className={`td-c-${c.key}`} /> {c.label}
            </span>
          ))}
          <span>
            <i className={UNKNOWN} /> ohne Nachricht
          </span>
        </DayChart>
        <h3 className="t-3">Wann gestorben wird</h3>
        <WeekHeatmap
          points={mine.map((d) => [d.at, d.n])}
          label="Tode nach Wochentag und Uhrzeit"
          unit={(v) => `${num(v)} ${v === 1 ? "Tod" : "Tode"}`}
          min={1}
          note={(when, v) => `Am meisten: ${when} (${v})`}
        />
      </Section>

      </>
      )}

      {tab === "pvp" && (
      <Section title={any ? `${selName} gegen andere Spieler` : "Spieler gegen Spieler"} id="pvp" tone="paper">
        <div className="td-cols">
        <div className="box" data-tone="white">
          <h3 className="t-3">Wer wen</h3>
          {pvpPairs.length ? (
            <ShowMore height={560} label="Paare">
              <DataTable head={["Täter", "Opfer", { label: "Tode", num: true }, "Waffen mit Namen", ""]}>
                {pvpPairs.slice(0, 80).map((p) => (
                  <tr key={`${p.killer}>${p.victim}`}>
                    <td>{who(p.killer)}</td>
                    <td>{who(p.victim)}</td>
                    <td className="yt-num">{num(p.n)}</td>
                    <td className="td-weapons">{[...p.weapons].map((w) => `[${w}]`).join(" ")}</td>
                    <td>
                      <Link href={compareHref(p.killer, p.victim)} title={`${name(p.killer)} und ${name(p.victim)} vergleichen`} aria-label={`${name(p.killer)} und ${name(p.victim)} vergleichen`}>
                        ⇄
                      </Link>
                    </td>
                  </tr>
                ))}
              </DataTable>
            </ShowMore>
          ) : (
            <p>Keine Tode durch andere Spieler.</p>
          )}
        </div>
        <div className="box" data-tone="white">
          {!any && (
            <>
              <h3 className="t-3">Die meisten Opfer</h3>
              <ol className="td-list">
                {killers.map(([id, n]) => (
                  <li key={id}>
                    {who(id)} <b>{num(n)}</b>
                  </li>
                ))}
              </ol>
            </>
          )}
          <h3 className="t-3">Waffen mit Namen</h3>
          {weapons.length ? (
            <ol className="td-list">
              {weapons.map(([w, n]) => (
                <li key={w}>
                  <span>[{w}]</span> <b>{num(n)}</b>
                </li>
              ))}
            </ol>
          ) : (
            <p>Keine.</p>
          )}
        </div>
        </div>
      </Section>

      )}

      {tab === "spieler" && (
        <Section title="Alle Spieler" id="spieler" tone="white">
          <ShowMore height={900} label="Spieler">
            <DataTable
              head={[
                "Spieler",
                { label: "Tode", num: true, hint: "Laut offizieller Statistik" },
                "",
                { label: "je 10 Std", num: true, hint: "Tode je 10 Stunden Spielzeit (ab 5 Std Spielzeit)" },
                { label: "Häufigste Ursache", hint: "Aus den Todesnachrichten" },
                { label: "Durch Spieler", num: true },
                { label: "Getötet", num: true, hint: "Andere Spieler getötet" },
                { label: "Zuletzt", num: true },
              ]}
            >
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{who(r.id)}</td>
                  <td className="yt-num">{num(r.n)}</td>
                  <td className="td-cell-bar">
                    <Bar v={r.n} max={maxN} />
                  </td>
                  <td className="yt-num">{r.per10 === null ? "–" : dec(r.per10)}</td>
                  <td>{r.cause ? LABEL[r.cause] : "–"}</td>
                  <td className="yt-num">{num(r.byPlayers)}</td>
                  <td className="yt-num">{num(r.killed)}</td>
                  <td className="yt-num">{r.last ? dMonTimeFmt.format(r.last) : "–"}</td>
                </tr>
              ))}
            </DataTable>
          </ShowMore>
        </Section>
      )}

      {tab === "liste" && (
      <Section title={any ? `Alle Tode von ${selName}` : "Die letzten Tode"} id="liste" tone={any ? "white" : "paper"}>
        <ShowMore height={720} label="Tode">
          <ol className="td-feed">
            {recent.slice(0, any ? 500 : 150).map((d) => (
              <li key={d.id}>
                <time className="muted">{dMonTimeFmt.format(d.at)}</time>
                <i className={`td-dot td-c-${d.cause}`} aria-hidden="true" title={d.cause ? LABEL[d.cause] : undefined} />
                <span>
                  {!sel && <>{who(d.player, 18)} </>}
                  {linkKiller(d.message, d.killer)}
                  {d.chat && (
                    <span className="td-chat" title="Aus dem Ingame-Chat einer Stream-Aufnahme gelesen, fehlt im Feed">
                      Chat
                    </span>
                  )}
                </span>
                <span className="td-feed__links">
                  {d.vod && now - d.at < 59 * 86_400_000 && (
                    <a href={d.vod} target="_blank" rel="noopener noreferrer">
                      VOD
                    </a>
                  )}
                  {located.has(d.id) && (
                    <Link href={`/weltkarte?tod=${encodeURIComponent(d.id)}`} title="Wo es passiert ist, auf der Weltkarte">
                      Karte
                    </Link>
                  )}
                  {EVENT_DETAIL_BASE && <Link href={`${EVENT_DETAIL_BASE}/${d.id}`}>Details</Link>}
                </span>
              </li>
            ))}
          </ol>
        </ShowMore>
      </Section>
      )}
    </>
  );
}

export default function Page(props: PageProps<"/tode">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Server" title="Tode" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
