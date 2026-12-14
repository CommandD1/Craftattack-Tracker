import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { Head } from "@/components/Head";
import { Explain } from "@/components/Explain";
import { loadTracker } from "@/lib/core/data";
import { getDb } from "@/lib/core/db";
import { dayKey } from "@/lib/core/days";
import { SEASON_START_MS } from "@/lib/core/season";
import type { BoardKey } from "@/lib/core/types";
import { getAllSessions } from "@/lib/players/sessions";
import { playtimeOf } from "@/lib/players/playtime";
import { getTwitchPage } from "@/lib/twitch/twitchPage";
import { loadVoicePublicIndex } from "@/lib/voice/voiceSummary";
import { loadChatIndex } from "@/lib/chat/ingameChat";
import { playerHref } from "@/lib/ui/playerHref";
import { boardValue, duration, num } from "@/lib/ui/format";
import { BOARD_TONE } from "@/lib/ui/statTone";
import { dayLongFmt, dMonthFmt, dmShortFmt, dMonTimeFmt } from "@/lib/ui/dateFormats";

export const metadata: Metadata = {
  title: "Staffel-Rückblick",
  description: "CraftAttack 14 in Zahlen: wie viel gespielt, gestreamt, gestorben und geredet wurde, die Spitzenreiter und wie sich die Staffel entwickelt hat.",
};

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Staffel-Rückblick" title="CraftAttack 14 in Zahlen" tone="grass" />}>
      <Rueckblick />
    </Suspense>
  );
}

const dayLabel = (d: string) => dayLongFmt.format(new Date(`${d}T12:00:00Z`));
const shortDay = (d: string) => dmShortFmt.format(new Date(`${d}T12:00:00Z`));

/** Spitzenreiter-Listen (Server-Zähler) */
const TOPS: { k: BoardKey; label: string }[] = [
  { k: "diamonds", label: "Diamanten" },
  { k: "blocksBroken", label: "Blöcke abgebaut" },
  { k: "mobsKilled", label: "Mobs erledigt" },
  { k: "distance", label: "Strecke" },
  { k: "deaths", label: "Tode" },
];

function Card({ tone, span, kicker, help, children }: { tone: string; span: 4 | 6 | 8 | 12; kicker: string; help?: ReactNode; children: ReactNode }) {
  return (
    <section className={`wr-c wr-c--${span}`} data-tone={tone}>
      <p className="wr-kicker">
        {kicker} {help && <Explain label={`So gezählt: ${kicker}`}>{help}</Explain>}
      </p>
      {children}
    </section>
  );
}

