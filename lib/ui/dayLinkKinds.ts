import "server-only";
import type { DayLinkKind } from "@/components/DayLinks";
import { loadChatIndex } from "../chat/ingameChat";
import { loadVoicePublicIndex } from "../voice/voiceSummary";
import { publicWorld } from "../world/worldMap";
import { dayStart } from "../core/days";

/**
 * Welche Seiten für einen Tag Daten haben (für `DayLinks`): Ingame-Chat und Treffpunkt springen sonst stillschweigend
 * auf einen anderen Tag, die Weltkarte zeigt dann alles. Der Zeitstrahl hat jeden Tag.
 */
export async function dayLinkKinds(day: string, want: DayLinkKind[]): Promise<DayLinkKind[]> {
  const [chat, voice, world] = await Promise.all([
    want.includes("chat") ? loadChatIndex().catch(() => null) : null,
    want.includes("treffpunkt") ? loadVoicePublicIndex().catch(() => null) : null,
    want.includes("weltkarte") ? publicWorld().catch(() => null) : null,
  ]);
  const t = dayStart(day) / 1000;
  return want.filter((k) =>
    k === "chat"
      ? !!chat?.days.some((d) => d.day === day)
      : k === "treffpunkt"
        ? !!voice?.days.some((d) => d.day === day)
        : k === "weltkarte"
          ? !!world && world.index.n > 0 && t + 86_400 > world.index.from && t <= world.index.until
          : true,
  );
}
