import { Section } from "@/components/Section";
import Link from "next/link";
import { Fold } from "@/components/Fold";
import { duration, num } from "@/lib/ui/format";
import { FigValue } from "@/components/FigValue";
import { ClipGrid } from "@/components/ClipGrid";
import { getTopClips } from "@/lib/twitch/clips";
import { getYoutubeStats, type YoutubeFormat } from "@/lib/youtube/youtubeStats";
import { BandNote, type Params, ctxFor, shortDate } from "./context";

/** YouTube und Clips */

const YT_FORMAT: Record<YoutubeFormat, string> = { video: "Video", vod: "Stream-VOD", short: "Short", livestream: "Livestream" };

/** YouTube-Uploads zu CraftAttack 14 (lib/youtube/youtube.ts, offizielle YouTube Data API), nach Format getrennt */
export async function YoutubeSection({ params }: { params: Params }) {
  const { id, p } = await ctxFor(params);
  const yt = await getYoutubeStats(id);
  if (!p) return null;
  if (!yt) return <BandNote text={`Von ${p.name} sind keine Uploads zu CraftAttack 14 auf einem selbst verlinkten YouTube-Kanal bekannt.`} />;
  const share = yt.uploadsSeason > 0 ? Math.round((yt.ca14Season / yt.uploadsSeason) * 100) : null;
  const tiles: { label: string; value: number; sub: string | null }[] = [
    { label: "Videos", value: yt.formats.video.n, sub: `${num(yt.formats.video.views)} Aufrufe` },
    { label: "Stream-VODs", value: yt.formats.vod.n, sub: `${num(yt.formats.vod.views)} Aufrufe` },
    { label: "Shorts", value: yt.formats.short.n, sub: `${num(yt.formats.short.views)} Aufrufe` },
    {
      label: "Livestreams",
      value: yt.formats.livestream.n,
      sub: yt.formats.livestream.n
        ? `${duration(yt.liveSeconds)} live${yt.liveOnlySeconds ? `, davon ${duration(yt.liveOnlySeconds)} nur auf YouTube (${num(yt.youtubeOnlyStreams)}×)` : ""} · ${num(yt.formats.livestream.views)} Aufrufe`
        : "Keine auf YouTube",
    },
    { label: "Aufrufe", value: yt.views, sub: `${num(yt.likes)} Likes · ${num(yt.comments)} Kommentare` },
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
            <div key={t.label} className="box st-fig" data-tone={t.label === "Aufrufe" ? "youtube" : "white"}>
              <dt>
                {t.label}
                {t.sub && (
                  <span className="muted" style={{ display: "block", fontFamily: "var(--font-body)", textTransform: "none", letterSpacing: 0, fontWeight: 400, fontSize: ".8rem", marginTop: 4 }}>
                    {t.sub}
                  </span>
                )}
              </dt>
              <dd>
                <FigValue>{num(t.value)}</FigValue>
              </dd>
            </div>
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
                  <a href={v.format === "short" ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noopener">
                    {v.title}
                  </a>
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
