import { playerHref } from "@/lib/ui/playerHref";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Explain } from "@/components/Explain";
import { Head } from "@/components/Head";
import { Icon } from "@/components/Icons";
import { duration, num, percent } from "@/lib/ui/format";
import { type CompareData, type ViewerSide } from "@/lib/players/playerCompare";
import { type Names, SideTable, dayLabel, dec, pctFine, signed } from "./parts";

/* ------------------------------------------------------------------ Zuschauer und Raids */

export function ViewerSection({ d, names }: { d: CompareData; names: Names }) {
  const v = d.viewers;
  if (!v.a.days && !v.b.days && !v.a.raid && !v.b.raid) return null;
  const raid = (s: ViewerSide, f: (r: NonNullable<ViewerSide["raid"]>) => string) => (s.raid ? f(s.raid) : "–");
  const rate = (r: NonNullable<ViewerSide["raid"]>) => (r.opportunities ? percent((r.given - r.givenExternal) / r.opportunities) : "–");
  const magnet = (r: NonNullable<ViewerSide["raid"]>) => (r.expected >= 0.5 ? `${dec(r.received / r.expected)}×` : "–");
  const bilanz = (r: NonNullable<ViewerSide["raid"]>) => `${r.receivedViewers - r.givenViewers > 0 ? "+" : ""}${num(r.receivedViewers - r.givenViewers)}`;
  const flow = (x: CompareData["viewers"]["ab"], place: number | null) => (x ? `${num(x.viewers)}${x.raid ? ` (${num(x.raid)} per Raid)` : ""}${place ? ` · Ziel Nr. ${place}` : ""}` : "–");
  const destinations = (s: ViewerSide) =>
    s.topTo.length ? (
      <span className="cmp-dest">
        {s.topTo.map((t) => (
          <Link key={t.id} href={playerHref(t.id)} className="cmp-path__who" title={`${num(t.viewers)} Zuschauer über die Staffel`}>
            <Head id={t.id} uuid={names.uuidOf(t.id)} name={names.nameOf(t.id)} size={18} src={32} decorative />
            {names.nameOf(t.id)}
          </Link>
        ))}
      </span>
    ) : (
      "–"
    );
  return (
    <Section tone="white" wrap="stack">
      <h2 className="t-3 cmp-h">
        <Icon.eye width={22} height={22} aria-hidden="true" /> Zuschauer und Raids
      </h2>
      <div className="cmp-two">
        <div className="box" data-tone="paper">
          <h3 className="eyebrow">Streams</h3>
          <SideTable
            d={d}
            rows={[
              { label: "Streamtage", a: num(v.a.days), b: num(v.b.days), hint: "Tage, an denen der Streamer auf CraftAttack live war" },
              { label: "Stunden live", hint: "Stream-Zeit, solange der Streamer auf dem Server war", a: duration(v.a.hours * 3600), b: duration(v.b.hours * 3600) },
              { label: "Ø Zuschauer", a: v.a.avg !== null ? num(v.a.avg) : "–", b: v.b.avg !== null ? num(v.b.avg) : "–", hint: "Ohne die erste halbe Stunde des Streams" },
              { label: "Bester Tag", a: v.a.best ? `${dayLabel(v.a.best.day)} · Ø ${num(v.a.best.avg)}` : "–", b: v.b.best ? `${dayLabel(v.b.best.day)} · Ø ${num(v.b.best.avg)}` : "–" },
              { label: "Anteil am CA-Publikum", a: v.a.share !== null ? pctFine(v.a.share) : "–", b: v.b.share !== null ? pctFine(v.b.share) : "–", hint: "Anteil an allen Zuschauern der CraftAttack-Streams, solange er live war" },
              {
                label: "Entwicklung seit Start",
                a: v.a.ownChange !== null ? signed(v.a.ownChange) : "–",
                b: v.b.ownChange !== null ? signed(v.b.ownChange) : "–",
                hint: v.marketChange !== null ? `Ganz CraftAttack im selben Zeitraum: ${signed(v.marketChange)}` : undefined,
              },
              { label: "Halb so viel Konkurrenz bringt", a: v.a.lessCompetition !== null ? signed(v.a.lessCompetition) : "–", b: v.b.lessCompetition !== null ? signed(v.b.lessCompetition) : "–", hint: "Mehr Zuschauer, wenn halb so viele andere CraftAttack-Streams laufen" },
            ]}
          />
        </div>
        <div className="box" data-tone="paper">
          <h3 className="eyebrow">Raids</h3>
          <SideTable
            d={d}
            rows={[
              { label: "Raids gegeben", a: raid(v.a, (r) => num(r.given)), b: raid(v.b, (r) => num(r.given)) },
              { label: "Zuschauer weitergeschickt", a: raid(v.a, (r) => num(r.givenViewers)), b: raid(v.b, (r) => num(r.givenViewers)) },
              { label: "Raid-Rate", a: raid(v.a, rate), b: raid(v.b, rate), hint: "Raids an Erfasste je Stream-Ende, bei dem jemand Erfasstes live war" },
              { label: "Raids bekommen", a: raid(v.a, (r) => num(r.received)), b: raid(v.b, (r) => num(r.received)) },
              { label: "Zuschauer bekommen", a: raid(v.a, (r) => num(r.receivedViewers)), b: raid(v.b, (r) => num(r.receivedViewers)) },
              { label: "Raid-Magnet", a: raid(v.a, magnet), b: raid(v.b, magnet), hint: "Bekommen ÷ erwartet bei zufälliger Wahl unter den Live-Spielern" },
              { label: "Bilanz Zuschauer", a: raid(v.a, bilanz), b: raid(v.b, bilanz) },
            ]}
          />
        </div>
      </div>
      <div className="box" data-tone="paper">
        <h3 className="eyebrow">Zuschauer-Wanderung</h3>
        <p className="muted cmp-note">
          Zuschauer, die beim anderen wieder auftauchten{" "}
          <Explain label="Wie geschätzt">
            Über die Staffel nach Stream-Ende, Raid oder Einbruch beim anderen – geschätzt aus den Zuschauerzahlen wie auf der Zuschauer-Seite.
          </Explain>
        </p>
        <SideTable
          d={d}
          head={[`${d.a.name} → ${d.b.name}`, `${d.b.name} → ${d.a.name}`]}
          rows={[
            { label: "Zuschauer gewandert", a: flow(v.ab, v.placeAB), b: flow(v.ba, v.placeBA) },
            { label: "Nach 60 Min noch da", a: v.ab?.stay != null ? percent(v.ab.stay) : "–", b: v.ba?.stay != null ? percent(v.ba.stay) : "–" },
          ]}
        />
        <SideTable d={d} rows={[{ label: "Wohin die eigenen Zuschauer am meisten gehen", a: destinations(v.a), b: destinations(v.b) }]} />
      </div>
    </Section>
  );
}
