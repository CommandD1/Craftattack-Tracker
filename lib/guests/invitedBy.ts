/**
 * Wer welchen Gast (später dazugekommene Spieler) vorgeschlagen hat: Spieler-ID des Gastes → Spieler-ID des
 * Vorschlagenden. Von Hand gepflegt (Angaben des Seitenbetreibers), fehlende Einträge sind unbekannt.
 */
export const INVITED_BY: Record<string, string> = {
  valle: "bastighg",
  "champ-creations": "larslp",
  toeddchen: "huytastic",
  lukasderrapper: "logo",
  joulinara: "justnoah",
  // angenommen: Pumi und Tyralinia empfehlen sich gegenseitig im Twitch-Regal
  tyralinia: "pumi",
  // noch Gast (nicht in der offiziellen Liste): Profil-Link erst, wenn craftattack.one ihn führt
  daedalcraft: "ioser100",
};
