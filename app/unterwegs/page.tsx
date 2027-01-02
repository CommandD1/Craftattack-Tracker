import { Suspense } from "react";
import { DayLinks } from "@/components/DayLinks";
import { dayDmFmt } from "@/lib/ui/dateFormats";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpDown, Clock, Footprints, Gauge, House, Layers, Map as MapIcon, Users } from "lucide-react";
import { DataTable } from "@/components/DataTable";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { Head } from "@/components/Head";
import { PageHead } from "@/components/PageHead";
import { pageTab, PageTabs } from "@/components/PageTabs";
import { PlayerMemory } from "@/components/PlayerMemory";
import { PlayerMultiNav } from "@/components/PlayerMultiNav";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { compareHref } from "@/lib/ui/compareHref";
import { dec, hoursText, num } from "@/lib/ui/format";
import { getWorldTravel, HEIGHT_BANDS, MEET_BLOCKS, type Meet, type TravelPlayer } from "@/lib/world/worldTravel";
import { DIM_COLORS, DIMS, FarChart, HeightChart, HourChart, SeasonChart, TempoScatter } from "./TravelCharts";
import "./unterwegs.css";

export const metadata: Metadata = {
  title: "Unterwegs",
  description: "Wo die Spieler auf Craft Attack 14 unterwegs sind: Oberwelt, Nether und End, Höhen, Strecken, Basen und wer sich wo getroffen hat – aus den Koordinaten in den Streams.",
};

const TABS = [
  { key: "wege", label: "Wege", icon: Footprints, hint: "Wann, wo, wie hoch und wie schnell", anchors: ["wann", "hoehe", "tempo"] },
  { key: "treffen", label: "Treffen", icon: Users, hint: "Wer sich wo getroffen hat", anchors: ["karte", "treffen"] },
  { key: "spieler", label: "Spieler", icon: House, hint: "Alle Spieler mit Höhe, Strecke und Basis", anchors: ["spieler"] },
] as const;
const HEIGHT_COLORS = ["#3b3f52", "#6b6f86", "var(--grass)", "#9fd3f0"];
/** Treffen erst ab so vielen Stunden in den Listen */
const MEET_MIN_H = 0.25;

const km = (blocks: number) => `${dec(blocks / 1000, blocks < 10_000 ? 1 : 0)} km`;
const pos = (p: { x: number; z: number }) => `${num(p.x)} / ${num(p.z)}`;

function Bar({ parts, total }: { parts: { v: number; color: string; label: string }[]; total: number }) {
  const t = total || 1;
  const title = parts.filter((p) => p.v > 0).map((p) => `${p.label}: ${Math.round((p.v / t) * 100)} %`).join(" · ");
  return (
    <span className="uw-bar" title={title} aria-label={title}>
      {parts.map((p) => (p.v > 0 ? <i key={p.label} style={{ width: `${(p.v / t) * 100}%`, background: p.color }} /> : null))}
    </span>
  );
}

const dimBar = (p: TravelPlayer) => <Bar total={p.hours} parts={p.dims.map((v, i) => ({ v, color: DIM_COLORS[i], label: DIMS[i] }))} />;
const heightBar = (p: TravelPlayer) => <Bar total={p.dims[0]} parts={p.heights.map((v, i) => ({ v, color: HEIGHT_COLORS[i], label: `Y ${HEIGHT_BANDS[i]}` }))} />;

function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <p className="uw-legend">
      {items.map((i) => (
        <span key={i.label}>
          <i style={{ background: i.color }} aria-hidden="true" /> {i.label}
        </span>
      ))}
    </p>
  );
}

/** Links auf die Weltkarte: Basis eines Spielers bzw. eine Stelle */
const baseHref = (id: string) => `/weltkarte?basis=${encodeURIComponent(id)}`;
const mapHref = (x: number, z: number, dim = 0) => `/weltkarte?x=${x}&z=${z}${dim ? `&dim=${dim}` : ""}`;

