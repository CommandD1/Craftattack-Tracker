import { playerHref } from "@/lib/ui/playerHref";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { EventFeed } from "@/components/EventFeed";
import { TraitBadges, clock } from "@/components/Rhythm";
import { EVENT_META } from "@/lib/events/events";
import { duration, num, skinUrl, percent } from "@/lib/ui/format";
import { leadOf, type CompareData, type CompareRow, type Strength } from "@/lib/players/playerCompare";
import type { Rhythm } from "@/lib/players/rhythm";
import { SideTable, dayLabel, dec } from "./parts";

export function PlayerCard({ p, side, s, of }: { p: CompareData["a"]; side: "a" | "b"; s: Strength | null; of: number }) {
  return (
    <div className="cmp-card" data-side={side}>
      <Link href={playerHref(p.id)} className="cmp-card__link">
        <img className="cmp-card__skin" src={skinUrl(p.uuid, 256, p.id)} alt="" width={110} height={122} />
        <span className="cmp-card__name t-2">{p.name}</span>
      </Link>
      <span className="cmp-card__tags">
        {p.online ? (
          <span className="tag" data-tone="grass">
            <span className="dot" /> Online
          </span>
        ) : (
          <span className="tag" data-tone="paper">
            Offline
          </span>
        )}
        {p.live && (
          <span className="tag" data-tone="twitch">
            Live · {num(p.live.viewers)}
          </span>
        )}
        {s && (
          <span className="tag" data-tone="gold" title={`Gesamtstärke: übertrifft im Schnitt ${percent(s.score)} der Spieler · stärkste Kennzahl ${s.best.label}`}>
            <Icon.crown width={14} height={14} aria-hidden="true" /> Stärke #{s.place} / {of}
          </span>
        )}
      </span>
    </div>
  );
}

export function InsightSection({ d }: { d: CompareData }) {
  const same = d.insights.filter((i) => i.kind === "gleich").slice(0, 7);
  const diff = d.insights.filter((i) => i.kind === "anders").slice(0, 7);
  if (!same.length && !diff.length) return null;
  return (
    <Section tone="white" wrap="stack">
      <h2 className="t-3">Gemeinsamkeiten und Unterschiede</h2>
      <p className="muted">Automatisch aus allen Abschnitten unten herausgesucht, das Auffälligste zuerst.</p>
      <div className="cmp-two">
        <div className="box cmp-ins" data-tone="paper" data-kind="gleich">
          <h3 className="eyebrow">Gleich</h3>
          <ul>{same.length ? same.map((i) => <li key={i.text}>{i.text}</li>) : <li className="muted">Nichts, was besonders auffällt.</li>}</ul>
        </div>
        <div className="box cmp-ins" data-tone="paper" data-kind="anders">
          <h3 className="eyebrow">Unterschiedlich</h3>
          <ul>{diff.length ? diff.map((i) => <li key={i.text}>{i.text}</li>) : <li className="muted">Nichts, was besonders auffällt.</li>}</ul>
        </div>
      </div>
    </Section>
  );
}

