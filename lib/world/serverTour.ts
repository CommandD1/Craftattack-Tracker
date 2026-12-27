/**
 * Servertour von EinfachGustaf (YouTube nCIx3zFxRKg, 12.11.2026): Base-Marker von seiner Weltkarte (Video 0:15–0:20),
 * auf Weltkoordinaten umgerechnet (Maßstab an der Landschaft der Minimaps angepasst, geprüft an der Mausanzeige im Video,
 * etwa ±10 Blöcke). Zuordnung aus Anfangsbuchstabe, Positionen der Spieler, Bauplatz und Reihenfolge der Tour.
 * Marker ganz im Osten (henkenbergen, aditotoro) aus dem Kartenblick bei 27:15.
 * Auswertung: ~/craftattack-stats/docs/recherche/servertour-einfachgustaf-2026-11.md
 */
export const TOUR_VIDEO = "yt-nCIx3zFxRKg";

/** [Buchstabe, Farbe, x, z, Spieler (null = unbekannt oder kein Spieler), Sicherheit 2 sicher / 1 vermutlich / 0 offen, Sekunde im Video, Hinweis] */
export type TourMark = [string, string, number, number, string | null, 0 | 1 | 2, number | null, string?];

export const TOUR: TourMark[] = [
  ["A", "#1f2f9e", -1107, -2102, null, 0, null],
  ["F", "#18a3aa", -995, -1701, "faister", 2, 2128],
  ["H", "#e02424", -252, -1806, "huytastic", 2, 2193],
  ["H", "#f2f2f2", 908, -1873, null, 0, null],
  ["P", "#6b6b6b", 1189, -1629, "papaplatte", 2, 2481, "Marineford"],
  ["K", "#f5a623", -126, -1518, "kedos", 2, 2064],
  ["M", "#f5a623", -89, -1354, "maudado", 2, 2034],
  ["E", "#2fbf2f", 468, -1496, "awesomeelina", 2, 2242],
  ["H", "#6b6b6b", 699, -1525, "elquaria", 2, 2284, "Kirche (mit Rosemondy)"],
  ["U", "#169fa6", 293, -1233, "urutox", 2, 2316],
  ["T", "#a9c3d9", 491, -1265, "urutox", 2, 2314, "Trading Hall"],
  ["S", "#151515", 1424, -2268, "castcrafter", 2, 2544, "Ölbohrplattform"],
  ["M", "#6b6b6b", 1653, -1867, "merleperle", 2, 2633],
  ["B", "#2fbf2f", 1920, -1778, "bastighg", 2, 3202],
  ["U", "#a31414", 1883, -1548, "rotpilz", 2, 3141, "Amerika"],
  ["G", "#169fa6", 1825, -1280, "gambo", 2, 2971],
  ["R", "#a9c3d9", 1969, -1340, "ryole", 2, 3013],
  ["H", "#f07db5", 2058, -1258, "herrbergmann", 2, 3064],
  ["F", "#2fbf2f", 2306, -1169, null, 2, null, "Fußballfeld vom Event (nicht besucht)"],
  ["H", "#a3522d", 3391, -1302, "henkenbergen", 2, 2877],
  ["A", "#e02424", 3507, -1101, "aditotoro", 2, 2845],
  ["N", "#e03ee0", 1739, -1065, "nooreax", 2, 2936, "Noty Express (mit NORMAN und Dimeax)"],
  ["P", "#f5a623", 2024, -1035, "platin", 2, 2902],
  ["S", "#e03ee0", 1367, -924, "stegi", 2, 2662, "Tamagotchi"],
  ["V", "#2fbf2f", 1599, -797, "veni", 2, 2712, "KI-Rechenzentrum"],
  ["H", "#6b6b6b", 2593, -901, "einholzkopf", 2, 2790, "Badehaus"],
  ["E", "#e02424", 2259, -485, "exsl95", 2, 2757],
  ["S", "#f2e33a", 1219, -403, "sintica", 2, 1536, "Tempel"],
  ["F", "#6ef0f0", 283, -976, "felikah", 2, 2422],
  ["U", "#2fbf2f", 83, -916, "upminaa", 2, 1682],
  ["H", "#1f2f9e", 109, -794, "letshugo", 2, 1651, "One Piece"],
  ["B", "#e02424", -190, -782, "blizzor", 2, 1719],
  ["R", "#6b6b6b", 491, -678, "rewinside", 2, 1582, "verlassene Stadt"],
  ["N", "#f07db5", 803, -403, "dienessyy", 2, 1412],
  ["E", "#169fa6", 1040, -433, "earliboy", 2, 1453],
  ["D", "#bff01f", 1089, -307, "dhalucard", 2, 1501],
  ["B", "#f5a623", 590, -366, "balui", 2, 1380],
  ["F", "#2fbf2f", 300, -322, "flocke", 2, 1354],
  ["T", "#a9c3d9", 577, -158, "thejocraft", 2, 1303],
  ["L", "#2fbf2f", -193, -47, "lukeucraft", 2, 1006],
  ["S", "#a9c3d9", 272, -20, "sparkofphoenixtv", 2, 1272],
  ["D", "#e03ee0", -557, -1399, "dimeax", 2, 2094, "fliegendes Schiff"],
  ["J", "#2fbf2f", -657, -1057, "ijennyan", 2, 1951],
  ["G", "#6fe06f", -327, -1072, "gommehd", 2, 2012],
  ["C", "#e02424", -478, -964, "clym", 2, 1974],
  ["L", "#a3522d", -911, -723, "lesleybunny", 2, 1856],
  ["T", "#e02424", -762, -631, "tridanyt", 2, 1807],
  ["P", "#bff01f", -463, -559, "iicrimax", 2, 1754, "Paulberger"],
  ["A", "#2fbf2f", -1496, -512, "annagazanis", 2, 1894],
  ["S", "#6b6b6b", -661, -403, "spacemitx", 2, 1792],
  ["C", "#f5a623", -676, -10, "crocodileandy", 2, 957, "Atlantis"],
  ["I", "#6b6b6b", -679, 158, "ioser100", 2, 936],
  ["M", "#f5a623", -290, 357, "caravas", 2, 1081],
  ["M", "#169fa6", -505, 610, "vollmarcant", 2, 778],
  ["F", "#a31414", -1520, 652, "fuxelbau", 2, 852],
  ["Z", "#a321c2", -654, 793, "zarbex", 2, 807],
  ["D", "#6b6b6b", -1226, 1053, null, 0, null],
  ["A", "#f5a623", -575, 1186, "anaaja", 2, 508],
  ["M", "#151515", -394, 1142, "montanablack88", 2, 451],
  ["I", "#bff01f", -300, 1261, "inoiizy", 2, 420],
  ["S", "#f07db5", -471, 1387, "schradin", 2, 357],
  ["P", "#f5a623", 15, 114, "pumi", 2, 1212],
  ["S", "#f5a623", 64, 218, "dersterzik", 2, 1188, "Post"],
  ["D", "#151515", -62, 273, null, 0, null],
  ["B", "#5f5fe0", -44, 347, "einfachgustaf", 2, 1049, "Gustafs eigene Base"],
  ["D", "#f5a623", 168, 414, "debitorlp", 2, 1108],
  ["R", "#2fbf2f", 354, 253, "rgbpixel", 2, 1167],
  ["R", "#6ef0f0", -7, 607, "rohaze", 2, 687],
  ["F", "#6b6b6b", -81, 748, "fabo", 2, 660],
  ["L", "#e02424", 473, 699, "larslp", 2, 697],
  ["R", "#a31414", 77, 1020, "repaz", 2, null],
  ["T", "#1f2f9e", 211, 1293, "trymacs", 2, 541, "Titanen (Kopf trymacs für die Gruppe)"],
  ["S", "#bff01f", -658, 1669, "sebo", 2, 283, "Titanen"],
  ["H", "#bff01f", -304, 1748, "rvnxmango", 2, 238, "Pokémon-Stadt"],
  ["B", "#a321c2", 152, 1748, "bonjwa", 2, 179],
  ["M", "#2fbf2f", -27, 1897, "mahluna", 2, 58],
  ["M", "#6b6b6b", 397, 1903, "maxim", 2, 128],
  ["M", "#a3522d", -156, 2286, "mooo", 2, 16, "Startpunkt, Gustaf steht hier"],];

/**
 * Halte im Video ohne Marker auf Gustafs Karte: [Spieler, x, z, Sekunde, Ort aus]. Ort = häufigster Aufenthalt des
 * Spielers (Minimap-Positionen) oder sein Bauplatz vom 10.10.; Halte ganz ohne bekannten Ort fehlen (Elquaria/Rosemondy 38:04).
 */
export type TourStop = [string, number, number, number, "pos" | "bau"];
export const TOUR_STOPS: TourStop[] = [
];

/** Route in Reihenfolge des Videos: [x, z, Marker-Index oder -1 - Halt-Index]; gleiche Videostelle nur einmal */
export const TOUR_ROUTE: [number, number, number][] = [
  ...TOUR.map((m, i) => (m[6] === null ? null : ([m[6], m[2], m[3], i] as const))),
  ...TOUR_STOPS.map((s, i) => [s[3], s[1], s[2], -1 - i] as const),
]
  .filter((e) => e !== null)
  .sort((a, b) => a[0] - b[0] || a[3] - b[3])
  .filter((e, n, l) => !n || e[0] !== l[n - 1][0])
  .map(([, x, z, i]) => [x, z, i]);
