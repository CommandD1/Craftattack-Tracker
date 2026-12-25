/** Verlaufs-Karte (Sparkline mit Achse, Link in den Graphen) und Rekord-Kachel; genutzt von /statistik und /twitch */
import { playerHref } from "@/lib/ui/playerHref";
import { dMonTimeFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { Head } from "@/components/Head";
import { Sparkline } from "@/components/Sparkline";
import type { SparkPoint } from "@/lib/players/sparkSeries";
import { boardValue, dateTime, eur, num } from "@/lib/ui/format";


type Kind = "num" | "eur" | "playtimeSeconds" | "distance" | "damageDealt";
const fmt = (kind: Kind, v: number) => (kind === "num" ? num(v) : kind === "eur" ? eur(v) : boardValue(kind, v));

export function Chart({
  label,
  tone,
  points,
  kind = "num",
  step = false,
  sub,
  href,
  tracked = true,
}: {
  label: string;
  tone: string;
  points: SparkPoint[];
  kind?: Kind;
  step?: boolean;
  sub?: string;
  /** Link auf den großen Graphen */
  href?: string;
  /** false: Datenlücken des Trackers gelten nicht (Abos, Tageswerte) */
  tracked?: boolean;
}) {
  const current = points.length ? fmt(kind, points[points.length - 1].v) : "–";
  let body: React.ReactNode;
  if (points.length < 2) {
    body = <p className="chart__empty">{points.length === 0 ? "Noch keine Daten." : "Erst ein Messpunkt, Graph folgt."}</p>;
  } else {
    const t0 = Date.parse(points[0].at);
    const t1 = Date.parse(points[points.length - 1].at);
    const max = Math.max(...points.map((p) => p.v));
    body = (
      <>
        {href ? (
          <Link href={href} className="chart__body-link" title={`${label} im Graphen öffnen`}>
            <Sparkline points={points} width={320} height={110} kind={kind} step={step} label={label} tracked={tracked} />
          </Link>
        ) : (
          <Sparkline points={points} width={320} height={110} kind={kind} step={step} label={label} tracked={tracked} />
        )}
        <div className="chart__axis">
          <span>{dMonTimeFmt.format(t0)}</span>
          <span className="chart__max">max {fmt(kind, max)}</span>
          <span>{dMonTimeFmt.format(t1)}</span>
        </div>
      </>
    );
  }
  return (
    <div className="box chart chart--big" data-tone={tone}>
      <div className="chart__head">
        <span className="eyebrow">
          {label}
          {sub && <span className="muted"> · {sub}</span>}
        </span>
        <span className="num chart__val">{current}</span>
      </div>
      {body}
    </div>
  );
}

export function Record({
  label,
  value,
  who,
  uuid,
  when,
  whenLabel,
  tone = "white",
}: {
  label: string;
  value: string;
  who?: { id: string; name: string } | null;
  uuid?: string;
  when?: string | null;
  /** Fertiger Text statt Datum+Uhrzeit */
  whenLabel?: string | null;
  tone?: string;
}) {
  return (
    <div className="box record" data-tone={tone}>
      <dt>{label}</dt>
      <dd>
        <span className="num record__val">{value}</span>
        {who && (
          <Link className="record__who" href={playerHref(who.id)}>
            <Head id={who.id} uuid={uuid} name={who.name} size={24} decorative />
            <span>{who.name}</span>
          </Link>
        )}
        {(whenLabel ?? when) && <small className="muted">{whenLabel ?? dateTime(when!)}</small>}
      </dd>
    </div>
  );
}
