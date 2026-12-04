import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { FigValue } from "@/components/FigValue";
import { loadTracker } from "@/lib/data";
import { num } from "@/lib/format";
import { previewGate } from "@/lib/preview";
import { loadShortClips } from "@/lib/shortClips";
import { handPairs, loadShortReview } from "@/lib/shortClipReview";
import { OpenList } from "./OpenList";
import "../../../youtube/youtube.css";

export const metadata: Metadata = { title: "Clip → Short" };

const when = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const ytUrl = (id: string, format: string) => (format === "short" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`);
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
  const open = data?.open ?? [];
  const names = Object.fromEntries([...new Set(open.flatMap((o) => [...o.s.players, ...o.sugg.map((g) => g.player)]))].map((id) => [id, name(id)]));
  const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.round(Math.max(0, s) % 60)).padStart(2, "0")}`;
  return (
    <>
      <section className="block page-head" data-tone="ender">
        <div className="wrap">
          <p className="eyebrow">
            Vorschau · <Link href={`${root}/fan-pruefung`}>Fan-Kanäle</Link> · <Link href={`${root}/namen`}>Namen und Spitznamen</Link>
          </p>
          <h1>Welcher Clip wurde zum Short?</h1>
          <p className="lead">
            Nur sichere Paare: Die Beschreibung verlinkt den Twitch-Clip, der Ton des Uploads enthält den Ton des Clips (Audio-Fingerabdruck, Rauschen liegt bei
            höchstens 6 Punkten), oder der Bildabgleich passt mit klarem Abstand. Links die drei Standbilder, die YouTube aus dem Upload erzeugt, rechts das
            Vorschaubild des Clips.
            {data ? ` Bildabgleich ${when.format(new Date(data.made))} Uhr: ${num(data.tested)} von ${num(data.uploads)} Fan-Uploads.` : ""}
            {data?.audio ? ` Tonabgleich ${when.format(new Date(data.audio.made))} Uhr: ${num(data.audio.uploads)} von ${num(data.audio.total)} Uploads.` : ""}
          </p>
        </div>
      </section>

      {!data ? (
        <section className="block">
          <div className="wrap">
            <p>Noch keine Daten (scripts/youtube/match-shorts.mjs im Videoprojekt).</p>
          </div>
        </section>
      ) : (
        <>
          <section className="block block--tight" data-tone="ink">
            <div className="wrap">
              <dl className="grid st-figs">
                <div className="box st-fig" data-tone="white">
                  <dt>Paare</dt>
                  <FigValue>{num(pairs.length)}</FigValue>
                </div>
                <div className="box st-fig" data-tone="white">
                  <dt>per Link in der Beschreibung</dt>
                  <FigValue>{num(byLink)}</FigValue>
                </div>
                <div className="box st-fig" data-tone="white">
                  <dt>per Ton</dt>
                  <FigValue>{num(byTon)}</FigValue>
                </div>
                <div className="box st-fig" data-tone="white">
                  <dt>per Bildabgleich</dt>
                  <FigValue>{num(pairs.length - byLink - byTon - byHand)}</FigValue>
                </div>
                <div className="box st-fig" data-tone="white">
                  <dt>von Hand</dt>
                  <FigValue>{num(byHand)}</FigValue>
                </div>
              </dl>
            </div>
          </section>

          {open.length > 0 && (
            <section className="block" data-tone="paper" id="offen">
              <div className="wrap">
                <h2 className="t-2">Ohne sicheres Paar</h2>
                <p className="yt-lead">
                  Alle {num(open.length)} Fan-Uploads, zu denen weder Link noch Ton noch Bild einen Clip sicher zuordnen, meistgesehene zuerst. Clip-Link einfügen (der
                  Upload erscheint dann oben als Paar „Hand“), „Mehrere Clips“ für Zusammenschnitte (Links optional) oder „Nicht zuordenbar“. „Passt“ übernimmt einen
                  Ton-Kandidaten unter der Schwelle. Speichert sofort.
                </p>
                <OpenList items={open} review={review} names={names} endpoint={`${root}/short-clips/daten`} />
              </div>
            </section>
          )}

          <section className="block" data-tone="paper">
            <div className="wrap">
              <ol className="sc-list">
                {pairs.map((p) => (
                  <li key={`${p.short}-${p.clip}`} className="box sc-pair" data-tone="white">
                    <a className="sc-frames" href={ytUrl(p.s.id, p.s.format)} target="_blank" rel="noopener noreferrer" title="Upload auf YouTube öffnen">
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
                        <a href={ytUrl(p.s.id, p.s.format)} target="_blank" rel="noopener noreferrer">
                          <b>{p.s.title}</b>
                        </a>
                      </p>
                      <small className="muted">
                        {p.s.ch} · {p.s.format === "short" ? "Short" : "Video"} · {when.format(new Date(p.s.at))} · {num(p.s.views)} Aufrufe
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
                        geclippt von {p.c!.creator ?? "?"} · {when.format(new Date(p.c!.at))} · {num(p.c!.views)} Aufrufe auf Twitch · {gap(p.c!.at, p.s.at)} bis zum Upload
                        {p.method === "ton" && p.offS != null && ` · im Upload ab ${mmss(p.offS)}`}
                        {p.alsoClips ? ` · ${p.alsoClips} weitere Clips desselben Moments` : ""}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <section className="block" data-tone="paper">
            <div className="wrap">
              <h2 className="t-2">Wessen Clips nutzen die Kanäle?</h2>
              <p className="yt-lead">
                „Eigenes Konto“ = Twitch-Clipper mit fast gleichem Namen wie der YouTube-Kanal (mindestens 3 Clips). „Verlinkte Clips von“ = Ersteller der Clips, die der
                Kanal in Beschreibungen verlinkt. Sammelkanäle nutzen meist Clips vieler Zuschauer, einzelne Clipper ihr eigenes Konto.
              </p>
              <div className="yt-scroll">
                <table className="yt-table">
                  <thead>
                    <tr>
                      <th>YouTube-Kanal</th>
                      <th className="yt-num">Uploads</th>
                      <th>eigenes Twitch-Konto</th>
                      <th>verlinkte Clips von</th>
                    </tr>
                  </thead>
                  <tbody>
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
                  </tbody>
                </table>
              </div>
            </div>
          </section>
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
