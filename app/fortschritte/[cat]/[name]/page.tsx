import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { AdvIcon } from "@/components/AdvIcon";
import { SOURCE_ICON } from "@/components/advSourceIcons";
import { Fig } from "@/components/Fig";
import { Head } from "@/components/Head";
import { PageHead } from "@/components/PageHead";
import { PlayerMemory } from "@/components/PlayerMemory";
import { Section } from "@/components/Section";
import { ShowMore } from "@/components/ShowMore";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { EVENT_DETAIL_BASE } from "@/lib/events/events";
import { ADVANCEMENTS, ADV_BY_ID, ADV_CATEGORIES, ADV_SOURCE_HINT, ADV_SOURCE_LABEL, advHref, type AdvSource } from "@/lib/players/advancements";
import { advTime, getAdvancementDetail } from "@/lib/players/playerAdvancements";
import { dMonTimeFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import "../../fortschritte.css";

/**
 * Ein Fortschritt (/fortschritte/<Kategorie>/<Name>, Links aus dem Baum im Profil und auf /fortschritte): wer ihn hat,
 * je Quelle (Feed, Event-Rangliste, Ingame-Chat, abgeleitet, vermutet) mit Zeitpunkt und Ereignis, wer noch nicht.
 * ?spieler= hebt einen Spieler hervor. Erklärungen nur als Tooltip.
 */

const FRAME_LABEL = { task: "Fortschritt", goal: "Ziel", challenge: "Herausforderung" } as const;
const ORDER: AdvSource[] = ["feed", "event", "chat", "implied", "guess"];

const advOf = (cat: string, name: string) => ADV_BY_ID.get(`minecraft:${cat}/${name}`);

export async function generateMetadata(props: PageProps<"/fortschritte/[cat]/[name]">): Promise<Metadata> {
  const { cat, name } = await props.params;
  const a = advOf(cat, name);
  return a ? { title: `${a.title} · Fortschritte`, description: a.desc } : { title: "Fortschritt" };
}

async function Inner(props: PageProps<"/fortschritte/[cat]/[name]">) {
  const [{ cat, name }, sp, { state }] = await Promise.all([props.params, props.searchParams, loadTracker()]);
  const a = advOf(cat, name);
  if (!a) notFound();
  const { rows, open, eventTotal } = await getAdvancementDetail(a.id, state.players);
  const P = (id: string) => state.players[id];
  const sel = typeof sp.spieler === "string" && P(sp.spieler) ? sp.spieler : null;
  const parent = a.parent ? ADV_BY_ID.get(a.parent) : null;
  const kids = ADVANCEMENTS.filter((x) => x.parent === a.id);
  const catLabel = ADV_CATEGORIES.find((c) => c.key === a.cat)?.label ?? a.cat;
  const by = new Map<AdvSource, typeof rows>(ORDER.map((k) => [k, rows.filter((r) => r.src === k)]));
  const sure = rows.filter((r) => r.src !== "guess").length;
  const total = rows.length + open.length;
  const first = rows.find((r) => advTime(r.s) !== undefined);
  const mine = sel ? rows.find((r) => r.id === sel) : undefined;
  const who = (id: string) => (
    <Link href={playerHref(id)} className="fs-who">
      <Head id={id} uuid={P(id)?.uuid ?? undefined} name={P(id)?.name ?? id} size={22} decorative /> {P(id)?.name ?? id}
    </Link>
  );

  return (
    <>
      <PageHead eyebrow={<Link href={`/fortschritte?kategorie=${a.cat}${sel ? `&spieler=${encodeURIComponent(sel)}` : ""}#baum`}>Fortschritte · {catLabel}</Link>} title={a.title}>
        <p className="lead fs-adv-head">
          <span className={`fs-adv-icon fs-adv-icon--${a.frame}`} title={FRAME_LABEL[a.frame]}>
            <AdvIcon index={a.icon} size={48} />
          </span>
          <span>{a.desc}</span>
        </p>
        <p className="fs-adv-tree">
          {parent && (
            <Link href={advHref(parent.id, sel)} title="Vorgänger">
              ← <AdvIcon index={parent.icon} size={20} /> {parent.title}
            </Link>
          )}
          {kids.map((k) => (
            <Link key={k.id} href={advHref(k.id, sel)} title="Nachfolger">
              <AdvIcon index={k.icon} size={20} /> {k.title} →
            </Link>
          ))}
        </p>
      </PageHead>

      <Section tone="ink" tight>
        <PlayerMemory value={sel} known={[...rows.map((r) => r.id), ...open]} />
        <dl className="grid st-figs">
          <Fig tone="white" label="Sicher" href="#wer" unit={`von ${num(total)}`} hint="Feed, Event-Rangliste, Ingame-Chat oder abgeleitet">
            {num(sure)}
          </Fig>
          <Fig tone="white" label="Vermutet" href="#wer" hint={ADV_SOURCE_HINT.guess}>
            {num(by.get("guess")!.length)}
          </Fig>
          <Fig tone="white" label="Als Erster" href={first ? (first.s.ev && EVENT_DETAIL_BASE ? `${EVENT_DETAIL_BASE}/${encodeURIComponent(first.s.ev)}` : playerHref(first.id)) : undefined} unit={first ? dMonTimeFmt.format(advTime(first.s)!) : undefined}>
            {first ? (P(first.id)?.name ?? first.id) : "–"}
          </Fig>
          {mine || sel ? (
            <Fig tone="white" label={P(sel!)?.name ?? sel!} href={`/fortschritte?kategorie=${a.cat}&spieler=${encodeURIComponent(sel!)}#baum`} hint={mine ? ADV_SOURCE_HINT[mine.src] : "Noch nicht gesehen"}>
              {mine ? ADV_SOURCE_LABEL[mine.src] : "–"}
            </Fig>
          ) : (
            <Fig tone="white" label="Event-Rangliste" href="#wer" hint="Laut offizieller Rangliste des Nether-/End-Events mindestens so viele">
              {eventTotal ? num(eventTotal) : "–"}
            </Fig>
          )}
        </dl>
      </Section>

      <Section title="Wer ihn hat" id="wer" tone="paper">
        <div className="fs-src-cols">
          {ORDER.map((k) => {
            const list = by.get(k)!;
            if (!list.length) return null;
            const Icon = SOURCE_ICON[k];
            return (
              <div key={k} className={`box fs-src fs-src--${k}`} data-tone="white">
                <h3 className="t-3" title={ADV_SOURCE_HINT[k]}>
                  <Icon size={18} aria-hidden /> {ADV_SOURCE_LABEL[k]} <span className="muted num">{num(list.length)}</span>
                </h3>
                <ShowMore height={420} label="Spieler">
                  <ol className="fs-src__list">
                    {list.map((r) => {
                      const t = advTime(r.s);
                      const ev = r.s.ev && EVENT_DETAIL_BASE ? `${EVENT_DETAIL_BASE}/${encodeURIComponent(r.s.ev)}` : null;
                      const why = r.s.guess ?? r.s.implied ?? r.s.chatNote;
                      return (
                        <li key={r.id} className={r.id === sel ? "is-sel" : undefined} title={why}>
                          {who(r.id)}
                          {t !== undefined && <span className="muted">{dMonTimeFmt.format(t)}</span>}
                          {ev && (
                            <Link href={ev} className="fs-src__ev" title="Ereignis">
                              Ereignis
                            </Link>
                          )}
                          {r.s.href && (
                            <a href={r.s.href} target="_blank" rel="noopener noreferrer" className="fs-src__ev" title="Stelle im VOD">
                              VOD <ExternalLink size={12} aria-hidden />
                            </a>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </ShowMore>
              </div>
            );
          })}
          {open.length > 0 && (
            <div className="box fs-src fs-src--open" data-tone="white">
              <h3 className="t-3" title="Weder gemeldet, gelesen noch vermutet">
                Noch nicht <span className="muted num">{num(open.length)}</span>
              </h3>
              <ShowMore height={420} label="Spieler">
                <p className="fs-src__heads">
                  {open
                    .sort((x, y) => (P(x)?.name ?? x).localeCompare(P(y)?.name ?? y, "de"))
                    .map((id) => (
                      <Link key={id} href={playerHref(id)} title={P(id)?.name ?? id} className={id === sel ? "is-sel" : undefined}>
                        <Head id={id} uuid={P(id)?.uuid ?? undefined} name={P(id)?.name ?? id} size={28} decorative />
                      </Link>
                    ))}
                </p>
              </ShowMore>
            </div>
          )}
        </div>
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/fortschritte/[cat]/[name]">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Fortschritte" title="Fortschritt" figs={4} />}>
      <Inner {...props} />
    </Suspense>
  );
}