/** Alle Zahlen der Staffel */
async function loadSeason() {
  const { state, now } = await loadTracker();
  const db = await getDb();
  const [sessions, tw, voice, chat, peaks, raids] = await Promise.all([
    getAllSessions(),
    getTwitchPage(),
    loadVoicePublicIndex(),
    loadChatIndex(),
    db.query<{ k: string; v: number; at: Date }>(
      `(SELECT 'online' AS k, online_count AS v, at FROM history ORDER BY online_count DESC, at LIMIT 1)
       UNION ALL (SELECT 'live', live_count, at FROM history ORDER BY live_count DESC, at LIMIT 1)
       UNION ALL (SELECT 'viewers', viewers, at FROM history ORDER BY viewers DESC NULLS LAST, at LIMIT 1)`,
    ),
    db.query<{ n: string; v: string | null }>(`SELECT count(*) AS n, sum(value) AS v FROM events WHERE type = 'raid' AND meta->>'raidTargetPlayerId' IS NOT NULL`),
  ]);
  const players = Object.values(state.players);
  const name = (id: string) => state.players[id]?.name ?? id;

  /* ---- Gesamt ---- */
  const play = players.reduce((s, p) => s + playtimeOf(p, now).seconds, 0);
  const sum = (k: BoardKey) => players.reduce((s, p) => s + (typeof p.stats[k] === "number" ? (p.stats[k] as number) : 0), 0);
  const active = players.filter((p) => playtimeOf(p, now).seconds > 0).length;
  const days = Math.max(1, Math.ceil((now - SEASON_START_MS) / 86_400_000));

  /* ---- Verlauf: Online-Stunden je Tag (Tracker-Sitzungen, Berliner Tage) ---- */
  const perDay = new Map<string, number>();
  for (const s of sessions) {
    let a = Math.max(Date.parse(s.start), SEASON_START_MS);
    const b = s.end ? Date.parse(s.end) : now;
    while (a < b) {
      const d = dayKey(a);
      // bis zum nächsten Tageswechsel (in 1-Std-Schritten genügt: Sitzungen werden stundenweise zerlegt)
      const step = Math.min(b, Math.floor(a / 3_600_000) * 3_600_000 + 3_600_000);
      perDay.set(d, (perDay.get(d) ?? 0) + (step - a) / 3_600_000);
      a = step;
    }
  }
  const dayList: { day: string; h: number }[] = [];
  for (let t = SEASON_START_MS; t <= now; t += 86_400_000) dayList.push({ day: dayKey(t), h: 0 });
  for (const d of dayList) d.h = perDay.get(d.day) ?? 0;
  const top = dayList.reduce((a, b) => (b.h > a.h ? b : a), dayList[0]);
  // Wochen-Schnitt: ab wann wurde nur noch halb so viel gespielt wie in der stärksten Woche?
  const week = (i: number) => dayList.slice(Math.max(0, i - 6), i + 1).reduce((s, d) => s + d.h, 0) / Math.min(7, i + 1);
  let best = 0;
  let bestAt = 0;
  for (let i = 6; i < dayList.length; i++) if (week(i) > best) [best, bestAt] = [week(i), i];
  const half = dayList.findIndex((_, i) => i > bestAt && week(i) < best / 2);
  const recent = dayList.length >= 7 ? week(dayList.length - 2) : 0;

  /* ---- Spitzenreiter ---- */
  const leaders = [
    {
      k: "playtimeSeconds" as const,
      label: "Spielzeit",
      rows: players.map((p) => ({ p, v: playtimeOf(p, now).seconds })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3),
    },
    ...TOPS.map(({ k, label }) => ({
      k,
      label,
      rows: players
        .map((p) => ({ p, v: typeof p.stats[k] === "number" ? (p.stats[k] as number) : 0 }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v)
        .slice(0, 3),
    })),
  ];

  /* ---- Twitch ---- */
  let streamSec = 0;
  let viewerH = 0;
  const streamBy = new Map<string, number>();
  for (const h of tw.hours) {
    streamSec += h.so;
    viewerH += h.vhOn;
    streamBy.set(h.player, (streamBy.get(h.player) ?? 0) + h.so);
  }
  for (const f of tw.fill) {
    streamSec += f.so;
    viewerH += f.vhEst;
    streamBy.set(f.player, (streamBy.get(f.player) ?? 0) + f.so);
  }
  const topStreamer = [...streamBy].sort((a, b) => b[1] - a[1])[0] ?? null;
  const peak = Object.fromEntries(peaks.rows.map((r) => [r.k, r]));

  /* ---- Community ---- */
  const voiceMin = (voice?.days ?? []).reduce((s, d) => s + d.minutes, 0);
  const voiceTop = (voice?.days ?? []).reduce<{ day: string; minutes: number } | null>((a, d) => (!a || d.minutes > a.minutes ? d : a), null);
  const chatN = (chat?.days ?? []).reduce((s, d) => s + d.n, 0);

  return {
    now, name, play, active, days, deaths: sum("deaths"), diamonds: sum("diamonds"), blocks: sum("blocksBroken"), mobs: sum("mobsKilled"), distance: sum("distance"),
    dayList, top, half: half >= 0 ? dayList[half].day : null, best, recent, leaders,
    streamSec, viewerH, topStreamer, peak,
    raids: { n: Number(raids.rows[0]?.n ?? 0), viewers: Number(raids.rows[0]?.v ?? 0) },
    voiceMin, voiceTop, chatN, liege: chat?.liege.n ?? 0,
  };
}
type SeasonView = Awaited<ReturnType<typeof loadSeason>>;

async function Rueckblick() {
  const v = await loadSeason();
  return (
    <>
      <Section tone="grass" tight className="wr-hero" wrap="wr-hero__in">
        <div className="wr-hero__text">
          <p className="eyebrow">Staffel-Rückblick</p>
          <h1 className="t-2">CraftAttack 14 in Zahlen</h1>
          <p>
            {num(v.days)} Tage seit dem Start am {dMonthFmt.format(new Date(SEASON_START_MS))}, {num(v.active)} Spieler. Alles, was der Tracker bis heute mitbekommen hat.
          </p>
        </div>
        <div className="wr-actions">
          <Link className="btn btn--small" data-tone="white" href="/bestenlisten">
            Alle Bestenlisten
          </Link>
        </div>
      </Section>
      <section className="block block--tight" data-tone="paper">
        <div className="wrap wr-grid">
          <GesamtKarte v={v} />
          <VerlaufKarte v={v} />
          <SpitzeKarte v={v} />
          <TwitchKarte v={v} />
          <CommunityKarte v={v} />
        </div>
        <p className="wrap wr-foot muted">
          Dein eigener Rückblick: auf der <Link href="/spieler">Spielerseite</Link> („Staffel-Rückblick“).{" "}
          <Explain label="Woher die Zahlen kommen">Zahlen laut craftattack.one und Tracker, Voicechat und Ingame-Chat aus den Streams gelesen.</Explain>
        </p>
      </section>
    </>
  );
}

function GesamtKarte({ v }: { v: SeasonView }) {
  return (
    <Card tone="sky" span={12} kicker="Alle zusammen" help="Summe über alle Spieler, laut craftattack.one (Spielzeit zwischen zwei Abrufen mit der vom Tracker gemessenen Zeit ergänzt).">
      <p className="wr-big num">{duration(v.play)}</p>
      <p>gespielt, das sind rund {num(Math.round(v.play / 86_400))} Tage am Stück.</p>
      <dl className="wr-stats">
        {(
          [
            ["diamonds", v.diamonds, "Diamanten"],
            ["blocksBroken", v.blocks, "Blöcke abgebaut"],
            ["mobsKilled", v.mobs, "Mobs erledigt"],
            ["distance", v.distance, "Strecke"],
            ["deaths", v.deaths, "Tode"],
          ] as [BoardKey, number, string][]
        ).map(([k, n, label]) => (
          <div key={k} className="wr-stat" data-tone={BOARD_TONE[k]}>
            <dt>{label}</dt>
            <dd className="wr-stat__v num">{boardValue(k, n)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Online-Stunden je Tag als Balken, mit stärkstem Tag und dem Punkt, ab dem nur noch halb so viel gespielt wurde */
function VerlaufKarte({ v }: { v: SeasonView }) {
  const { dayList, top, half } = v;
  const max = Math.max(1, top.h);
  const W = dayList.length;
  return (
    <Card
      tone="paper"
      span={12}
      kicker="Verlauf"
      help="Online-Stunden aller Spieler je Tag laut Tracker (Join bis Leave). „Halb so viel“ = der gleitende Wochenschnitt fällt unter die Hälfte der stärksten Woche."
    >
      <p className="wr-mid">
        Stärkster Tag: {dayLabel(top.day)} mit {num(Math.round(top.h))} Stunden
      </p>
      <svg className="wr-days" viewBox={`0 0 ${W} 100`} preserveAspectRatio="none" role="img" aria-label={`Online-Stunden je Tag, am meisten am ${dayLabel(top.day)}`}>
        {dayList.map((d, i) => (
          <rect key={d.day} x={i + 0.1} width={0.8} y={100 - (d.h / max) * 96} height={(d.h / max) * 96} data-top={d.day === top.day ? true : undefined} data-late={half && d.day >= half ? true : undefined}>
            <title>{`${shortDay(d.day)}: ${num(Math.round(d.h))} Std`}</title>
          </rect>
        ))}
      </svg>
      <span className="wr-hours__axis" aria-hidden="true">
        <span>{shortDay(dayList[0].day)}</span>
        {half && <span>ab {shortDay(half)} halb so viel</span>}
        <span>{shortDay(dayList[dayList.length - 1].day)}</span>
      </span>
      <ul className="wr-facts">
        <li>
          In der stärksten Woche im Schnitt <b>{num(Math.round(v.best))} Stunden pro Tag</b>, zuletzt {num(Math.round(v.recent))}.
        </li>
        {v.peak.online && (
          <li>
            Meiste Spieler gleichzeitig: <b>{num(v.peak.online.v)}</b> am {dMonTimeFmt.format(v.peak.online.at)} Uhr
          </li>
        )}
        <li>
          <Link href={`/treffpunkt?tag=${top.day}`}>Den stärksten Tag im Treffpunkt abspielen</Link>
        </li>
      </ul>
    </Card>
  );
}

function SpitzeKarte({ v }: { v: SeasonView }) {
  return (
    <Card tone="gold" span={12} kicker="Spitzenreiter" help="Die besten drei je Liste, Stand heute. Alle Plätze unter Bestenlisten.">
      <div className="wr-tops">
        {v.leaders.map((l) => (
          <div key={l.k} className="wr-top">
            <p className="wr-small">
              <Link href={`/bestenlisten?liste=${l.k}`}>{l.label}</Link>
            </p>
            <ol>
              {l.rows.map(({ p, v: n }) => (
                <li key={p.id}>
                  <Link href={playerHref(p.id)}>
                    <Head id={p.id} uuid={p.uuid} name={p.name} size={20} decorative />
                    <span>{p.name}</span>
                  </Link>
                  <span className="num">{l.k === "playtimeSeconds" ? duration(n) : boardValue(l.k, n)}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </Card>
  );
}

function TwitchKarte({ v }: { v: SeasonView }) {
  return (
    <Card tone="twitch" span={6} kicker="Twitch" help="Nur Zeit, in der der Streamer auf dem Server war; Tracker-Lücken aus VODs ergänzt, Zuschauerstunden dort geschätzt.">
      <p className="wr-big num">{num(Math.round(v.streamSec / 3600))} Std</p>
      <p>live gestreamt, während die Streamer auf dem Server waren.</p>
      <ul className="wr-facts">
        <li>
          <b>{num(Math.round(v.viewerH))}</b> Zuschauerstunden
        </li>
        {v.peak.viewers && (
          <li>
            Höchststand: <b>{num(v.peak.viewers.v)}</b> Zuschauer gleichzeitig am {dMonTimeFmt.format(v.peak.viewers.at)} Uhr
          </li>
        )}
        {v.peak.live && (
          <li>
            Bis zu <b>{num(v.peak.live.v)}</b> Streams gleichzeitig
          </li>
        )}
        {v.topStreamer && (
          <li>
            Am längsten live: <Link href={playerHref(v.topStreamer[0])}>{v.name(v.topStreamer[0])}</Link> mit {num(Math.round(v.topStreamer[1] / 3600))} Std
          </li>
        )}
        <li>
          <Link href="/raids">{num(v.raids.n)} Raids</Link> auf Spieler mit zusammen {num(v.raids.viewers)} Zuschauern
        </li>
      </ul>
    </Card>
  );
}

function CommunityKarte({ v }: { v: SeasonView }) {
  return (
    <Card tone="diamond" span={6} kicker="Miteinander" help="Voicechat und Ingame-Chat aus den Streams gelesen; nur, was in mindestens einem Stream zu sehen war.">
      <p className="wr-big num">{num(Math.round(v.voiceMin / 60))} Std</p>
      <p>
        Spielerzeit in <Link href="/voicechat">Voicechat-Gruppen</Link>.
      </p>
      <ul className="wr-facts">
        {v.voiceTop && (
          <li>
            Am meisten im Voicechat: <Link href={`/treffpunkt?tag=${v.voiceTop.day}`}>{dayLabel(v.voiceTop.day)}</Link> mit {num(Math.round(v.voiceTop.minutes / 60))} Std
          </li>
        )}
        <li>
          <b>{num(v.chatN)}</b> Nachrichten im <Link href="/ingame-chat">Ingame-Chat</Link>, davon {num(v.liege)}× „liege wie“
        </li>
        <li>
          Wer mit wem: <Link href="/verbindungen">Verbindungen und Gruppen</Link>
        </li>
      </ul>
    </Card>
  );
}
