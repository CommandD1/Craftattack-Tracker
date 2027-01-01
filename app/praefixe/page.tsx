import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarRange, ChartLine, Repeat, Tag, Users } from "lucide-react";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { ShowMore } from "@/components/ShowMore";
import { Head } from "@/components/Head";
import { PrefixTag } from "@/components/PrefixTag";
import { loadTracker } from "@/lib/core/data";
import { dayDm, getPrefixHistory, isClan, prefixGroups } from "@/lib/players/prefixHistory";
import { playerHref } from "@/lib/ui/playerHref";
import { num } from "@/lib/ui/format";
import "./praefixe.css";

export const metadata: Metadata = {
  title: "Präfixe",
  description: "Welche Präfixe die Spieler auf Craft Attack 14 im Ingame-Chat tragen ([GHG], [TITAN] …): Gruppen, Mitglieder und Wechsel.",
};

/**
 * Präfixe im Ingame-Chat als Gruppen: Karten je Präfix (Mitglieder jetzt und früher), Zeitleiste je Spieler und die
 * Wechsel. Daten: lib/players/prefixHistory.ts (aus den Stream-Aufnahmen gelesen, Standards von Hand).
 */
async function Inner() {
  const [{ state }, h] = await Promise.all([loadTracker(), getPrefixHistory()]);
  if (!h)
    return (
      <>
        <PageHead eyebrow="Community" title="Präfixe" />
        <Section>
          <p>Noch keine Präfix-Daten.</p>
        </Section>
      </>
    );
  const P = (id: string) => state.players[id];
  const groups = [...prefixGroups(h)].filter(([id]) => h.styles[id]).sort((a, b) => b[1].filter((m) => m.now).length - a[1].filter((m) => m.now).length || b[1].length - a[1].length);
  const changes = Object.entries(h.players)
    .flatMap(([player, list]) => list.slice(1).map((s, i) => ({ player, day: s.from, from: list[i].prefix, to: s.prefix })))
    .filter((c) => P(c.player))
    .sort((a, b) => b.day.localeCompare(a.day));
  // Zeitleiste: alle Tage der Daten, Spieler nach aktuellem Präfix gruppiert
  const rows = Object.entries(h.players)
    .filter(([id]) => P(id))
    .sort((a, b) => (a[1].at(-1)?.prefix ?? "~").localeCompare(b[1].at(-1)?.prefix ?? "~") || P(a[0])!.name.localeCompare(P(b[0])!.name, "de"));
  const first = rows.reduce((m, [, l]) => (l[0].from < m ? l[0].from : m), h.until ?? "9999");
  const t0 = Date.parse(`${first}T12:00:00Z`);
  const t1 = Date.parse(`${h.until}T12:00:00Z`) + 86_400_000;
  const pos = (d: string, end = false) => ((Date.parse(`${d}T12:00:00Z`) + (end ? 86_400_000 : 0) - t0) / (t1 - t0)) * 100;
  const tag = (id: string | null) => (id && h.styles[id] ? <PrefixTag p={h.styles[id]} /> : <span className="pf-none">ohne</span>);

  return (
    <>
      <PageHead eyebrow="Community" title="Präfixe">
        <p className="lead">Wer im Ingame-Chat welches Präfix trägt – und wann es wechselt.</p>
      </PageHead>
      {/* Kennzahlen als schmale Reihe wie auf Verbindungen */}
      <Section tight>
        <ul className="cfigs" aria-label="Kennzahlen">
          <li data-tone="gold"><a href="#gruppen" title="Verschiedene Präfixe"><Tag className="cfigs__ic" width={16} height={16} aria-hidden /> <b className="num">{num(groups.length)}</b> <span>Präfixe</span></a></li>
          <li data-tone="diamond"><a href="#zeitleiste" title="Spieler, bei denen ein Präfix gelesen wurde"><Users className="cfigs__ic" width={16} height={16} aria-hidden /> <b className="num">{num(rows.length)}</b> <span>Spieler mit Präfix</span></a></li>
          <li data-tone="redstone"><a href="#wechsel" title="Ein Wechsel zählt erst, wenn das neue Präfix an zwei Spieltagen in Folge gelesen wurde"><Repeat className="cfigs__ic" width={16} height={16} aria-hidden /> <b className="num">{num(changes.length)}</b> <span>Wechsel</span></a></li>
        </ul>
      </Section>

      <Section title="Gruppen" id="gruppen">
        <ul className="pf-cards">
          {groups.map(([id, members]) => {
            const now = members.filter((m) => m.now).sort((a, b) => b.seen - a.seen);
            const before = members.filter((m) => !m.now && !now.some((x) => x.player === m.player));
            return (
              <li key={id} id={id} className="pf-card">
                <div className="pf-card__head">
                  <Link href={`/praefixe/${id}`} className="pf-card__go" title={isClan(h.styles[id].text) ? "Auswertung des Clans" : "Mitglieder"}>
                    <PrefixTag p={h.styles[id]} /> <ChartLine size={16} aria-hidden />
                  </Link>
                  <span className="pf-card__n" title="tragen es zuletzt / insgesamt">
                    <Users size={14} aria-hidden /> {num(now.length)}
                    {before.length > 0 && <span className="muted"> / {num(now.length + before.length)}</span>}
                  </span>
                </div>
                <ul className="pf-heads">
                  {[...now, ...before].map((m) => (
                    <li key={m.player} data-old={!m.now || undefined}>
                      <Link href={playerHref(m.player)} title={`${P(m.player)?.name ?? m.player} · ${dayDm(m.from)}–${dayDm(m.to)}${m.now ? "" : " (früher)"}`}>
                        <Head id={m.player} uuid={P(m.player)?.uuid} name={P(m.player)?.name ?? m.player} size={32} src={32} decorative />
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Zeitleiste" id="zeitleiste">
        <ShowMore height={700} label="Spieler">
        <div className="pf-tl" role="table" aria-label="Präfix je Spieler über die Season">
          <div className="pf-tl__axis" aria-hidden>
            <span>{dayDm(first)}</span>
            <CalendarRange size={14} />
            <span>{dayDm(h.until!)}</span>
          </div>
          {rows.map(([id, list]) => (
            <div key={id} className="pf-tl__row" role="row">
              <Link className="pf-tl__who" href={playerHref(id)} role="rowheader">
                <Head id={id} uuid={P(id)?.uuid} name={P(id)!.name} size={18} src={32} decorative /> {P(id)!.name}
              </Link>
              <div className="pf-tl__bar" role="cell">
                {list.map((s) =>
                  s.prefix && h.styles[s.prefix] ? (
                    <span
                      key={s.from}
                      className="pf-tl__seg"
                      style={{ left: `${pos(s.from)}%`, width: `${Math.max(0.6, pos(s.to, true) - pos(s.from))}%`, background: h.styles[s.prefix].color }}
                      title={`[${h.styles[s.prefix].text}] ${dayDm(s.from)}–${dayDm(s.to)} · an ${num(s.seen)} Tagen gelesen`}
                    />
                  ) : null,
                )}
              </div>
            </div>
          ))}
        </div>
        </ShowMore>
      </Section>

      {changes.length > 0 && (
        <Section title="Wechsel" id="wechsel">
          <ShowMore height={600} label="Wechsel">
          <ol className="pf-changes">
            {changes.map((c) => (
              <li key={`${c.player}-${c.day}`}>
                <span className="muted num">{dayDm(c.day)}</span>
                <Link href={playerHref(c.player)}>
                  <Head id={c.player} uuid={P(c.player)?.uuid} name={P(c.player)!.name} size={20} src={32} decorative /> {P(c.player)!.name}
                </Link>
                {tag(c.from)}
                <ArrowRight size={14} aria-hidden />
                {tag(c.to)}
              </li>
            ))}
          </ol>
          </ShowMore>
        </Section>
      )}
      <Section tight>
        <p className="muted pf-note">Gelesen aus den Stream-Aufnahmen: bekannt sind nur Tage, an denen jemand in einem gescannten Stream geschrieben hat; dazwischen gilt das zuletzt gelesene Präfix.</p>
      </Section>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Community" title="Präfixe" figs={3} />}>
      <Inner />
    </Suspense>
  );
}
