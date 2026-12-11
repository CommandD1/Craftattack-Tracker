import { Fig } from "@/components/Fig";
import { DataTable } from "@/components/DataTable";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { dmTimeFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { loadTracker } from "@/lib/core/data";
import { num, youtubeUrl } from "@/lib/ui/format";
import { previewGate } from "@/lib/preview/preview";
import { loadShortClips } from "@/lib/preview/shortClips";
import { handPairs, loadShortReview } from "@/lib/preview/shortClipReview";
import { Pager, pageOf, ViewLinks, withQuery } from "../Pager";
import { OpenList } from "./OpenList";
import "../../../youtube/youtube.css";

export const metadata: Metadata = { title: "Clip → Short" };

const OPEN_VIEWS = { offen: "Offen", clip: "Clip eingetragen", mehrere: "Mehrere Clips", keiner: "Nicht zuordenbar" };
type OpenView = keyof typeof OPEN_VIEWS;
const OPEN_SIZE = 30;
const PAIR_SIZE = 40;

const gap = (from: string, to: string) => {
  const h = (Date.parse(to) - Date.parse(from)) / 3600_000;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} Min.` : h < 48 ? `${Math.round(h)} Std.` : `${Math.round(h / 24)} Tage`;
};

async function Inner(props: PageProps<"/vorschau/[key]/short-clips">) {
  const root = await previewGate(props.params);
  const [data, { state }, review] = await Promise.all([loadShortClips(), loadTracker(), loadShortReview()]);
  const name = (id: string) => state.players[id]?.name ?? id;
  const hand = data ? await handPairs(data, review) : [];
  const pairs = [...(data?.pairs ?? []), ...hand].filter((p) => p.c).sort((a, b) => b.s.views - a.s.views);
  const byLink = pairs.filter((p) => p.method === "link").length;
  const byTon = pairs.filter((p) => p.method === "ton").length;
  const byHand = hand.length;
  const sp = await props.searchParams;
  const open = data?.open ?? [];
  const viewOf = (id: string): OpenView => review[id]?.status ?? "offen";
  const view: OpenView = typeof sp.ansicht === "string" && sp.ansicht in OPEN_VIEWS ? (sp.ansicht as OpenView) : "offen";
  const counts = { offen: 0, clip: 0, mehrere: 0, keiner: 0 };
  for (const o of open) counts[viewOf(o.s.id)]++;
  const openAt = pageOf(sp.seite, counts[view], OPEN_SIZE);
  const openPage = open.filter((o) => viewOf(o.s.id) === view).slice(openAt.from, openAt.to);
  const openReview = Object.fromEntries(openPage.filter((o) => review[o.s.id]).map((o) => [o.s.id, review[o.s.id]]));
  const pairAt = pageOf(sp.paare, pairs.length, PAIR_SIZE);
  const base = `${root}/short-clips`;
  const href = (q: { ansicht?: string; seite?: number; paare?: number }) =>
    withQuery(base, { ansicht: view === "offen" ? null : view, seite: openAt.page, paare: pairAt.page, ...q });
  const names = Object.fromEntries([...new Set(openPage.flatMap((o) => [...o.s.players, ...o.sugg.map((g) => g.player)]))].map((id) => [id, name(id)]));
  const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.round(Math.max(0, s) % 60)).padStart(2, "0")}`;
  return (
    <>
      <PageHead eyebrow={<>Vorschau · <Link href={`${root}/fan-pruefung`}>Fan-Kanäle</Link> · <Link href={`${root}/namen`}>Namen und Spitznamen</Link></>} title="Welcher Clip wurde zum Short?">
        <p className="lead">
          Nur sichere Paare: Die Beschreibung verlinkt den Twitch-Clip, der Ton des Uploads enthält den Ton des Clips (Audio-Fingerabdruck, Rauschen liegt bei
          höchstens 6 Punkten), oder der Bildabgleich passt mit klarem Abstand. Links die drei Standbilder, die YouTube aus dem Upload erzeugt, rechts das
          Vorschaubild des Clips.
          {data ? ` Bildabgleich ${dmTimeFmt.format(new Date(data.made))} Uhr: ${num(data.tested)} von ${num(data.uploads)} Fan-Uploads.` : ""}
          {data?.audio ? ` Tonabgleich ${dmTimeFmt.format(new Date(data.audio.made))} Uhr: ${num(data.audio.uploads)} von ${num(data.audio.total)} Uploads.` : ""}
        </p>
      </PageHead>

      {!data ? (
        <Section>
          <p>Noch keine Daten (scripts/youtube/match-shorts.mjs im Videoprojekt).</p>
        </Section>
      ) : (
        <>
          <Section tone="ink" tight>
            <dl className="grid st-figs">
              <Fig tone="white" label="Paare">{num(pairs.length)}</Fig>
              <Fig tone="white" label="per Link in der Beschreibung">{num(byLink)}</Fig>
              <Fig tone="white" label="per Ton">{num(byTon)}</Fig>
              <Fig tone="white" label="per Bildabgleich">{num(pairs.length - byLink - byTon - byHand)}</Fig>
              <Fig tone="white" label="von Hand">{num(byHand)}</Fig>
            </dl>
          </Section>

          {open.length > 0 && (
            <Section title="Ohne sicheres Paar" anchor="offen" tone="paper">
              <p className="yt-lead">
                Alle {num(open.length)} Fan-Uploads, zu denen weder Link noch Ton noch Bild einen Clip sicher zuordnen, meistgesehene zuerst. Clip-Link einfügen (der
                Upload erscheint dann oben als Paar „Hand“), „Mehrere Clips“ für Zusammenschnitte (Links optional) oder „Nicht zuordenbar“. „Passt“ übernimmt einen
                Ton-Kandidaten unter der Schwelle. Speichert sofort.
              </p>
              <OpenList
                key={`${view}-${openAt.page}`}
                items={openPage}
                review={openReview}
                names={names}
                endpoint={`${base}/daten`}
                tabs={<ViewLinks views={OPEN_VIEWS} counts={counts} view={view} href={(v) => `${href({ ansicht: v, seite: 1 })}#offen`} />}
              />
              <Pager label="Uploads ohne Paar" page={openAt.page} pages={openAt.pages} href={(p) => `${href({ seite: p })}#offen`} />
            </Section>
          )}

          <Section tone="paper" title="Paare" anchor="paare">
            <ol className="sc-list">
              {pairs.slice(pairAt.from, pairAt.to).map((p) => (
                <li key={`${p.short}-${p.clip}`} className="box sc-pair" data-tone="white">
                  <a className="sc-frames" href={youtubeUrl(p.s.id, p.s.format)} target="_blank" rel="noopener noreferrer" title="Upload auf YouTube öffnen">
                    {[1, 2, 3].map((n) => (
                      <img key={n} src={`/api/yt-thumb/${p.s.id}?f=sd${n}`} alt="" width={90} height={160} loading="lazy" decoding="async" />
                    ))}
                  </a>
                  <a className="sc-clip" href={p.c!.url} target="_blank" rel="noopener noreferrer" title="Clip auf Twitch öffnen">
                    {p.c!.thumb ? <img src={`/api/clip-thumb/${encodeURIComponent(p.c!.id)}`} alt="" width={284} height={160} loading="lazy" decoding="async" /> : <span />}
                  </a>
                  <div className="sc-text">
                    <p>
                      <span className="tag" data-tone={p.method === "link" ? "grass" : p.method === "ton" ? "diamond" : p.method === "hand" ? "amethyst" : "gold"}>
                        {p.method === "link" ? "Link" : p.method === "ton" ? `Ton ${num(p.score ?? 0)} zu ${p.second}` : p.method === "hand" ? "Hand" : `Bild ${p.score} zu ${p.second}`}
                      </span>{" "}
                      <a href={youtubeUrl(p.s.id, p.s.format)} target="_blank" rel="noopener noreferrer">
                        <b>{p.s.title}</b>
                      </a>
                    </p>
                    <small className="muted">
                      {p.s.ch} · {p.s.format === "short" ? "Short" : "Video"} · {dmTimeFmt.format(new Date(p.s.at))} · {num(p.s.views)} Aufrufe
                    </small>
                    <p>
                      ← Clip{" "}
                      <a href={p.c!.url} target="_blank" rel="noopener noreferrer">
                        „{p.c!.title}“
                      </a>{" "}
                      {p.c!.player && (
                        <>
                          bei <Link href={`/twitch/clips?spieler=${encodeURIComponent(p.c!.player)}`}>{name(p.c!.player)}</Link>
                        </>
                      )}
                    </p>
                    <small className="muted">
                      geclippt von {p.c!.creator ?? "?"} · {dmTimeFmt.format(new Date(p.c!.at))} · {num(p.c!.views)} Aufrufe auf Twitch · {gap(p.c!.at, p.s.at)} bis zum Upload
                      {p.method === "ton" && p.offS != null && ` · im Upload ab ${mmss(p.offS)}`}
                      {p.alsoClips ? ` · ${p.alsoClips} weitere Clips desselben Moments` : ""}
                    </small>
                  </div>
                </li>
              ))}
            </ol>
            <Pager label="Paare" page={pairAt.page} pages={pairAt.pages} href={(p) => `${href({ paare: p })}#paare`} />
          </Section>

          <Section title="Wessen Clips nutzen die Kanäle?" tone="paper">
            <p className="yt-lead">
              „Eigenes Konto“ = Twitch-Clipper mit fast gleichem Namen wie der YouTube-Kanal (mindestens 3 Clips). „Verlinkte Clips von“ = Ersteller der Clips, die der
              Kanal in Beschreibungen verlinkt. Sammelkanäle nutzen meist Clips vieler Zuschauer, einzelne Clipper ihr eigenes Konto.
            </p>
            <DataTable
              head={[
                "YouTube-Kanal",
                { label: "Uploads", num: true },
                "eigenes Twitch-Konto",
                "verlinkte Clips von",
              ]}
            >
              {data.accounts.map((a) => (
                <tr key={a.channel}>
                  <td>
                    <b>{a.title}</b> <small className="muted">{a.handle ?? ""}</small>
                  </td>
                  <td className="yt-num">{num(a.uploads)}</td>
                  <td>{a.own ? `${a.own.name} (${num(a.own.clips)} Clips, Namensähnlichkeit ${Math.round(a.own.sim * 100)} %)` : <span className="muted">–</span>}</td>
                  <td>{a.linked.length ? a.linked.map(([n, c]) => `${n}${c > 1 ? ` ${c}×` : ""}`).join(", ") : <span className="muted">–</span>}</td>
                </tr>
              ))}
            </DataTable>
          </Section>
        </>
      )}
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/short-clips">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Clip → Short" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
