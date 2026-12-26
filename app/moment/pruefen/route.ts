import { NextResponse, connection } from "next/server";
import { resolveMoment, resolveVodMoment } from "@/lib/media/moments";

/**
 * Welche Aufzeichnung es zu Stellen noch gibt (lib/media/moments.ts), ohne Weiterleitung: POST {spots: [{v,t}|{p,at}]}
 * (höchstens 40) → je Stelle {kind, label} oder null. Damit zeigen Seiten nur Links, die es gibt, mit ihrer Art.
 * Nur aus dem Speicher-Index (kein Abruf bei Dritten).
 */
const MAX = 40;
type Spot = { v?: string; t?: number; p?: string; at?: number };

export async function POST(req: Request) {
  await connection();
  const body = (await req.json().catch(() => null)) as { spots?: Spot[] } | null;
  const spots = Array.isArray(body?.spots) ? body.spots.slice(0, MAX) : [];
  const out = await Promise.all(
    spots.map(async (s) => {
      // Vom VOD-Scan gelesenes YouTube-Video (yt-…): /moment leitet direkt dorthin
      if (typeof s?.v === "string" && /^yt-[\w-]{11}$/.test(s.v)) return { kind: "yt-vod", label: "YouTube-Video" };
      const m =
        typeof s?.v === "string" && /^\d+$/.test(s.v)
          ? await resolveVodMoment(s.v, Math.max(0, Number(s.t) || 0))
          : typeof s?.p === "string" && s.p.length <= 64 && Number.isFinite(Number(s.at))
            ? await resolveMoment(s.p, Number(s.at))
            : null;
      return m ? { kind: m.kind, label: m.label } : null;
    }),
  );
  return NextResponse.json(out, { headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
