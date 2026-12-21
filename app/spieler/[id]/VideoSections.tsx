import { videoHref } from "@/lib/youtube/youtubeFormat";
import { Section } from "@/components/Section";
import Link from "next/link";
import { Fold } from "@/components/Fold";
import { duration, num } from "@/lib/ui/format";
import { FigValue } from "@/components/FigValue";
import { ClipGrid } from "@/components/ClipGrid";
import { getTopClips } from "@/lib/twitch/clips";
import { getYoutubeStats, type YoutubeFormat } from "@/lib/youtube/youtubeStats";
import { getYoutubePage } from "@/lib/youtube/youtubePage";
import { reactionsOf } from "@/lib/youtube/youtubeReactions";
import { dec } from "@/lib/ui/format";
import { BandNote, type Params, ctxFor, shortDate } from "./context";

/** YouTube und Clips */

const YT_FORMAT: Record<YoutubeFormat, string> = { video: "Video", vod: "Stream-VOD", short: "Short", livestream: "Livestream" };

/** YouTube-Uploads zu CraftAttack 14 (lib/youtube/youtube.ts, offizielle YouTube Data API), nach Format getrennt */
export async function YoutubeSection({ params }: { params: Params }) {
  const { id, p } = await ctxFor(params);
  const [yt, page] = await Promise.all([getYoutubeStats(id), getYoutubePage()]);
  if (!p) return null;
  if (!yt) return <BandNote text={`Von ${p.name} sind keine Uploads zu CraftAttack 14 auf einem selbst verlinkten YouTube-Kanal bekannt.`} />;
  const share = yt.uploadsSeason > 0 ? Math.round((yt.ca14Season / yt.uploadsSeason) * 100) : null;
  const q = `spieler=${encodeURIComponent(id)}`;
  // Reaktionen: Rate je 1.000 Aufrufe und Platz unter den Creators (wie auf /youtube/reaktionen)
  const creators = reactionsOf(page.videos).creators;
  const me = creators.find((c) => c.player === id);
  const place = (k: "likesPm" | "commentsPm") => (me ? [...creators].sort((a, b) => (b[k] ?? 0) - (a[k] ?? 0)).findIndex((c) => c.player === id) + 1 : 0);
  const rateSub = (k: "likesPm" | "commentsPm") => (me && me[k] !== null ? `${dec(me[k])} je 1.000 Aufrufe · Platz ${place(k)} von ${creators.length}` : null);
  const tiles: { label: string; value: number; sub: string | null; href: string }[] = [
    { label: "Videos", value: yt.formats.video.n, sub: `${num(yt.formats.video.views)} Aufrufe`, href: `/youtube/videos?${q}&art=video#yt-top` },
    { label: "Stream-VODs", value: yt.formats.vod.n, sub: `${num(yt.formats.vod.views)} Aufrufe`, href: `/youtube/videos?${q}&art=vod#yt-top` },
    { label: "Shorts", value: yt.formats.short.n, sub: `${num(yt.formats.short.views)} Aufrufe`, href: `/youtube/videos?${q}&art=short#yt-top` },
    {
      label: "Livestreams",
      href: `/youtube/streams?${q}`,
      value: yt.formats.livestream.n,
      sub: yt.formats.livestream.n
        ? `${duration(yt.liveSeconds)} live${yt.liveOnlySeconds ? `, davon ${duration(yt.liveOnlySeconds)} nur auf YouTube (${num(yt.youtubeOnlyStreams)}×)` : ""} · ${num(yt.formats.livestream.views)} Aufrufe`
        : "Keine auf YouTube",
    },
    { label: "Aufrufe", value: yt.views, sub: null, href: `/youtube/creator?${q}` },
    { label: "Likes", value: yt.likes, sub: rateSub("likesPm"), href: `/youtube/reaktionen?${q}` },
    { label: "Kommentare", value: yt.comments, sub: rateSub("commentsPm"), href: `/youtube/reaktionen?${q}` },
  ];
  return (
    <Section labelledBy="youtube-h" tone="paper" tight>
      <Fold
        id="profil.youtube"
        titleId="youtube-h"
        title="CraftAttack-Uploads"
        aside={
          <Link className="btn btn--small" data-tone="white" href={`/ereignisse?g=youtube&spieler=${encodeURIComponent(id)}`}>
            Alle Uploads
          </Link>
        }
      >
        <p className="muted" style={{ marginBottom: 16 }}>
          {num(yt.uploads)} Uploads zu CraftAttack 14 auf{" "}
          {yt.channels.map((c, i) => (
            <span key={c.id}>
              {i > 0 ? (i === yt.channels.length - 1 ? " und " : ", ") : ""}
              <a href={`https://www.youtube.com/channel/${c.id}`} target="_blank" rel="noopener">
                {c.title}
              </a>
              {c.subs !== null ? ` (${num(c.subs)} Abos)` : ""}
            </span>
          ))}
          {yt.first && yt.last ? ` · erster am ${shortDate(yt.first)}, letzter am ${shortDate(yt.last)}` : ""}
          {share !== null ? ` · ${share} % aller Uploads seit Staffelbeginn drehen sich um CraftAttack` : ""}
        </p>
        <dl className="grid st-figs st-figs--auto">
          {tiles.map((t) => (
            <Link key={t.label} href={t.href} prefetch={false} className="box st-fig" data-tone={t.label === "Aufrufe" ? "youtube" : "white"}>
              <dt>
                {t.label}
                {t.sub && (
                  <span className="muted" style={{ display: "block", fontFamily: "var(--font-body)", textTransform: "none", letterSpacing: 0, fontWeight: 400, fontSize: ".8rem", marginTop: 4 }}>
                    {t.sub}
                  </span>
                )}
              </dt>
              <FigValue>{num(t.value)}</FigValue>
            </Link>
          ))}
        </dl>
        {yt.top.length > 0 && (
          <>
            <h3 className="t-3" style={{ marginTop: 24 }}>
              Meistgesehen
            </h3>
            <ol className="yt-top">
              {yt.top.map((v) => (
                <li key={v.id}>
                  <Link href={videoHref(v.id)} prefetch={false}>
                    {v.title}
                  </Link>
                  <span className="muted">
                    {" "}
                    · {YT_FORMAT[v.format]} · {num(v.views)} Aufrufe · {shortDate(v.at)}
                    {yt.channels.length > 1 ? ` · ${v.channel}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </Fold>
    </Section>
  );
}

/** Beliebteste Clips des Spielers über die ganze Staffel, dazu die besten der letzten 24 Stunden */
export async function ClipsSection({ params }: { params: Params }) {
  const { id } = await ctxFor(params);
  const [season, recent] = await Promise.all([getTopClips({ player: id, limit: 6 }), getTopClips({ player: id, hours: 24, limit: 3 })]);
  if (!season.length) return null;
  const fresh = recent.filter((c) => !season.some((s) => s.id === c.id));
  return (
    <Section labelledBy="clips-h" tone="paper" tight>
      <Fold
        id="profil.clips"
        titleId="clips-h"
        title="Beliebteste Clips"
        aside={
          <Link className="btn btn--small" data-tone="white" href={`/ereignisse?t=clip&spieler=${encodeURIComponent(id)}`}>
            Alle Clips
          </Link>
        }
      >
      <ClipGrid clips={season} showPlayer={false} />
      {fresh.length > 0 && (
        <>
          <h3 className="t-3" style={{ marginTop: 24 }}>
            Neu in den letzten 24 Stunden
          </h3>
          <ClipGrid clips={fresh} showPlayer={false} />
        </>
      )}
      </Fold>
    </Section>
  );
}
