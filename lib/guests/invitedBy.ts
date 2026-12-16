/**
 * Wer welchen Gast (später dazugekommene Spieler) vorgeschlagen hat: Spieler-ID des Gastes → Spieler-ID(s) der
 * Vorschlagenden. Von Hand gepflegt (Angaben des Seitenbetreibers), fehlende Einträge sind unbekannt.
 */
export const INVITED_BY: Record<string, string | string[]> = {
  valle: "bastighg",
  "champ-creations": "larslp",
  toeddchen: "huytastic",
  lukasderrapper: "logo",
  joulinara: "justnoah",
  clayten: "blizzor",
  geschichtsfenstr: "crocodileandy",
  // etwa gleichzeitig von beiden eingeladen
  cezzy: ["rumathra", "trymacs"],
  // angenommen: Pumi und Tyralinia empfehlen sich gegenseitig im Twitch-Regal
  tyralinia: "pumi",
  // noch Gast (nicht in der offiziellen Liste): Profil-Link erst, wenn craftattack.one ihn führt
  daedalcraft: "ioser100",
};

/** Vorschlagende eines Gastes (leer = unbekannt) */
export const hostsOf = (id: string): string[] => [INVITED_BY[id] ?? []].flat();

/** Gäste, die dieser Spieler vorgeschlagen hat */
export const guestsOf = (id: string): string[] => Object.keys(INVITED_BY).filter((g) => hostsOf(g).includes(id));
