import { NextResponse, connection } from "next/server";
import { resolveMoment, resolveVodMoment, vodsOverlapping } from "@/lib/media/moments";
import { vodLink } from "@/lib/twitch/twitch";
import { youtubeMomentUrl } from "@/lib/youtube/youtubeLive";

/**
 * Weiterleitung auf die beste noch vorhandene Aufzeichnung einer Stelle (lib/media/moments.ts):
 * ?v=<Twitch-VOD>&t=<Sekunde> oder ?p=<Spieler>&at=<ms>; ?v=yt-<Video-ID> (vom VOD-Scan gelesenes YouTube-Video) geht direkt dorthin; optional &vor=<Sekunden Vorlauf, die schon in t/at stecken>.
 * Findet sich nichts, geht es zum Twitch-VOD (Twitch zeigt dann „nicht verfügbar“).
 */
export async function GET(req: Request) {
  await connection();
  const sp = new URL(req.url).searchParams;
  const v = sp.get("v");
  const t = Math.max(0, Number(sp.get("t")) || 0);
  const lead = Math.min(120, Math.max(0, Number(sp.get("vor")) || 0));
  const p = sp.get("p");
  const at = Number(sp.get("at"));
  const yt = v ? /^yt-([\w-]{11})$/.exec(v) : null;
  if (yt) return NextResponse.redirect(youtubeMomentUrl(yt[1], Math.max(0, t - lead), 0), { status: 302, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
  const m = v && /^\d+$/.test(v) ? await resolveVodMoment(v, t, lead) : p && Number.isFinite(at) ? await resolveMoment(p, at, lead) : null;
  // Nichts gefunden: zum (gelöschten) Twitch-VOD, Twitch zeigt dann „nicht verfügbar“
  const gone = !m && !v && p && Number.isFinite(at) ? (await vodsOverlapping(p, at, at + 1))[0] : undefined;
  const href = m?.href ?? (v && /^\d+$/.test(v) ? vodLink(v, t) : gone ? vodLink(gone.id, (at - gone.start) / 1000) : null);
  if (!href) return new NextResponse("Keine Aufzeichnung gefunden", { status: 404 });
  return NextResponse.redirect(href, { status: 302, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
