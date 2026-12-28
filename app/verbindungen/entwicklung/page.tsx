import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Explain } from "@/components/Explain";
import { Head } from "@/components/Head";
import { PageHead } from "@/components/PageHead";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { groupHue } from "@/lib/community/groupActivity";
import { getGroupActivity } from "@/lib/community/groupActivityData";
import { loadTracker } from "@/lib/core/data";
import { utcDayFmt } from "@/lib/ui/dateFormats";
import { GroupTabs } from "../GroupTabs";
import { DayFlow } from "./DayFlow";
import "./gruppen.css";

export const metadata: Metadata = { title: "Gruppen Tag für Tag" };

async function Inner(props: PageProps<"/verbindungen/entwicklung">) {
  await connection();
  const [sp, { state }, v] = await Promise.all([props.searchParams, loadTracker(), getGroupActivity()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const homeOf = new Map(v.groups.flatMap((g, i) => g.members.map((id) => [id, i] as const)));
  const ids = [...new Set(v.flow.flat(2))].sort((a, b) => name(a).localeCompare(name(b), "de"));
  const ix = new Map(ids.map((id, i) => [id, i]));
  const pick = ids.filter((id) => state.players[id]).map((id) => ({ id, name: name(id), uuid: state.players[id].uuid, alias: state.players[id].twitchLogin ?? null }));
  const player = typeof sp.spieler === "string" && ix.has(sp.spieler) ? sp.spieler : null;

  return (
    <>
      <PageHead eyebrow="Community" title="Gruppen Tag für Tag" tone="amethyst">
        <p className="lead">
          Wer war an welchem Tag mit wem zusammen?{" "}
          <Explain>
            Jede Linie ist ein Spieler, jeder Balken eine Gruppe dieses Tages. Die Farbe zeigt die feste Gruppe über die ganze Staffel: Gemischte Farben in einem Balken heißen, dass sich Gruppen getroffen haben. Eine Linie endet, wenn der Spieler am
            nächsten Tag keinen Kontakt hatte. Kontakt: ein Raid, mindestens 5 Nachrichten im Twitch-Chat des anderen oder mindestens 15 Minuten zusammen. Derselbe Clantag stärkt einen Kontakt, ist aber selbst keiner. Voicechat ist nur bekannt, wenn ihn ein Stream zeigte.
          </Explain>
        </p>
      </PageHead>
      <Section tone="paper">
        <GroupTabs value="entwicklung" player={player} />
        <div className="df-top">
          <PlayerPickNav players={pick} value={player} base="/verbindungen/entwicklung" label="Spieler verfolgen" />
        </div>
        {v.days.length === 0 ? (
          <p>Noch keine Daten.</p>
        ) : (
          <>
            <DayFlow
              key={player ?? ""}
              days={v.days.map((d) => utcDayFmt.format(new Date(`${d}T00:00:00Z`)))}
              missing={v.missing}
              flow={v.flow.map((groups) => groups.map((g) => g.map((id) => ix.get(id)!)))}
              players={ids.map((id) => ({ name: name(id), color: groupHue(homeOf.get(id) ?? -1) }))}
              selected={player ? ix.get(player)! : null}
            />
            <div className="df-legend" aria-label="Farben der festen Gruppen">
              {v.groups.map((g, i) => (
                <Link key={g.members[0]} href={`/verbindungen/aktivitaet?spieler=&gruppe=${encodeURIComponent(g.members[0])}`} prefetch={false} style={{ "--ga-c": groupHue(i) } as CSSProperties} title={g.members.map(name).join(", ")}>
                  {g.members.slice(0, 3).map((id) => (
                    <Head key={id} id={id} uuid={state.players[id]?.uuid} name={name(id)} size={22} src={44} />
                  ))}
                  {g.members.length > 3 && <span>+{g.members.length - 3}</span>}
                </Link>
              ))}
              <span className="df-none">ohne feste Gruppe</span>
            </div>
          </>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/verbindungen/entwicklung">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