export function StatRow({ r, d }: { r: CompareRow; d: CompareData }) {
  const va = r.a ?? 0;
  const vb = r.b ?? 0;
  const sum = va + vb;
  const shareA = sum > 0 ? va / sum : 0.5;
  const lead = leadOf(r);
  const factor = r.a !== null && r.b !== null && r.a !== r.b && Math.min(va, vb) > 0 ? Math.max(va, vb) / Math.min(va, vb) : null;
  // Seltene Zähler (Tode, Totems) je 10 bzw. 100 Std, sonst stünde dort „0 / Std“
  const ph = (v: number | null, hours: number) => {
    if (!r.perHour || v === null || v === 0 || hours < 1) return null;
    const rate = v / hours;
    const per = rate >= 1 ? 1 : rate >= 0.1 ? 10 : rate >= 0.01 ? 100 : 1000;
    return `${r.show(rate * per)} / ${per === 1 ? "" : `${per} `}Std`;
  };
  const rank = (n: number | null | undefined) => (n ? <span className="cmp-rank">#{n}</span> : null);
  const IconCmp = r.icon ? Icon[r.icon] : null;
  const text = (
    <>
      {IconCmp && <IconCmp width={16} height={16} aria-hidden="true" />}
      <span>{r.label}</span>
      {r.win === "weniger" && <span aria-label="weniger ist besser">↓</span>}
    </>
  );
  const label = <span title={r.hint}>{text}</span>;
  return (
    <li className="cmp-row" data-lead={lead ?? undefined} data-neutral={r.win ? undefined : ""} title={r.win === "weniger" ? "Weniger ist hier besser" : r.win ? undefined : "Zählt nicht zum Stand"}>
      <span className="cmp-row__val num" data-side="a">
        {rank(r.rankA)}
        <strong>{r.a !== null ? r.show(r.a) : "–"}</strong>
        <small className="muted">{ph(r.a, d.hoursA)}</small>
      </span>
      <span className="cmp-row__mid">
        <span className="cmp-row__label">{label}</span>
        <span className="cmp-bar" aria-hidden="true">
          <span style={{ width: `${shareA * 100}%` }} data-side="a" />
          <span style={{ width: `${(1 - shareA) * 100}%` }} data-side="b" />
        </span>
        {factor !== null && factor >= 1.05 && <small className="muted">{factor >= 10 ? `${num(factor)}×` : `${dec(factor)}×`}</small>}
      </span>
      <span className="cmp-row__val num" data-side="b">
        <strong>{r.b !== null ? r.show(r.b) : "–"}</strong>
        {rank(r.rankB)}
        <small className="muted">{ph(r.b, d.hoursB)}</small>
      </span>
    </li>
  );
}

/* ------------------------------------------------------------------ Rhythmus */

/** Tagesprofil beider Spieler übereinander: Anteil der Online-Zeit je Stunde */
function HourCompare({ a, b, nameA, nameB }: { a: Rhythm; b: Rhythm; nameA: string; nameB: string }) {
  const sa = a.hours.reduce((s, v) => s + v, 0) || 1;
  const sb = b.hours.reduce((s, v) => s + v, 0) || 1;
  const na = a.hours.map((v) => v / sa);
  const nb = b.hours.map((v) => v / sb);
  const max = Math.max(...na, ...nb, 0.01);
  const W = 480;
  const H = 120;
  const x = (h: number) => (h / 24) * W;
  const y = (v: number) => H - (v / max) * (H - 8);
  const path = (vals: number[]) => vals.map((v, h) => `${h ? "L" : "M"}${x(h + 0.5).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <figure className="cmp-hours">
      <svg viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label={`Tagesprofil von ${nameA} und ${nameB}`}>
        <rect x={0} y={0} width={x(6)} height={H} className="cmp-hours__night" />
        {nb.map((v, h) => (
          <rect key={h} x={x(h) + 1} y={y(Math.min(v, na[h]))} width={W / 24 - 2} height={H - y(Math.min(v, na[h]))} className="cmp-hours__both">
            <title>{`${h}–${h + 1} Uhr: ${nameA} ${percent(na[h])}, ${nameB} ${percent(v)}`}</title>
          </rect>
        ))}
        <path d={path(na)} className="cmp-hours__line" data-side="a" />
        <path d={path(nb)} className="cmp-hours__line" data-side="b" />
        {[0, 6, 12, 18].map((h) => (
          <text key={h} x={x(h) + 2} y={H + 14} className="cmp-hours__tick">
            {h} Uhr
          </text>
        ))}
      </svg>
      <figcaption className="muted">Linien: Anteil der eigenen Online-Zeit je Stunde · Fläche: gemeinsamer Teil</figcaption>
    </figure>
  );
}

export function RhythmSection({ d }: { d: CompareData }) {
  const { rhythmA: ra, rhythmB: rb } = d;
  if (!ra || !rb) return null;
  const parts = (r: Rhythm) => [r.parts.night, r.parts.morning, r.parts.day, r.parts.evening].map((v) => Math.round(v * 100)).join(" / ");
  return (
    <Section tone="white" wrap="stack">
      <div className="section-head">
        <h2 className="t-3 cmp-h">
          <Icon.clock width={22} height={22} aria-hidden="true" /> Rhythmus
        </h2>
        {d.hourSimilarity !== null && (
          <p className="tag" data-tone="gold" title="Wie stark sich die Tagesprofile decken: 100 % = beide verteilen ihre Spielzeit gleich über den Tag">
            Tagesprofile decken sich zu {percent(d.hourSimilarity)}
          </p>
        )}
      </div>
      <div className="cmp-two">
        <HourCompare a={ra} b={rb} nameA={d.a.name} nameB={d.b.name} />
        <SideTable
          d={d}
          rows={[
            { label: "Spieltyp", a: <TraitBadges traits={ra.traits} max={2} />, b: <TraitBadges traits={rb.traits} max={2} /> },
            { label: "Online je aktivem Tag", a: duration(ra.minutesPerDay * 60), b: duration(rb.minutesPerDay * 60) },
            { label: "Typische Session (Median)", a: duration(ra.medianSession * 60), b: duration(rb.medianSession * 60) },
            { label: "Sessions je Tag", a: dec(ra.perDay), b: dec(rb.perDay) },
            { label: "Aktive Tage", a: `${num(ra.activeDays)} von ${num(ra.spanDays)}`, b: `${num(rb.activeDays)} von ${num(rb.spanDays)}` },
            { label: "Erster Login meist", a: ra.typicalStart !== null ? clock(ra.typicalStart) : "–", b: rb.typicalStart !== null ? clock(rb.typicalStart) : "–" },
            { label: "Stärkste Stunde", a: `${ra.peakHour}–${ra.peakHour + 1} Uhr`, b: `${rb.peakHour}–${rb.peakHour + 1} Uhr` },
            { label: "Nacht / Morgen / Tag / Abend (%)", a: parts(ra), b: parts(rb), hint: "Anteile der Online-Zeit: 0–6, 6–12, 12–18, 18–24 Uhr" },
            { label: "Wochenende", a: percent(ra.weekend), b: percent(rb.weekend) },
            { label: "Davon live", a: ra.liveShare !== null ? percent(ra.liveShare) : "streamt nicht", b: rb.liveShare !== null ? percent(rb.liveShare) : "streamt nicht" },
            { label: "Aktivster Tag", a: ra.topDay ? `${dayLabel(ra.topDay.day)} · ${duration(ra.topDay.minutes * 60)}` : "–", b: rb.topDay ? `${dayLabel(rb.topDay.day)} · ${duration(rb.topDay.minutes * 60)}` : "–" },
          ]}
        />
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ Fortschritte */

export function AdvSection({ d }: { d: CompareData }) {
  const ad = d.adv;
  if (!ad.countA && !ad.countB) return null;
  const list = (l: CompareData["adv"]["onlyA"]) =>
    l.length ? (
      <ul className="cmp-adv">
        {l.slice(0, 10).map((x) => (
          <li key={x.id}>
            {x.title} {x.rare > 0 && <small className="muted">· {num(x.rare)} von {num(ad.players)} Spielern</small>}
          </li>
        ))}
        {l.length > 10 && <li className="muted">und {num(l.length - 10)} weitere</li>}
      </ul>
    ) : (
      <p className="muted">Keine.</p>
    );
  return (
    <Section tone="paper" wrap="stack">
      <h2 className="t-3 cmp-h">
        <Icon.star width={22} height={22} aria-hidden="true" /> Fortschritte
      </h2>
      <dl className="grid st-figs">
        <Link href={`/fortschritte?spieler=${encodeURIComponent(d.a.id)},${encodeURIComponent(d.b.id)}#rennen`} prefetch={false} className="box st-fig" data-tone="white">
          <dt>Gemeinsam</dt>
          <dd className="num">{num(ad.shared)}</dd>
          <p className="muted cmp-fig__note">
            {d.a.name} {num(ad.countA)} · {d.b.name} {num(ad.countB)}
          </p>
        </Link>
        <Link href={`/fortschritte?spieler=${encodeURIComponent(d.a.id)},${encodeURIComponent(d.b.id)}#rennen`} prefetch={false} className="box st-fig" data-tone="white">
          <dt>Wer war zuerst?</dt>
          <dd className="num cmp-score--small">
            <span data-side="a">{num(ad.firstA)}</span> : <span data-side="b">{num(ad.firstB)}</span>
          </dd>
          <p className="muted cmp-fig__note">Bei gemeinsamen Fortschritten mit bekanntem Zeitpunkt</p>
        </Link>
      </dl>
      <div className="cmp-two">
        <div className="box" data-tone="white">
          <h3 className="eyebrow">Nur {d.a.name} · seltenste zuerst</h3>
          {list(ad.onlyA)}
        </div>
        <div className="box" data-tone="white">
          <h3 className="eyebrow">Nur {d.b.name} · seltenste zuerst</h3>
          {list(ad.onlyB)}
        </div>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ Miteinander auf dem Server */

const PAIR_VERB: Partial<Record<string, string>> = {
  death: "Getötet",
  subscription_gift: "Subs verschenkt",
};

export function TogetherSection({ d }: { d: CompareData }) {
  const { a, b, together: t } = d;
  const types = [...new Set(d.pairEvents.map((p) => p.type))].filter((ty) => ty !== "chat" && ty !== "raid");
  const countOf = (ty: string, side: "a" | "b") => d.pairEvents.find((p) => p.type === ty && p.from === side)?.count ?? 0;
  return (
    <Section tone="white" wrap="stack">
      <h2 className="t-3 cmp-h">
        <Icon.server width={22} height={22} aria-hidden="true" /> Miteinander auf dem Server
      </h2>
      <dl className="grid st-figs">
        <Link href={`/zeitstrahl?spieler=${encodeURIComponent(a.id)},${encodeURIComponent(b.id)}`} prefetch={false} className="box st-fig" data-tone="paper">
          <dt>Gemeinsam online</dt>
          <dd className="num">{t.seconds > 0 ? duration(t.seconds) : "–"}</dd>
          <p className="muted cmp-fig__note">
            {t.sessions > 0 ? `in ${num(t.sessions)} Sessions von ${a.name}` : "Nie gleichzeitig gesehen"}
            {t.now ? " · gerade beide online" : ""}
          </p>
        </Link>
        <Link href={`/zeitstrahl?spieler=${encodeURIComponent(a.id)},${encodeURIComponent(b.id)}`} prefetch={false} className="box st-fig" data-tone="paper">
          <dt>Anteil der Online-Zeit</dt>
          <dd className="num">
            {percent(t.shareA)} <span className="muted">/</span> {percent(t.shareB)}
          </dd>
          <p className="muted cmp-fig__note">
            So viel seiner Zeit war der andere dabei ({a.name} / {b.name})
          </p>
        </Link>
        <Link href={`${playerHref(a.id)}?teil=chronik#b-with`} prefetch={false} className="box st-fig" data-tone="paper">
          <dt>Platz als Mitspieler</dt>
          <dd className="num">
            {t.placeInA ? `#${t.placeInA}` : "–"} <span className="muted">/</span> {t.placeInB ? `#${t.placeInB}` : "–"}
          </dd>
          <p className="muted cmp-fig__note">
            {b.name} bei {a.name} / {a.name} bei {b.name}, nach gemeinsamer Zeit
          </p>
        </Link>
      </dl>
      <div className="cmp-two">
        {types.length > 0 ? (
          <div className="box" data-tone="paper">
            <SideTable
              d={d}
              head={[`${a.name} → ${b.name}`, `${b.name} → ${a.name}`]}
              rows={types.map((ty) => ({ label: PAIR_VERB[ty] ?? EVENT_META[ty].label, a: num(countOf(ty, "a")), b: num(countOf(ty, "b")) }))}
            />
          </div>
        ) : (
          <p className="muted">Keine Kills oder Abo-Geschenke zwischen beiden erfasst.</p>
        )}
        <div className="box" data-tone="paper">
          <h3 className="eyebrow">Zwischen beiden</h3>
          <div className="cmp-feed">
            <EventFeed events={d.recent} empty="Noch keine Raids, Kills, Geschenke oder Nachrichten zwischen beiden erfasst." />
          </div>
        </div>
      </div>
    </Section>
  );
}
