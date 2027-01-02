import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Gem, ListOrdered, Medal, Network } from "lucide-react";
import { AdvSourceLegend } from "@/components/AdvSourceLegend";
import { AdvancementBoard } from "@/components/AdvancementBoard";
import { AdvIcon } from "@/components/AdvIcon";
import { DataTable } from "@/components/DataTable";
import { Fig } from "@/components/Fig";
import { Head } from "@/components/Head";
import { Bar, DayChart, type Segment } from "@/components/HubCharts";
import { PageHead } from "@/components/PageHead";
import { pageTab, PageTabs } from "@/components/PageTabs";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerMultiNav } from "@/components/PlayerMultiNav";
import { Section } from "@/components/Section";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { SegLinks } from "@/components/Seg";
import { loadTracker } from "@/lib/core/data";
import { dayKey, shiftDay } from "@/lib/core/days";
import { SEASON_START_MS } from "@/lib/core/season";
import { ADVANCEMENTS, ADV_BY_ID, ADV_CATEGORIES, advHref, type AdvCategory } from "@/lib/players/advancements";
import { advSure, getAdvancementBoard, getAdvancementGroup, getAdvancementOverview } from "@/lib/players/playerAdvancements";
import { dMonTimeFmt, utcDmFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import { compareHref } from "@/lib/ui/compareHref";
import "../youtube/youtube.css";
import "./fortschritte.css";

export const metadata: Metadata = {
  title: "Fortschritte",
  description: "Alle Minecraft-Fortschritte auf Craft Attack 14: wer welchen zuerst hatte, wie viele Spieler ihn haben, die seltensten und die Rangliste.",
};

const TABS = [
  { key: "baum", label: "Baum", icon: Network, hint: "Alle Fortschritte und wie viele je Tag dazukamen", anchors: ["baum", "verlauf"] },
  { key: "rennen", label: "Rennen", icon: Medal, hint: "Wer welchen zuerst hatte", anchors: ["rennen"] },
  { key: "selten", label: "Selten", icon: Gem, hint: "Die seltensten und die noch offenen", anchors: ["selten"] },
  { key: "rangliste", label: "Rangliste", icon: ListOrdered, hint: "Alle Spieler nach erreichten Fortschritten", anchors: ["rangliste"] },
] as const;

const FRAME_LABEL = { task: "Fortschritt", goal: "Ziel", challenge: "Herausforderung" } as const;
const isCat = (v: unknown): v is AdvCategory => ADV_CATEGORIES.some((c) => c.key === v);

/** Jetzt (nur zur Anfrage: loadTracker() hat connection() schon aufgerufen) */
const nowMs = () => Date.now();

async function Inner({ searchParams }: PageProps<"/fortschritte">) {
  const { state } = await loadTracker();
  const [ov, sp] = await Promise.all([getAdvancementOverview(state.players), searchParams]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const uuid = (id: string) => state.players[id]?.uuid ?? undefined;
  const who = (id: string, size = 22) => (
    <Link href={`/fortschritte?spieler=${encodeURIComponent(id)}`} className="fs-who">
      <Head id={id} uuid={uuid(id)} name={name(id)} size={size} decorative /> {name(id)}
    </Link>
  );
  const rows = ov.players.filter((p) => state.players[p.id]);
  const pick = [...rows].sort((a, b) => name(a.id).localeCompare(name(b.id), "de")).map((p) => ({ id: p.id, name: name(p.id), uuid: uuid(p.id) }));
  // Auswahl: ein Spieler wie bisher, mehrere → Gruppe (Baum und Zahlen nur über die Gewählten)
  const sels = [...new Set((typeof sp.spieler === "string" ? sp.spieler : "").split(",").filter((id) => rows.some((p) => p.id === id)))].slice(0, 8);
  const S = new Set(sels);
  const sel = sels.length === 1 ? sels[0] : null;
  const multi = sels.length > 1;
  const cat = isCat(sp.kategorie) ? sp.kategorie : "story";
  // ohne Spieler: Baum als Übersicht (wie viele haben ihn)
  const [board, group] = await Promise.all([getAdvancementBoard(sel ?? "", state.players), multi ? getAdvancementGroup(sels, state.players) : null]);
  const me = sel ? rows.find((r) => r.id === sel)! : null;
  const groupFigs = group
    ? (() => {
        const ids = ADVANCEMENTS.filter((a) => a.parent).map((a) => a.id);
        const sure = (aid: string) => sels.filter((id) => advSure(group.status[id][aid])).length;
        const best = [...sels].sort((a, b) => (rows.find((r) => r.id === b)?.got ?? 0) - (rows.find((r) => r.id === a)?.got ?? 0))[0];
        return { all: ids.filter((aid) => sure(aid) === sels.length).length, any: ids.filter((aid) => sure(aid) > 0).length, one: ids.filter((aid) => sure(aid) === 1).length, best };
      })()
    : null;
  const rank = me ? rows.filter((r) => r.got > me.got).length + 1 : 0;
  const total = ADVANCEMENTS.length;
  const players = rows.length;
  const gotOf = (id: string) => Math.max(ov.advs[id].got, ov.advs[id].eventTotal ?? 0);
  const reached = ADVANCEMENTS.filter((a) => gotOf(a.id) > 0);
  // Wurzeln (Kategorien „Minecraft“, „Nether“ …) meldet das Spiel nie im Chat: nicht als offen zählen
  const nobody = ADVANCEMENTS.filter((a) => a.parent && gotOf(a.id) === 0);
  const rare = reached
    .filter((a) => a.parent)
    .sort((a, b) => gotOf(a.id) - gotOf(b.id) || (ov.advs[a.id].first[0]?.at ?? 0) - (ov.advs[b.id].first[0]?.at ?? 0))
    .slice(0, 12);
  const top = rows[0];
  const tab = pageTab(TABS, sp.ansicht);
  const base = sels.length ? `/fortschritte?spieler=${sels.map(encodeURIComponent).join(",")}` : "/fortschritte";
  const catHref = (k: AdvCategory) => `${base}${base.includes("?") ? "&" : "?"}ansicht=rennen&kategorie=${k}#rennen`;

  // Verlauf: gemeldete oder gelesene Fortschritte je Tag
  const now = nowMs();
  const today = dayKey(now);
  const days: string[] = [];
  for (let d = dayKey(SEASON_START_MS); d <= today; d = shiftDay(d, 1)) days.push(d);
  const perDay = new Map(days.map((d) => [d, 0]));
  for (const t of ov.times) {
    const k = dayKey(t);
    if (perDay.has(k)) perDay.set(k, perDay.get(k)! + 1);
  }
  const dayBars = days.map((day) => ({
    day,
    segs: [[perDay.get(day)!, "fs-chart__bar"]] as Segment[],
    tip: `${utcDmFmt.format(new Date(`${day}T12:00:00Z`))}: ${num(perDay.get(day)!)} Fortschritte`,
  }));
  const maxGot = Math.max(1, ...rows.map((r) => r.got));

  return (
    <>
      <PageHead eyebrow="Server" title="Fortschritte">
        <p className="lead">
          {num(total)} Fortschritte · <AdvSourceLegend />
        </p>
        <p className="muted">
          <Link href="/ereignisse?t=achievement">Als Ereignisse</Link>
        </p>
      </PageHead>

      <Section tone="ink" tight>
        <PlayerMemory value={sels[0] ?? null} known={pick.map((p) => p.id)} />
        <div className="pick-row">
          <PlayerMultiNav players={pick} selected={sels} path="/fortschritte" query={{ ansicht: tab === TABS[0].key ? undefined : tab, kategorie: isCat(sp.kategorie) ? sp.kategorie : undefined }} />
          {sels.length > 0 && (
            <p className="pick-row__links">
              {[
                sel && (
                  <Link key="p" href={playerHref(sel)}>
                    Spielerseite
                  </Link>
                ),
                sels.length === 2 && (
                  <Link key="cmp" href={compareHref(sels[0], sels[1])}>
                    ⇄ Vergleichen
                  </Link>
                ),
                <Link key="ev" href={`/ereignisse?t=achievement&spieler=${sels.map(encodeURIComponent).join(",")}`}>
                  Als Ereignisse
                </Link>,
              ]
                .filter(Boolean)
                .flatMap((x, i) => (i ? [" · ", x] : [x]))}
            </p>
          )}
        </div>
        {group && groupFigs ? (
          <dl className="grid st-figs">
            <Fig tone="white" label="Alle Gewählten" href="#baum" unit={`von ${num(total)}`} hint="Von jedem der Gewählten erreicht (gemeldet oder gelesen)">{num(groupFigs.all)}</Fig>
            <Fig tone="white" label="Zusammen" href="#baum" unit={`von ${num(total)}`} hint="Von mindestens einem der Gewählten erreicht">{num(groupFigs.any)}</Fig>
            <Fig tone="white" label="Nur einer" href="#rennen" hint="Von genau einem der Gewählten erreicht">{num(groupFigs.one)}</Fig>
            <Fig tone="white" label="Die meisten" href={`/fortschritte?spieler=${encodeURIComponent(groupFigs.best)}`} unit={`${num(rows.find((r) => r.id === groupFigs.best)?.got ?? 0)} von ${num(total)}`}>{name(groupFigs.best)}</Fig>
          </dl>
        ) : me ? (
          <dl className="grid st-figs">
            <Fig tone="white" label="Erreicht" href={`/ereignisse?t=achievement&spieler=${encodeURIComponent(me.id)}`} unit={`von ${num(total)}`} hint={me.chat ? `${num(me.chat)} davon nur im Ingame-Chat gelesen` : "Gemeldet oder im Ingame-Chat gelesen"}>{num(me.got)}</Fig>
            <Fig tone="white" label="Vermutet" href="#baum" hint="Aus dem Baum (Vorgänger) und aus Statistiken; nur bis 18.10., als der Feed Lücken hatte">{num(me.guess)}</Fig>
            <Fig tone="white" label="Herausforderungen" href="#baum" hint="Lila Rahmen, gemeldet oder gelesen">{num(me.challenges)}</Fig>
            <Fig tone="white" label="Platz" href="#rangliste" unit={`von ${num(players)}`} hint="Nach erreichten Fortschritten">{num(rank)}</Fig>
          </dl>
        ) : (
          <dl className="grid st-figs">
            <Fig tone="white" label="Erreicht" href="#verlauf" hint="Summe über alle Spieler, gemeldet oder gelesen">{num(rows.reduce((s, r) => s + r.got, 0))}</Fig>
            <Fig tone="white" label="Verschiedene" href="#baum" unit={`von ${num(total)}`} hint="Von mindestens einem Spieler erreicht">{num(reached.length)}</Fig>
            <Fig tone="white" label="Noch von niemandem" href="#selten" hint="Weder gemeldet noch gelesen">{num(nobody.length)}</Fig>
            <Fig tone="white" label="Die meisten" href={top ? `/fortschritte?spieler=${encodeURIComponent(top.id)}` : undefined} unit={top ? `${num(top.got)} von ${num(total)}` : undefined}>{top ? name(top.id) : "–"}</Fig>
          </dl>
        )}
        <div style={{ marginTop: 20 }}>
          <PageTabs path="/fortschritte" tabs={TABS} value={tab} keep={{ spieler: sels.join(","), kategorie: isCat(sp.kategorie) ? sp.kategorie : null }} />
        </div>
      </Section>

      {tab === "baum" && (
      <>
      <Section title={sel ? `Fortschritte von ${name(sel)}` : multi ? `Fortschritte von ${sels.length} Spielern` : "Alle Fortschritte"} id="baum" tone="paper">
        <AdvancementBoard mine={board.mine} others={group?.others ?? board.others} players={group?.count ?? board.players} player={sel ?? sels[0]} overview={!sel} />
      </Section>

      <Section title="Fortschritte je Tag" id="verlauf" tone="white">
        <DayChart days={dayBars} lines={[]} label="Gemeldete oder gelesene Fortschritte je Tag" barUnit={(m) => `${num(m)} Fortschritte`}>
          <span>
            <i className="fs-chart__bar" /> gemeldet oder im Ingame-Chat gelesen (alle Spieler)
          </span>
        </DayChart>
      </Section>
      </>
      )}

      {tab === "rennen" && (
      <Section title="Wer war zuerst?" id="rennen" tone="white">
        <p className="fs-note" title="Gemeldet, aus der Event-Rangliste oder im Ingame-Chat gelesen; dahinter, bei wie vielen er nur vermutet ist">
          <Medal size={16} aria-hidden /> Die ersten drei{sel ? ` · ✓ ${name(sel)} · ? vermutet` : ""}
        </p>
        <SegLinks
          label="Kategorie"
          caption="Kategorie"
          items={ADV_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))}
          value={cat}
          href={catHref}
          scroll={false}
        />
        <DataTable
          head={[
            "",
            "Fortschritt",
            sel ? "" : multi ? "Gewählte" : false,
            "Zuerst",
            { label: "Spieler", num: true, hint: "Gemeldet oder gelesen; dahinter vermutet" },
            "",
          ]}
        >
          {ADVANCEMENTS.filter((a) => a.cat === cat && a.parent).map((a) => {
            const r = ov.advs[a.id];
            const g = gotOf(a.id);
            const mine = board?.mine[a.id];
            return (
              <tr key={a.id} className={`fs-row fs-row--${a.frame}`}>
                <td className="fs-icon" style={{ paddingLeft: 4 + (a.depth - 1) * 10 }}>
                  <AdvIcon index={a.icon} size={24} />
                </td>
                <td>
                  <Link href={advHref(a.id, sel)} className="fs-adv" title={a.desc}>
                    <b>{a.title}</b>
                  </Link>
                  {a.frame !== "task" && <span className={`fs-frame fs-frame--${a.frame}`}>{FRAME_LABEL[a.frame]}</span>}
                </td>
                {sel && <td className="fs-mine">{mine ? (advSure(mine) ? "✓" : "?") : ""}</td>}
                {group && (
                  <td className="fs-mine fs-mine--heads">
                    {sels
                      .filter((id) => group.status[id][a.id])
                      .map((id) => (
                        <span key={id} title={`${name(id)}${advSure(group.status[id][a.id]) ? "" : " (vermutet)"}`} className={advSure(group.status[id][a.id]) ? undefined : "fs-mine--guess"}>
                          <Head id={id} uuid={uuid(id)} name={name(id)} size={18} decorative />
                        </span>
                      ))}
                  </td>
                )}
                <td className="fs-first">
                  {r.first.length ? (
                    r.first.map((f, i) => (
                      <span key={f.player} className={i ? "fs-first__more" : undefined}>
                        {who(f.player, i ? 16 : 22)}
                        {i === 0 && <span className="muted"> {dMonTimeFmt.format(f.at)}</span>}
                      </span>
                    ))
                  ) : (
                    <span className="muted">–</span>
                  )}
                </td>
                <td className="yt-num">
                  {num(g)}
                  {r.guess > 0 && <span className="muted"> +{num(r.guess)}</span>}
                </td>
                <td className="fs-cell-bar">
                  <Bar v={g} max={players} cls="fs-bar" />
                </td>
              </tr>
            );
          })}
        </DataTable>
      </Section>
      )}

      {tab === "selten" && (
      <Section title="Selten und offen" id="selten" tone="paper">
        <div className="fs-cols">
        <div className="box" data-tone="white">
          <h3 className="t-3">Am seltensten erreicht</h3>
          <ol className="fs-list">
            {rare.map((a) => (
              <li key={a.id}>
                <AdvIcon index={a.icon} size={24} />
                <span>
                  <Link href={advHref(a.id, sel)} className="fs-adv" title={a.desc}>
                    <b>{a.title}</b>
                  </Link>{" "}
                  · {num(gotOf(a.id))} Spieler
                  <br />
                  <span className="fs-who-list">{ov.advs[a.id].first.map((f) => name(f.player)).join(", ")}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="box" data-tone="white">
          <h3 className="t-3">Noch von niemandem</h3>
          {nobody.length ? (
            <ShowMore height={520} label="Fortschritte">
              <ol className="fs-list">
                {nobody.map((a) => (
                  <li key={a.id}>
                    <AdvIcon index={a.icon} size={24} />
                    <span>
                      <Link href={advHref(a.id, sel)} className="fs-adv" title={a.desc}>
                        <b>{a.title}</b>
                      </Link>
                      {ov.advs[a.id].guess > 0 && <span className="muted" title="Nicht gemeldet, aber vermutet"> · ? {num(ov.advs[a.id].guess)}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </ShowMore>
          ) : (
            <p>Alle wurden schon erreicht.</p>
          )}
        </div>
        </div>
      </Section>
      )}


      {tab === "rangliste" && (
      <Section title="Rangliste" id="rangliste" tone="paper">
        <ShowMore height={900} label="Spieler">
          <DataTable
            head={[
              { label: "#", num: true },
              "Spieler",
              { label: "Erreicht", num: true, hint: "Gemeldet oder gelesen" },
              "",
              { label: "Vermutet", num: true },
              { label: "Herausf.", num: true, hint: "Herausforderungen" },
              "Zuletzt",
            ]}
          >
            {rows.map((r, i) => {
              const last = r.lastId ? ADV_BY_ID.get(r.lastId) : null;
              return (
                <tr key={r.id} className={S.has(r.id) ? "is-sel" : undefined}>
                  <td className="yt-num">{num(i + 1)}</td>
                  <td>{who(r.id)}</td>
                  <td className="yt-num">{num(r.got)}</td>
                  <td className="fs-cell-bar">
                    <Bar v={r.got} max={maxGot} cls="fs-bar" />
                  </td>
                  <td className="yt-num">{num(r.guess)}</td>
                  <td className="yt-num">{num(r.challenges)}</td>
                  <td>
                    {last && r.last ? (
                      <>
                        <Link href={advHref(last.id, r.id)} className="fs-adv">
                          {last.title}
                        </Link>{" "}
                        <span className="muted">{dMonTimeFmt.format(r.last)}</span>
                      </>
                    ) : (
                      "–"
                    )}
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </ShowMore>
      </Section>
      )}
    </>
  );
}

export default function Page(props: PageProps<"/fortschritte">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Server" title="Fortschritte" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
