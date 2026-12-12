import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { DayPicker } from "@/components/DayPicker";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { loadAllSessions } from "@/lib/players/sessions";
import { loadVoicePublicIndex, readVoicePublicDay, type VoicePublicDay } from "@/lib/voice/voiceSummary";
import { Wabern, type WabernData } from "./Wabern";
import "./wabern.css";

export const metadata: Metadata = { title: "Wabern" };

const nowMs = () => Date.now();

/** Lücken bis zu so vielen Minuten in derselben Gruppe werden geschlossen (Lesepausen der Texterkennung) */
const GAP = 5;

/**
 * Zeitstrahl als Gewusel: Köpfe erscheinen auf einem Kreis, solange der Spieler online ist, und finden sich zu
 * Grüppchen zusammen, solange sie in derselben Voicechat-Gruppe sind. Ein Spieltag (06:00–06:00) aus voice-public.
 */
async function Inner(props: PageProps<"/vorschau/[key]/wabern">) {
  const root = await previewGate(props.params);
  const [sp, index, { state }, sessions] = await Promise.all([props.searchParams, loadVoicePublicIndex(), loadTracker(), loadAllSessions()]);
  const days = index?.days ?? [];
  // Ohne Wahl: der Tag mit den meisten Gruppen
  const day = days.find((d) => d.day === sp.tag)?.day ?? days.reduce<(typeof days)[number] | null>((a, b) => (!a || b.groups > a.groups ? b : a), null)?.day;
  const raw = day ? await readVoicePublicDay(day) : null;
  const file = raw ? (JSON.parse(raw) as VoicePublicDay) : null;

  let data: WabernData | null = null;
  if (file) {
    const t0 = file.start * 1000;
    const t1 = t0 + 24 * 3_600_000;
    const now = nowMs();
    const online: WabernData["online"] = {};
    for (const s of sessions) {
      const a = Date.parse(s.start);
      const b = s.end ? Date.parse(s.end) : now;
      if (b <= t0 || a >= t1) continue;
      (online[s.player] ??= []).push([Math.max(0, Math.floor((a - t0) / 60_000)), Math.min(1440, Math.ceil((b - t0) / 60_000))]);
    }
    // Kurze Lücken zwischen zwei Sitzungen schließen, sonst blinken Köpfe bei schnellem Abspielen
    for (const list of Object.values(online)) {
      list.sort((x, y) => x[0] - y[0]);
      for (let k = list.length - 1; k > 0; k--)
        if (list[k][0] - list[k - 1][1] <= GAP) {
          list[k - 1][1] = Math.max(list[k - 1][1], list[k][1]);
          list.splice(k, 1);
        }
    }
    const voice: WabernData["voice"] = {};
    for (const [p, list] of Object.entries(file.rows)) {
      const out: [number, number, number][] = [];
      for (const [a, b, g] of [...list].sort((x, y) => x[0] - y[0])) {
        const last = out.at(-1);
        if (last && last[2] === g && a - last[1] <= GAP) last[1] = Math.max(last[1], b + 1);
        else out.push([a, b + 1, g]);
      }
      voice[p] = out;
    }
    const ids = [...new Set([...Object.keys(online), ...Object.keys(voice)])].filter((id) => state.players[id]);
    ids.sort((a, b) => state.players[a]!.name.localeCompare(state.players[b]!.name, "de"));
    data = {
      day: file.day,
      start: t0,
      players: ids.map((id) => ({ id, name: state.players[id]!.name, uuid: state.players[id]!.uuid ?? null })),
      online: Object.fromEntries(ids.filter((id) => online[id]).map((id) => [id, online[id]!])),
      voice: Object.fromEntries(ids.filter((id) => voice[id]).map((id) => [id, voice[id]!])),
      colors: file.colors,
    };
  }
  const hrefs = Object.fromEntries(days.map((d) => [d.day, `${root}/wabern?tag=${d.day}`]));

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Wabern">
        <p className="lead">
          Der Zeitstrahl als Gewusel: Wer online kommt, taucht am Rand auf, wer offline geht, läuft nach außen davon. Wer in derselben
          Voicechat-Gruppe ist, sitzt zusammen in einer Blase; wer gerade nichts vorhat, spielt außen auf dem Ring. Alle Wege sind für den
          ganzen Tag vorausgeplant.
        </p>
      </PageHead>
      <Section tight>
        {day && <DayPicker hrefs={hrefs} day={day} />}
        {data ? <Wabern key={data.day} data={data} /> : <p>Noch keine Voicechat-Daten (scripts/chat/export-voice-public.mjs im Videoprojekt).</p>}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/wabern">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Wabern" />}>
      <Inner {...props} />
    </Suspense>
  );
}