async function Inner({ searchParams }: PageProps<"/unterwegs">) {
  const { state } = await loadTracker();
  const [tr, sp] = await Promise.all([getWorldTravel(), searchParams]);
  const tab = pageTab(TABS, sp.ansicht);
  const known = (id: string) => Boolean(state.players[id]);
  const players = (tr?.players ?? []).filter((p) => known(p.id));
  const name = (id: string) => state.players[id]?.name ?? id;
  const uuid = (id: string) => state.players[id]?.uuid ?? undefined;
  const pick = [...players].sort((a, b) => name(a.id).localeCompare(name(b.id), "de")).map((p) => ({ id: p.id, name: name(p.id), uuid: uuid(p.id) }));
  // Mehrere Spieler: `spieler=a,b`; Orte und Basis nur bei genau einem (`me`), sonst Summen der Gewählten
  const sels = typeof sp.spieler === "string" ? [...new Set(sp.spieler.split(",").map((x) => x.trim().toLowerCase()))].filter((id) => players.some((p) => p.id === id)) : [];
  const S = new Set(sels);
  const any = sels.length > 0;
  const sel = sels.length === 1 ? sels[0] : null;
  const me = sel ? players.find((p) => p.id === sel)! : null;
  const selName = sels.map(name).join(", ");
  const meets = (tr?.meets ?? []).filter((m) => known(m.a) && known(m.b) && m.hours >= MEET_MIN_H);
  const myMeets = any ? meets.filter((m) => S.has(m.a) || S.has(m.b)) : meets;
  const other = (m: Meet) => (m.a === sel ? m.b : m.a);

  // Nächste Nachbarn nach Basis
  const withBase = players.filter((p) => p.base);
  const neighbour = (p: TravelPlayer) => {
    if (!p.base) return null;
    let best: { id: string; d: number } | null = null;
    for (const o of withBase) {
      if (o.id === p.id) continue;
      const d = Math.hypot(o.base!.x - p.base.x, o.base!.z - p.base.z);
      if (!best || d < best.d) best = { id: o.id, d };
    }
    return best;
  };

  const scope = any ? players.filter((p) => S.has(p.id)) : players;
  const total = scope.reduce((s, p) => s + p.hours, 0);
  const dimTotal = [0, 1, 2].map((d) => scope.reduce((s, p) => s + p.dims[d], 0));
  const blocks = scope.reduce((s, p) => s + p.blocks[0] + p.blocks[1] + p.blocks[2], 0);
  // Summen der Auswahl (oder aller) für die Diagramme
  const sumArr = (k: "yHist" | "hourDims" | "dayDims" | "far") => {
    const out = new Array<number>(scope[0]?.[k].length ?? 0).fill(0);
    for (const p of scope) p[k].forEach((v, i) => (out[i] += v));
    return out;
  };
  const tempo = players
    .filter((p) => p.hours >= 1)
    .map((p) => ({ id: p.id, name: name(p.id), uuid: uuid(p.id), hours: p.hours, kmh: (p.blocks[0] + p.blocks[1] + p.blocks[2]) / 1000 / p.hours, sel: S.has(p.id), href: `/unterwegs?spieler=${encodeURIComponent(p.id)}#tempo` }));
  const fast = [...tempo].filter((p) => p.hours >= 5).sort((a, b) => b.kmh - a.kmh);
  const far = sumArr("far");
  const farShare = far.reduce((a, b) => a + b, 0) ? (far.slice(0, 1).reduce((a, b) => a + b, 0) / far.reduce((a, b) => a + b, 0)) * 100 : 0;
  const mapLink = `/weltkarte${any ? `?spieler=${encodeURIComponent(sels.join(","))}` : ""}`;

  return (
    <>
      <PageHead eyebrow="Server" title="Unterwegs">
        <p className="lead">
          Wo die Spieler unterwegs sind und wer sich trifft.{" "}
          <Explain label="Woher die Daten kommen">
            Gelesen aus der Koordinatenanzeige unter der Minimap in den Stream-Aufnahmen, etwa einmal pro Minute – also nur Spieler, die ihre Koordinaten
            einblenden, und nur, während sie live waren.
          </Explain>
        </p>
        <ul className="lead-kinds" aria-label="Inhalt">
          <li title="Oberwelt, Nether und End"><Layers size={18} aria-hidden /> Dimension</li>
          <li title="Wie tief oder hoch"><ArrowUpDown size={18} aria-hidden /> Höhe</li>
          <li title="Wie weit sie laufen"><Footprints size={18} aria-hidden /> Strecke</li>
          <li title="Wo die Basis liegt"><House size={18} aria-hidden /> Basis</li>
          <li title="Wie schnell sie unterwegs sind"><Gauge size={18} aria-hidden /> Tempo</li>
          <li title="Wer sich wo getroffen hat"><Users size={18} aria-hidden /> Treffen</li>
        </ul>
      </PageHead>

      {!tr || !players.length ? (
        <Section>
          <p>Noch keine Positionen, die alt genug sind.</p>
        </Section>
      ) : (
        <>
          <Section tone="ink" tight>
            <PlayerMemory value={sels[0] ?? null} known={pick.map((p) => p.id)} />
            <div className="pick-row">
              <PlayerMultiNav players={pick} selected={sels} path="/unterwegs" query={{ ansicht: tab === TABS[0].key ? undefined : tab }} />
              {any && (
                <p className="pick-row__links">
                  <Link href={`/weltkarte?spieler=${encodeURIComponent(sels.join(","))}`}>Wege auf der Weltkarte</Link>
                </p>
              )}
            </div>
            {me ? (
              <dl className="grid st-figs">
                <Fig tone="white" label="Gesehen" href={`/weltkarte?spieler=${encodeURIComponent(me.id)}`} hint={`Zeit mit Koordinaten im Bild, an ${num(me.days)} Tagen`}>{hoursText(me.hours)}</Fig>
                <Fig tone="white" label="Strecke" href="#spieler" hint="Luftlinie zwischen den Messpunkten, alle Dimensionen; echte Wege sind länger">{km(me.blocks[0] + me.blocks[1] + me.blocks[2])}</Fig>
                <Fig tone="white" label="Nether / End" href="#spieler" hint="Anteil der gesehenen Zeit">{`${Math.round((me.dims[1] / me.hours) * 100)} / ${Math.round((me.dims[2] / me.hours) * 100)} %`}</Fig>
                <Fig tone="white" label="Basis" hint={me.base ? `Ort an den meisten Tagen (${num(me.base.days)} Tage, ${hoursText(me.base.hours)})` : "Kein Ort an mindestens 3 Tagen"}href={me.base ? baseHref(me.id) : undefined}>{me.base ? pos(me.base) : "–"}</Fig>
              </dl>
            ) : (
              <dl className="grid st-figs">
                <Fig tone="white" label="Gesehen" href={any ? `/weltkarte?spieler=${encodeURIComponent(sels.join(","))}` : "#spieler"} hint={`${num(scope.length)} Spieler mit Koordinaten im Bild`}>{`${num(total)} h`}</Fig>
                <Fig tone="white" label="Strecke" href="#spieler" hint={`Luftlinie zwischen den Messpunkten, ${any ? selName : "alle Spieler"}`}>{km(blocks)}</Fig>
                <Fig tone="white" label="Nether / End" href="#spieler" hint="Anteil der gesehenen Zeit">{`${Math.round((dimTotal[1] / total) * 100)} / ${Math.round((dimTotal[2] / total) * 100)} %`}</Fig>
                <Fig tone="white" label="Treffen" href="#treffen" hint={`Paare, die mindestens eine Viertelstunde nah beieinander waren (höchstens ${MEET_BLOCKS} Blöcke)`}>{num(myMeets.length)}</Fig>
              </dl>
            )}
            <div style={{ marginTop: 20 }}>
              <PageTabs path="/unterwegs" tabs={TABS} value={tab} keep={{ spieler: sels.join(",") }} />
            </div>
          </Section>

          {tab === "wege" && (
          <>
          <Section title="Wann und wo" id="wann" tone="paper">
            <div className="uw-charts">
              <div className="box" data-tone="white">
                <h3 className="t-3"><Clock size={18} aria-hidden /> Uhrzeit</h3>
                <HourChart hourDims={sumArr("hourDims")} />
              </div>
              <div className="box" data-tone="white">
                <h3 className="t-3"><Layers size={18} aria-hidden /> Staffel</h3>
                <SeasonChart dayDims={sumArr("dayDims")} from={tr.from} />
              </div>
            </div>
          </Section>

          <Section title="Wie tief, wie weit" id="hoehe" tone="white">
            <div className="uw-charts">
              <div className="box" data-tone="white">
                <h3 className="t-3">
                  <ArrowUpDown size={18} aria-hidden /> Höhe{" "}
                  <Explain label="Höhe">Nur Oberwelt, in Schritten zu 8 Blöcken. Diamanten liegen am häufigsten um Y −59, das Meer endet bei Y 63.</Explain>
                </h3>
                <HeightChart yHist={sumArr("yHist")} />
              </div>
              <div className="box" data-tone="white">
                <h3 className="t-3">
                  <House size={18} aria-hidden /> Weg von der Basis{" "}
                  <Explain label="Entfernung">Nur Oberwelt und nur Spieler mit Basis: Luftlinie zur Basis in Blöcken.</Explain>
                </h3>
                <FarChart far={far} />
                <p className="uw-note">{`${Math.round(farShare)} % der Zeit direkt an der Basis`}</p>
              </div>
            </div>
          </Section>

          <Section title="Tempo" id="tempo" tone="paper">
            <p className="uw-note">
              <Gauge size={16} aria-hidden /> km je gesehener Stunde{" "}
              <Explain label="Tempo">Strecke (Luftlinie zwischen den Messpunkten, alle Dimensionen) durch gesehene Zeit. Wer viel baut, steht viel; wer erkundet oder Elytra fliegt, ist schnell.</Explain>
            </p>
            <TempoScatter points={tempo} />
            {fast.length >= 3 && (
              <ul className="uw-facts" aria-label="Auffällig">
                <li className="tag" data-tone="gold" title="Ab 5 gesehenen Stunden">
                  Am schnellsten: {fast[0].name} ({dec(fast[0].kmh, 1)} km/h)
                </li>
                <li className="tag" data-tone="white" title="Ab 5 gesehenen Stunden">
                  Am ruhigsten: {fast[fast.length - 1].name} ({dec(fast[fast.length - 1].kmh, 1)} km/h)
                </li>
              </ul>
            )}
          </Section>
          </>
          )}

          {tab === "treffen" && (
          <>
          <Section title={me ? `Orte von ${name(me.id)}` : "Gemeinsame Orte"} id="karte" tone="white">
            <p className="uw-note">
              <Link href={mapLink} className="btn">
                <MapIcon size={16} aria-hidden /> Auf der Weltkarte
              </Link>
            </p>
            <ol className="uw-places">
              {(me ? me.places : tr.hotspots.slice(0, 8)).map((p, i) => (
                <li key={i}>
                  <Link href={me && i === 0 && me.base === p ? baseHref(me.id) : mapHref(p.x, p.z)} title="Auf der Weltkarte zeigen">
                    <b>{pos(p)}</b>
                  </Link>{" "}
                  · {hoursText(p.hours)}
                  {"players" in p ? ` · ${num(p.players)} Spieler` : ` an ${num(p.days)} ${p.days === 1 ? "Tag" : "Tagen"}`}
                  {me && i === 0 && me.base === p ? " · Basis" : "hot" in p && p.hot ? " · gemeinsamer Ort" : ""}
                </li>
              ))}
            </ol>
          </Section>

          <Section title={me ? `Wen ${name(me.id)} getroffen hat` : any ? `Wen ${selName} getroffen haben` : "Wer sich trifft"} id="treffen" tone="white">
            <p className="uw-note">
              <Users size={16} aria-hidden /> ≤ {MEET_BLOCKS} Blöcke · ≥ 15 Min{" "}
              <Explain label="Was als Treffen zählt">
                Beide in derselben Dimension, höchstens {MEET_BLOCKS} Blöcke auseinander, mindestens eine Viertelstunde insgesamt. Zählt nur, wenn beide gleichzeitig
                live waren und ihre Koordinaten zeigten – echte Treffen sind häufiger. Voicechat-Gruppen spielen hier keine Rolle: Wer nah beieinander steht, hört sich
                auch so.
              </Explain>
            </p>
            {myMeets.length ? (
              <DataTable first={15} label="Treffen" head={[me ? "Mit" : "Paar", { label: "Zeit", num: true }, { label: "Tage", num: true }, { label: "Meist bei", hint: "Ort, an dem sie am längsten zusammen waren" }, { label: "Längster Tag", hint: "Der Tag, an dem sie am längsten zusammen waren, auf den anderen Seiten" }, ""]}>
                {myMeets.slice(0, 80).map((m) => (
                  <tr key={`${m.a}-${m.b}`}>
                    <td>
                      {(me ? [other(m)] : [m.a, m.b]).map((id) => (
                        <Link key={id} href={`/unterwegs?spieler=${encodeURIComponent(id)}`} className="uw-who">
                          <Head id={id} uuid={uuid(id)} name={name(id)} size={22} decorative /> {name(id)}
                        </Link>
                      ))}
                    </td>
                    <td className="yt-num">{hoursText(m.hours)}</td>
                    <td className="yt-num">{num(m.days)}</td>
                    <td>
                      <Link href={mapHref(m.x, m.z, m.dim)} title="Auf der Weltkarte zeigen">
                        {pos(m)}
                      </Link>
                      {m.dim ? ` (${DIMS[m.dim]})` : ""}
                    </td>
                    <td>
                      <DayLinks day={m.day} players={[m.a, m.b]} kinds={["zeitstrahl", "weltkarte", "chat"]} at={{ x: m.x, z: m.z, dim: m.dim }} labels={false} />{" "}
                      <span className="muted">{dayDmFmt.format(new Date(`${m.day}T12:00:00Z`))}</span>
                    </td>
                    <td>
                      <Link href={compareHref(m.a, m.b)} title={`${name(m.a)} und ${name(m.b)} vergleichen`} aria-label={`${name(m.a)} und ${name(m.b)} vergleichen`}>
                        ⇄
                      </Link>
                    </td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <p>Keine Treffen gesehen.</p>
            )}
          </Section>
          </>
          )}

          {tab === "spieler" && (
          <Section title="Alle Spieler" id="spieler" tone="paper">
            <Legend items={[...DIMS.map((d, i) => ({ color: DIM_COLORS[i], label: d })), ...HEIGHT_BANDS.map((b, i) => ({ color: HEIGHT_COLORS[i], label: `Y ${b}` }))]} />
            <p className="uw-note">
              <Explain label="Höhe und Strecke">
                Höhe nur in der Oberwelt: unter Y 0 ist die Tiefenschiefer-Schicht, unter 50 meist Höhlen oder Minen (oder Meeresgrund), über 100 Berge und hohe Bauten.
                Strecke = Luftlinie zwischen zwei Messpunkten, Sprünge durch Portale und Teleports zählen nicht.
              </Explain>
            </p>
            <DataTable first={15} label="Spieler"
              head={[
                "Spieler",
                { label: "Gesehen", num: true },
                { label: "Dimension", hint: "Anteil der gesehenen Zeit: Oberwelt, Nether, End" },
                { label: "Höhe", hint: "Oberwelt: Anteil je Höhe" },
                { label: "Strecke", num: true, hint: "Luftlinie zwischen den Messpunkten" },
                { label: "Basis", hint: "Ort an den meisten Tagen (mindestens 3), ohne Spawn und andere gemeinsame Orte" },
                { label: "Nächste Basis", hint: "Wer am nächsten wohnt" },
              ]}
            >
              {players.map((p) => {
                const nb = neighbour(p);
                return (
                  <tr key={p.id} className={S.has(p.id) ? "is-sel" : undefined}>
                    <td>
                      <Link href={`/unterwegs?spieler=${encodeURIComponent(p.id)}`} className="uw-who">
                        <Head id={p.id} uuid={uuid(p.id)} name={name(p.id)} size={22} decorative /> {name(p.id)}
                      </Link>
                    </td>
                    <td className="yt-num">{hoursText(p.hours)}</td>
                    <td>{dimBar(p)}</td>
                    <td>{p.dims[0] > 0 ? heightBar(p) : "–"}</td>
                    <td className="yt-num">{km(p.blocks[0] + p.blocks[1] + p.blocks[2])}</td>
                    <td>{p.base ? <Link href={baseHref(p.id)} title="Auf der Weltkarte zeigen">{pos(p.base)}</Link> : "–"}</td>
                    <td>
                      {nb ? (
                        <>
                          <Link href={`/unterwegs?spieler=${encodeURIComponent(nb.id)}`}>{name(nb.id)}</Link> ({num(nb.d)} Blöcke)
                        </>
                      ) : (
                        "–"
                      )}
                    </td>
                  </tr>
                );
              })}
            </DataTable>
          </Section>
          )}
        </>
      )}
    </>
  );
}

export default function Page(props: PageProps<"/unterwegs">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Server" title="Unterwegs" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
