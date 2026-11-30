/** Verlaufs-Karte (Sparkline mit Achse, Link in den Graphen) und Rekord-Kachel; genutzt von /statistik und /twitch */
import Link from "next/link";
import { Head } from "@/components/Head";
import { Sparkline, type SparkPoint } from "@/components/Sparkline";
import { boardValue, dateTime, eur, num } from "@/lib/format";

const dtf = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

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
}: {
  label: string;
  tone: string;
  points: SparkPoint[];
  kind?: Kind;
  step?: boolean;
  sub?: string;
  /** Link auf den großen Graphen */
  href?: string;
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
            <Sparkline points={points} width={320} height={110} kind={kind} step={step} label={label} />
          </Link>
        ) : (
          <Sparkline points={points} width={320} height={110} kind={kind} step={step} label={label} />
        )}
        <div className="chart__axis">
          <span>{dtf.format(t0)}</span>
          <span className="chart__max">max {fmt(kind, max)}</span>
          <span>{dtf.format(t1)}</span>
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
          <Link className="record__who" href={`/spieler/${encodeURIComponent(who.id)}`}>
            <Head id={who.id} uuid={uuid} name={who.name} size={24} decorative />
            <span>{who.name}</span>
          </Link>
        )}
        {(whenLabel ?? when) && <small className="muted">{whenLabel ?? dateTime(when!)}</small>}
      </dd>
    </div>
  );
}
