import { Section } from "@/components/Section";
import Link from "next/link";
import { ChartLine, Clock } from "lucide-react";
import { Explain } from "@/components/Explain";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { PlayerSearch } from "@/components/PlayerSearch";
import { loadTracker } from "@/lib/core/data";
import { compareHref } from "@/lib/ui/compareHref";
import { getComparison, leadOf, type CompareData } from "@/lib/players/playerCompare";
import "./vergleich.css";
import { type Names, dec } from "./parts";
import { Start } from "./Start";
import { AdvSection, InsightSection, PlayerCard, RhythmSection, StatRow, TogetherSection } from "./PlayerSections";
import { NetworkSection } from "./NetworkSection";
import { ThirdSection } from "./ThirdSection";
import { ViewerSection } from "./ViewerSection";

export const metadata: Metadata = {
  title: "Spielervergleich",
  description: "Zwei CraftAttack-Spieler Kopf an Kopf: Statistiken, Rhythmus, Netz, gemeinsame Dritte, Zuschauer und Fortschritte.",
};
const one = (sp: Record<string, string | string[] | undefined>, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v)?.toLowerCase().trim() || "";
};

async function Inner(props: PageProps<"/vergleich">) {
  const sp = await props.searchParams;
  const ida = one(sp, "a");
  const idb = one(sp, "b");
  const { state } = await loadTracker();
  const players = Object.values(state.players)
    .map((p) => ({ id: p.id, name: p.name, uuid: p.uuid, online: p.online, alias: p.twitchLogin }))
    .sort((x, y) => x.name.localeCompare(y.name, "de"));
  const base = "/vergleich";
  const names: Names = {
    nameOf: (id) => state.players[id]?.name ?? id,
    uuidOf: (id) => state.players[id]?.uuid,
    pair: (a, b) => compareHref(a, b),
  };
  const data = ida && idb ? await getComparison(ida, idb) : null;

  return (
    <>
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">Spieler</p>
          <h1 className="t-1">Spielervergleich</h1>
          <p className="lead">Zwei Spieler Kopf an Kopf.</p>
        </div>
        {/* Eigener Container: im Titel-Raster würden die Vorschläge der Suche die Beschreibung zusammendrücken */}
        <div className="wrap">
          <form className="cmp-pick" action={base} method="get">
            <div className="cmp-pick__field">
              <PlayerSearch name="a" defaultValue={ida} label="Spieler 1" players={players} />
            </div>
            <span className="cmp-pick__vs" aria-hidden="true">
              gegen
            </span>
            <div className="cmp-pick__field">
              <PlayerSearch name="b" defaultValue={idb} label="Spieler 2" players={players} />
            </div>
            <div className="cmp-pick__go">
              <button className="btn" data-tone="gold" type="submit">
                Vergleichen
              </button>
              {data && (
                <Link className="btn btn--small" data-tone="white" href={names.pair(idb, ida)} title="Seiten tauschen">
                  ⇄ Tauschen
                </Link>
              )}
            </div>
          </form>
        </div>
      </section>

      {!data ? <Start bad={Boolean(ida && idb)} focus={ida && !idb && state.players[ida] ? ida : undefined} names={names} /> : <Compare d={data} names={names} />}
    </>
  );
}

/* ------------------------------------------------------------------ Vergleich */

function Compare({ d, names }: { d: CompareData; names: Names }) {
  const { a, b } = d;
  const leads = d.groups.flatMap((g) => g.rows).map(leadOf);
  const moreA = leads.filter((x) => x === "a").length;
  const moreB = leads.filter((x) => x === "b").length;
  return (
    <>
      <Section tone="ink" tight>
        <div className="cmp-head">
          <PlayerCard p={a} side="a" s={d.strengthA} of={d.strengthOf} />
          <div className="cmp-head__mid">
            <p className="cmp-score num">
              <span data-side="a">{moreA}</span>
              <span className="muted">:</span>
              <span data-side="b">{moreB}</span>
            </p>
            <p className="muted cmp-score__note">
              Kennzahlen vorne{" "}
              <Explain label="Wie gezählt">
                Kennzahlen, bei denen einer vorne liegt. Bei Toden, erlittenem Schaden, Totems und AFK gewinnt, wer weniger hat; Gleichstand und fehlende Werte zählen
                nicht.
              </Explain>
            </p>
          </div>
          <PlayerCard p={b} side="b" s={d.strengthB} of={d.strengthOf} />
        </div>
      </Section>

      <InsightSection d={d} />

      <Section tone="paper" wrap="stack">
        <div className="section-head">
          <h2 className="t-3">Kopf an Kopf</h2>
          <p className="muted">
            <span title={`Unter jedem Wert: je Stunde Spielzeit (${dec(d.hoursA)} bzw. ${dec(d.hoursB)} Std)`}>
              <Clock size={14} aria-hidden /> je Stunde
            </span>{" "}
            · ↓ = weniger ist besser ·{" "}
            <span title="Klick auf eine Kennzahl öffnet beide im Graphen">
              <ChartLine size={14} aria-hidden /> Graph
            </span>
          </p>
        </div>
        <div className="cmp-groups">
          {d.groups.map((g) => (
            <div key={g.key} className="box cmp-group" data-tone="white">
              <h3 className="eyebrow">{g.label}</h3>
              <ul className="cmp-rows">
                {g.rows.map((r) => (
                  <StatRow key={r.key} r={r} d={d} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <RhythmSection d={d} />
      <NetworkSection d={d} names={names} />
      <Suspense fallback={null}>
        <ThirdSection d={d} names={names} />
      </Suspense>
      <ViewerSection d={d} names={names} />
      <AdvSection d={d} />
      <TogetherSection d={d} />
    </>
  );
}

export default function Page(props: PageProps<"/vergleich">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Spieler" title="Spielervergleich" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
