import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { VoiceGroupsTimeline } from "@/components/VoiceGroupsTimeline";
import { VoicePlayerPick } from "@/components/VoicePlayerPick";
import { VoiceSubNav } from "@/components/VoiceSubNav";
import { loadTracker } from "@/lib/data";
import { isVoiceDay, loadVoicePublicIndex } from "@/lib/voiceSummary";
import "../voicechat.css";
import "./zeitstrahl.css";

export const metadata: Metadata = {
  title: "Voicechat-Zeitstrahl",
  description: "Wer war wann mit wem im Voicechat? Gruppen je Spieltag als Zeitstrahl, mit Sprung ins VOD.",
};

const dayLabel = (d: string) => new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
const BASE = "/voicechat/zeitstrahl";

/** Öffentlicher Voicechat-Zeitstrahl: je Spieltag die Gruppen aller Spieler, filterbar nach Spieler (lib/voiceSummary.ts) */
async function Inner({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, index, { state }] = await Promise.all([searchParams, loadVoicePublicIndex(), loadTracker()]);
  const known = (id: string) => Boolean(state.players[id]);
  const player = typeof sp.spieler === "string" && known(sp.spieler) && index?.minutes[sp.spieler] ? sp.spieler : null;
  const mine = player ? (index?.minutes[player] ?? {}) : null;
  // mit Spieler: nur seine Tage; ohne Tag-Angabe der letzte Tag (mit Spieler: sein letzter)
  const days = (index?.days ?? []).filter((d) => !mine || mine[d.day]);
  const wanted = typeof sp.tag === "string" && isVoiceDay(sp.tag) ? sp.tag : null;
  const day = days.find((d) => d.day === wanted)?.day ?? days.at(-1)?.day ?? null;
  const names: Record<string, string> = {};
  for (const id of Object.keys(index?.minutes ?? {})) names[id] = state.players[id]?.name ?? id;
  const pick = Object.keys(index?.minutes ?? {})
    .filter(known)
    .map((id) => ({ id, name: state.players[id].name, uuid: state.players[id].uuid }));
  const q = (d: string | null, p: string | null) => {
    const u = new URLSearchParams();
    if (d) u.set("tag", d);
    if (p) u.set("spieler", p);
    const s = u.toString();
    return s ? `${BASE}?${s}` : BASE;
  };
  const total = (d: string) => (mine ? mine[d] : days.find((x) => x.day === d)?.minutes) ?? 0;

  return (
    <>
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">
            Community · <Link href="/voicechat">Voicechat</Link>
          </p>
          <h1 className="t-1">Voicechat-Zeitstrahl</h1>
          <p className="lead">
            Wer war wann mit wem in einer Gruppe von Simple Voice Chat, je Spieltag (06:00 bis 06:00). Jede Gruppe hat ihre Farbe, solange sie zusammenbleibt. Ein
            Klick auf einen Balken markiert die Stelle und führt ins VOD.
          </p>
          <VoiceSubNav current="zeitstrahl" />
        </div>
      </section>
      <section className="block block--tight">
        <div className="wrap stack">
          {!index || !day ? (
            <p>Noch keine Daten.</p>
          ) : (
            <>
              <div className="vg-filter">
                <VoicePlayerPick players={pick} value={player} base={q(wanted, null)} />
                {player && (
                  <Link className="btn btn--small" data-tone="white" href={`/spieler/${encodeURIComponent(player)}`}>
                    Spielerseite
                  </Link>
                )}
              </div>
              <nav className="vg-days" aria-label="Tag">
                {days.map((d) => (
                  <Link key={d.day} href={q(d.day, player)} aria-current={d.day === day ? "page" : undefined} title={`${Math.round(total(d.day) / 6) / 10} h in Gruppen`}>
                    {dayLabel(d.day)}
                  </Link>
                ))}
              </nav>
              <VoiceGroupsTimeline key={`${day}-${player}`} day={day} players={names} player={player} hrefFor={q(day, null)} />
            </>
          )}
        </div>
      </section>
    </>
  );
}

export default function Page(props: PageProps<"/voicechat/zeitstrahl">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Community" title="Voicechat-Zeitstrahl" figs={0} />}>
      <Inner searchParams={props.searchParams} />
    </Suspense>
  );
}
