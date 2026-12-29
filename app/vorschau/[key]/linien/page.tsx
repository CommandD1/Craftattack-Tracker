import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { DayPicker } from "@/components/DayPicker";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { previewGate } from "@/lib/preview/preview";
import { getStoryline, SLOTS } from "@/lib/preview/storyline";
import { loadVoicePublicIndex } from "@/lib/voice/voiceSummary";
import { isValidDay } from "@/lib/core/days";
import { num } from "@/lib/ui/format";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { getState } from "@/lib/core/store";
import { StoryChart } from "./StoryChart";
import "./linien.css";

export const metadata: Metadata = { title: "Gemeinsam-Linien" };

async function Inner(props: PageProps<"/vorschau/[key]/linien">) {
  const root = await previewGate(props.params);
  const [sp, index] = await Promise.all([props.searchParams, loadVoicePublicIndex()]);
  const days = (index?.days ?? []).map((d) => d.day).sort();
  const day = isValidDay(sp.tag) && days.includes(sp.tag) ? sp.tag : days.at(-1);
  const base = `${root}/linien`;
  const data = day ? await getStoryline(day) : null;
  const spieler = typeof sp.spieler === "string" ? sp.spieler : null;
  const hrefs = Object.fromEntries(days.map((d) => [d, `${base}?tag=${d}${spieler ? `&spieler=${encodeURIComponent(spieler)}` : ""}`]));
  const state = await getState();
  const pick = (data?.players ?? [])
    .map((p) => ({ id: p.id, name: p.name, uuid: state.players[p.id]?.uuid ?? undefined, alias: state.players[p.id]?.twitchLogin ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const selIdx = data && spieler ? data.players.findIndex((p) => p.id === spieler) : -1;
  const together = data ? data.g.reduce((s, row) => s + row.filter((v) => v >= 0).length, 0) * 5 : 0;
  const onMin = data ? data.g.reduce((s, row) => s + row.filter((v) => v > -2).length, 0) * 5 : 0;
  const biggest = data ? Math.max(0, ...data.g[0].map((_, k) => Math.max(0, ...data.groups.map((_, gi) => data.g.filter((row) => row[k] === gi).length)))) : 0;

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Gemeinsam-Linien" tone="diamond">
        <p className="lead">Ein Tag, jeder Spieler eine Linie. Wer zusammen ist, läuft nebeneinander.</p>
      </PageHead>
      <Section tone="paper">
        <div className="sl-bar">
          {day && <DayPicker hrefs={hrefs} day={day} />}
          {day && pick.length > 0 && <PlayerPickNav players={pick} value={selIdx >= 0 ? spieler : null} base={`${base}?tag=${day}`} />}
        </div>
        {!data ? (
          <p>Keine Daten für diesen Tag.</p>
        ) : (
          <>
            <dl className="grid st-figs st-figs--4">
              <Fig label="Spieler" tone="grass" hint={`${num(data.alone)} weitere online, aber nie in einer Gruppe (ohne Linie)`}>{num(data.players.length)}</Fig>
              <Fig label="Zusammen" tone="diamond" unit="%" hint="Anteil der Online-Zeit in einer Gruppe">
                {num(onMin ? Math.round((together / onMin) * 100) : 0)}
              </Fig>
              <Fig label="Größte Gruppe" tone="amethyst">{num(biggest)}</Fig>
              <Fig label="Online gesamt" tone="gold" unit="h">{num(Math.round(onMin / 60))}</Fig>
            </dl>
            <StoryChart players={data.players} g={data.g} groups={data.groups} sel={selIdx >= 0 ? selIdx : null} />
            <ul className="sl-legend" aria-label="Legende">
              <li><i className="sl-k sl-k--grp" /> Farbe = eine Gruppe (Voicechat oder nah beieinander)</li>
              <li><i className="sl-k sl-k--tie" /> wer gerade zusammen ist</li>
              <li><i className="sl-k sl-k--0" /> allein online</li>
            </ul>
            <Explain>
              Nur Spieler, die an dem Tag mindestens 15 Minuten in einer Gruppe waren. Linien bewegen sich nicht; häufige Partner stehen nebeneinander.
              Zusammen = dieselbe Voicechat-Gruppe oder höchstens 48 Blöcke auseinander in derselben Dimension, je {1440 / SLOTS} Minuten.
              Beides ist nur sichtbar, solange jemand mit Voicechat- bzw. Koordinatenanzeige live war; ohne Band heißt also nicht sicher allein.
            </Explain>
          </>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/linien">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
