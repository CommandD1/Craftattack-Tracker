import "server-only";
import { berlinDay } from "../core/berlin";
import { getVoiceGantt } from "../voice/voiceGantt";
import { playersNear, positionAt, type WorldPos } from "../world/worldNear";
import { EVENT_LEAD_S, momentHrefAt } from "./momentHref";
import { resolveMoment, type MomentKind } from "./moments";

/**
 * „Andere Blickwinkel“ (/ereignis/<id>): Hat der Spieler selbst keine Aufzeichnung der Stelle, die Aufzeichnungen
 * anderer, die im selben Moment auf dem Server UND live waren. Die wahrscheinlich besten zuerst:
 * 1. beteiligt (kommt im Ereignis vor) · 2. in der Nähe (Koordinaten, nur wenn der Ort bekannt ist)
 * 3. im Voicechat mit ihm (aus den Streams der anderen, geht auch ohne seinen Stream) · 4. die meisten Zuschauer.
 * Geprüft werden nur die ersten MAX_CHECK; Links über /moment (entscheidet beim Klick, was es noch gibt).
 */
const MAX_CHECK = 8;

export type AngleReason = "beteiligt" | "nah" | "voice" | "live";
export interface Angle {
  id: string;
  reason: AngleReason;
  kind: MomentKind;
  label: string;
  href: string;
}

export async function otherAngles(opts: {
  player: string | null;
  at: number;
  involved: string[];
  /** Wer zum Zeitpunkt da war (player_history): online + Zuschauer (null = nicht live) */
  present: { id: string; online: boolean; viewers: number | null }[];
  /** Ort, falls bekannt (z. B. Tod); sonst eigene Position aus der Weltkarte */
  pos?: WorldPos | null;
}): Promise<Angle[]> {
  const live = opts.present.filter((x) => x.online && x.viewers !== null && x.id !== opts.player);
  if (!live.length) return [];
  const isLive = new Set(live.map((x) => x.id));
  const pos = opts.pos ?? (opts.player ? await positionAt(opts.player, opts.at).catch(() => null) : null);
  const [near, voice] = await Promise.all([
    pos && opts.player ? playersNear(pos, opts.at, opts.player).catch(() => []) : [],
    opts.player ? voiceWith(opts.player, opts.at).catch(() => []) : [],
  ]);
  const order: [string, AngleReason][] = [];
  const seen = new Set<string>();
  const add = (ids: string[], r: AngleReason) => {
    for (const id of ids) {
      if (!isLive.has(id) || seen.has(id)) continue;
      seen.add(id);
      order.push([id, r]);
    }
  };
  add(opts.involved, "beteiligt");
  add(near, "nah");
  add(voice, "voice");
  add(live.sort((a, b) => (b.viewers ?? 0) - (a.viewers ?? 0)).map((x) => x.id), "live");
  const start = opts.at - EVENT_LEAD_S * 1000;
  const out = await Promise.all(
    order.slice(0, MAX_CHECK).map(async ([id, reason]) => {
      const m = await resolveMoment(id, start, EVENT_LEAD_S).catch(() => null);
      return m ? { id, reason, kind: m.kind, label: m.label, href: momentHrefAt(id, start, EVENT_LEAD_S) } : null;
    }),
  );
  return out.filter((x): x is Angle => !!x);
}

/** Wer zum Zeitpunkt mit dem Spieler in einer Voicechat-Gruppe war */
async function voiceWith(player: string, at: number): Promise<string[]> {
  const { rows } = await getVoiceGantt(berlinDay(at), at - 2 * 60_000, at + 2 * 60_000, player);
  const me = rows.find((r) => r.id === player);
  return [...new Set((me?.bars ?? []).filter((b) => b.a <= at && at < b.b).flatMap((b) => b.with))];
}
