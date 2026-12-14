import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Medal, MousePointer2 } from "lucide-react";
import { Explain } from "@/components/Explain";
import { AdvancementBoard } from "@/components/AdvancementBoard";
import { AdvIcon } from "@/components/AdvIcon";
import { DataTable } from "@/components/DataTable";
import { Fig } from "@/components/Fig";
import { Head } from "@/components/Head";
import { Bar, DayChart, type Segment } from "@/components/HubCharts";
import { PageHead } from "@/components/PageHead";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Section } from "@/components/Section";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { SegLinks } from "@/components/Seg";
import { loadTracker } from "@/lib/core/data";
import { dayKey, shiftDay } from "@/lib/core/days";
import { SEASON_START_MS } from "@/lib/core/season";
import { EVENT_DETAIL_BASE } from "@/lib/events/events";
import { ADVANCEMENTS, ADV_BY_ID, ADV_CATEGORIES, type AdvCategory } from "@/lib/players/advancements";
import { advSure, getAdvancementBoard, getAdvancementOverview } from "@/lib/players/playerAdvancements";
import { dMonTimeFmt, utcDmFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import "../youtube/youtube.css";
import "./fortschritte.css";

export const metadata: Metadata = {
  title: "Fortschritte",
  description: "Alle Minecraft-Fortschritte auf Craft Attack 14: wer welchen zuerst hatte, wie viele Spieler ihn haben, die seltensten und die Rangliste.",
};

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
  const sel = typeof sp.spieler === "string" && rows.some((p) => p.id === sp.spieler) ? sp.spieler : null;
  const cat = isCat(sp.kategorie) ? sp.kategorie : "story";
  const board = sel ? await getAdvancementBoard(sel, state.players) : null;
  const me = sel ? rows.find((r) => r.id === sel)! : null;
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
  const base = sel ? `/fortschritte?spieler=${encodeURIComponent(sel)}` : "/fortschritte";
  const catHref = (k: AdvCategory) => `${base}${base.includes("?") ? "&" : "?"}kategorie=${k}#rennen`;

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
          Alle {num(total)} Fortschritte von Minecraft und wer sie erreicht hat.{" "}
          <Explain label="Sicher oder vermutet?">
            Sicher ist, was der offizielle Feed meldete (seit dem 10. Oktober) oder im Ingame-Chat der Streams zu lesen war; vieles davor oder Verpasstes ist nur
            vermutet und als solches gezählt.
          </Explain>
        </p>
        <p className="muted">
          <Link href="/ereignisse?t=achievement">Alle Fortschritte als Ereignisse</Link>
        </p>
      </PageHead>

      <Section tone="ink" tight>
        <PlayerMemory value={sel} known={pick.map((p) => p.id)} />
        <div className="fs-pick">
          <PlayerPickNav players={pick} value={sel} base="/fortschritte" label="Spieler" />
          {sel && (
            <p className="fs-pick__links">
              <Link href={playerHref(sel)}>Spielerseite</Link>
            </p>
          )}
        </div>
        {me ? (
          <dl className="grid st-figs">
            <Fig tone="white" label="Erreicht" unit={`von ${num(total)}`} hint={me.chat ? `${num(me.chat)} davon nur im Ingame-Chat gelesen` : "Gemeldet oder im Ingame-Chat gelesen"}>{num(me.got)}</Fig>
            <Fig tone="white" label="Vermutet" hint="Aus dem Baum (Vorgänger) und aus Statistiken; nur bis 18.10., als der Feed Lücken hatte">{num(me.guess)}</Fig>
            <Fig tone="white" label="Herausforderungen" hint="Lila Rahmen, gemeldet oder gelesen">{num(me.challenges)}</Fig>
            <Fig tone="white" label="Platz" unit={`von ${num(players)}`} hint="Nach erreichten Fortschritten">{num(rank)}</Fig>
          </dl>
        ) : (
          <dl className="grid st-figs">
            <Fig tone="white" label="Erreicht" hint="Summe über alle Spieler, gemeldet oder gelesen">{num(rows.reduce((s, r) => s + r.got, 0))}</Fig>
            <Fig tone="white" label="Verschiedene" unit={`von ${num(total)}`} hint="Von mindestens einem Spieler erreicht">{num(reached.length)}</Fig>
            <Fig tone="white" label="Noch von niemandem" hint="Weder gemeldet noch gelesen">{num(nobody.length)}</Fig>
            <Fig tone="white" label="Die meisten" unit={top ? `${num(top.got)} von ${num(total)}` : undefined}>{top ? name(top.id) : "–"}</Fig>
          </dl>
        )}
      </Section>

      {sel && board && (
        <Section title={`Fortschritte von ${name(sel)}`} id="baum" tone="paper">
          <ul className="fs-legend" aria-label="Legende">
            <li><i className="fsb__sw fsb__sw--done" aria-hidden /> gemeldet</li>
            <li><i className="fsb__sw fsb__sw--chat" aria-hidden /> im Ingame-Chat gelesen</li>
            <li><i className="fsb__sw fsb__sw--guess" aria-hidden /> vermutet</li>
            <li><i className="fsb__sw fs-legend__open" aria-hidden /> noch nicht gesehen</li>
            <li title="Im Tooltip jedes Fortschritts: wie viele Spieler ihn haben"><MousePointer2 size={14} aria-hidden /> Tooltip = wie viele ihn haben</li>
          </ul>
          <AdvancementBoard mine={board.mine} others={board.others} players={board.players} eventBase={EVENT_DETAIL_BASE ?? undefined} />
        </Section>
      )}

      <Section title="Wer war zuerst?" id="rennen" tone="white">
        <p className="fs-note">
          <Medal size={16} aria-hidden /> Die ersten drei je Fortschritt{sel ? ` · ✓ = ${name(sel)} hat ihn · ? = vermutet` : ""}{" "}
          <Explain label="Was zählt">
            Gemeldet oder im Ingame-Chat gelesen, dazu wie viele Spieler ihn haben. Bei Nether- und End-Event zählen die offiziellen Ranglisten.
          </Explain>
        </p>
        <SegLinks
          label="Kategorie"
          items={ADV_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))}
          value={cat}
          href={catHref}
          scroll={false}
        />
        <DataTable
          head={[
            "",
            "Fortschritt",
            sel ? "" : false,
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
                  <b>{a.title}</b>
                  {a.frame !== "task" && <span className={`fs-frame fs-frame--${a.frame}`}>{FRAME_LABEL[a.frame]}</span>}
                  <br />
                  <span className="muted fs-desc">{a.desc}</span>
                </td>
                {sel && <td className="fs-mine">{mine ? (advSure(mine) ? "✓" : "?") : ""}</td>}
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

      <Section title="Selten und offen" id="selten" tone="paper">
        <div className="fs-cols">
        <div className="box" data-tone="white">
          <h3 className="t-3">Am seltensten erreicht</h3>
          <ol className="fs-list">
            {rare.map((a) => (
              <li key={a.id}>
                <AdvIcon index={a.icon} size={24} />
                <span>
                  <b>{a.title}</b> · {num(gotOf(a.id))} Spieler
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
                      <b>{a.title}</b>
                      {ov.advs[a.id].guess > 0 && <span className="muted"> · bei {num(ov.advs[a.id].guess)} vermutet</span>}
                      <br />
                      <span className="muted fs-desc">{a.desc}</span>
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

      <Section title="Fortschritte je Tag" id="verlauf" tone="white">
        <DayChart days={dayBars} lines={[]} label="Gemeldete oder gelesene Fortschritte je Tag" barUnit={(m) => `${num(m)} Fortschritte`}>
          <span>
            <i className="fs-chart__bar" /> gemeldet oder im Ingame-Chat gelesen (alle Spieler)
          </span>
        </DayChart>
      </Section>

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
                <tr key={r.id} className={r.id === sel ? "is-sel" : undefined}>
                  <td className="yt-num">{num(i + 1)}</td>
                  <td>{who(r.id)}</td>
                  <td className="yt-num">{num(r.got)}</td>
                  <td className="fs-cell-bar">
                    <Bar v={r.got} max={maxGot} cls="fs-bar" />
                  </td>
                  <td className="yt-num">{num(r.guess)}</td>
                  <td className="yt-num">{num(r.challenges)}</td>
                  <td>{last && r.last ? <>{last.title} <span className="muted">{dMonTimeFmt.format(r.last)}</span></> : "–"}</td>
                </tr>
              );
            })}
          </DataTable>
        </ShowMore>
      </Section>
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
