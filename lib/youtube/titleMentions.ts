const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Nennungen in Titeln: Name oder Twitch-Login als eigenes Wort (mind. 4 Zeichen). Je Spieler ein Suchmuster */
export function mentionPatterns(players: { id: string; name: string; twitchLogin?: string | null }[]): Map<string, RegExp> {
  return new Map(
    players.flatMap((p) => {
      const words = [...new Set([p.name, p.twitchLogin, p.id].filter((x): x is string => !!x && x.length >= 4).map((x) => x.toLowerCase()))];
      return words.length ? [[p.id, new RegExp(`(^|[^a-z0-9_äöü])@?(${words.map(esc).join("|")})(?![a-z0-9_äöü])`, "i")] as const] : [];
    }),
  );
}
