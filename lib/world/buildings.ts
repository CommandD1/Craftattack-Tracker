/**
 * Bauwerke auf der Weltkarte (Ebene „Bauwerke“), Stand 1.1.2027.
 * Namen: Angaben des Nutzers, Servertour von EinfachGustaf (12.11.), WoIstJojos „CraftAttack News“ und die Orte-Recherche
 * (craftattack-stats docs/recherche/D-orte.md). Erbauer immer als einzelne Personen (Gruppen wie Titanen/Marineford aufgelöst).
 * Umrisse ungefähr, einmal berechnet und von Hand geprüft: aus der Kartenlandschaft (bebaute Fläche um den Ort), aus den
 * Laufwegen (Felder 4 × 4 Blöcke mit ≥ 20 s Aufenthalt, ohne Wasser) oder von Hand auf der Karte nachgezogen; wo weder Karte
 * noch Laufwege etwas zeigen, ein kleiner Kreis um den Ort. Skripte: Scratchpad bauwerke.py, bw/seg.mjs, pick.py.
 */
export type Building = {
  id: string;
  name: string;
  /** Erbauer/Besitzer [Spieler-ID, Name] */
  by: [string, string][];
  note?: string;
  /** Umriss nur geschätzt: "form" = nach Laufwegen, "ort" = bloß ein Kreis um die Stelle; sonst gezeichnet oder von der Karte */
  rough?: "form" | "ort";
  /** Umriss [x, z, x, z, …] */
  poly: number[];
};

export const BUILDINGS: Building[] = [
  { id: "spawn", name: "Spawnplattform", by: [], note: "Start mit der Elytra", poly: [72, -24, 76, -24, 108, -8, 120, 4, 120, 36, 112, 44, 108, 44, 92, 40, 84, 36, 80, 32, 76, 20, 72, -20] },
  { id: "tradinghalle", name: "Villager-Tradinghalle", by: [["pumi", "Pumi"], ["thejocraft", "TheJoCraft"], ["logo", "Logo"]], note: "Vor allem von Pumi, mit Hilfe von TheJoCraft und Logo; für alle", poly: [-56, 120, -52, 108, -40, 96, 8, 52, 16, 48, 20, 48, 36, 52, 92, 80, 100, 88, 104, 96, 104, 132, 96, 152, 84, 168, 64, 184, 48, 192, 12, 192, -40, 164, -48, 148, -56, 124] },
  { id: "turm", name: "Turm mit Uhrwerk", by: [["pumi", "Pumi"], ["thejocraft", "TheJoCraft"]], note: "Turm von Pumi, Uhrwerk von TheJoCraft", poly: [-254, 117, -252, 107, -248, 101, -247, 100, -238, 97, -234, 96, -221, 102, -217, 112, -216, 115, -221, 126, -222, 127, -225, 129, -234, 131, -242, 130, -245, 129, -251, 126, -252, 125] },
  { id: "titanen-trading", rough: "form", name: "Tradinghalle der Titanen", by: [["trymacs", "Trymacs"], ["eliasn97", "eliasn97"], ["krokoboss", "Krokoboss"], ["niek", "Niek"], ["repaz", "Repaz"], ["gamerstime", "GTimeTV"], ["handofblood", "HandOfBlood"], ["sidneyeweka", "sidneyeweka"], ["willygaminghd", "WillyGamingHD"]], note: "Drumherum Farmen der Titanen; an Trymacs' Haus", poly: [56, 824, 68, 792, 72, 788, 116, 764, 144, 764, 160, 772, 184, 820, 184, 824, 172, 864, 164, 872, 136, 888, 104, 896, 92, 896, 72, 880, 64, 864, 56, 844] },
  { id: "titanen-farmen", name: "Farmbereich der Titanen", by: [["trymacs", "Trymacs"], ["eliasn97", "eliasn97"], ["krokoboss", "Krokoboss"], ["niek", "Niek"], ["repaz", "Repaz"], ["gamerstime", "GTimeTV"], ["handofblood", "HandOfBlood"], ["sidneyeweka", "sidneyeweka"], ["willygaminghd", "WillyGamingHD"]], poly: [-8, 896, 0, 820, 36, 820, 48, 824, 64, 832, 72, 840, 88, 892, 88, 908, 80, 924, 52, 952, 44, 956, 28, 960, 16, 960, 0, 944, -8, 924] },
  { id: "aot-stadt", name: "Attack-on-Titan-Stadt", by: [["trymacs", "Trymacs"], ["eliasn97", "eliasn97"], ["krokoboss", "Krokoboss"], ["niek", "Niek"], ["repaz", "Repaz"], ["gamerstime", "GTimeTV"], ["handofblood", "HandOfBlood"], ["sidneyeweka", "sidneyeweka"], ["willygaminghd", "WillyGamingHD"]], note: "Rote Dächer innerhalb der Mauer", poly: [21, 1552, 21, 1174, 48, 1111, 120, 1057, 206, 1039, 300, 1066, 363, 1129, 394, 1228, 394, 1552] },
  { id: "zarbex-haus", name: "Haus von Zarbex", by: [["zarbex", "Zarbex"]], poly: [-656, 972, -628, 936, -596, 928, -592, 928, -568, 932, -560, 972, -560, 976, -568, 992, -600, 1004, -604, 1004, -612, 1000, -656, 976] },
  { id: "tankstelle", name: "Halloween-Tankstelle", by: [["zarbex", "Zarbex"]], note: "Bauprojekt von Zarbex", poly: [-680, 800, -660, 792, -644, 792, -640, 796, -620, 824, -620, 828, -636, 840, -644, 844, -656, 844, -680, 824] },
  { id: "atlantis", name: "Atlantis mit Amphitheater", by: [["crocodileandy", "Crocodileandy"]], note: "Base von Crocodileandy; im Theater war die Talentshow (27.10.), gesungen haben Mahluna und Balui", poly: [-722, -2, -705, -45, -665, -62, -650, -105, -620, -125, -575, -125, -545, -100, -550, -60, -565, -10, -575, 30, -610, 45, -663, 58, -705, 40] },
  { id: "weihnachtsdorf", name: "Weihnachtsdorf", by: [["champ-creations", "Champ_Creations"], ["pumi", "Pumi"]], poly: [-1396, 1596, -1384, 1588, -1368, 1588, -1356, 1592, -1352, 1596, -1332, 1620, -1332, 1624, -1344, 1648, -1376, 1680, -1380, 1680, -1396, 1660] },
  { id: "ghg-trading", rough: "form", name: "Villager-Tradinghall (GHG)", by: [["ryole", "Ryole"], ["merleperle", "merleperle"]], note: "Auch von anderen GHG-Mitgliedern genutzt", poly: [1820, -1036, 1824, -1048, 1828, -1052, 1852, -1056, 1856, -1056, 1880, -1052, 1884, -1044, 1884, -1040, 1848, -1020, 1840, -1016, 1836, -1016, 1824, -1020, 1820, -1032] },
  { id: "startinsel", name: "Startinsel mit Mine", by: [["papaplatte", "Papaplatte"], ["rumathra", "Rumathra"], ["rosemondy", "rosemondy"], ["chefstrobel", "chefstrobel"], ["noway4u", "noway4u"], ["metashi12", "metashi12"], ["justnoah", "justNoah"]], note: "Der Marineford-Bauer", poly: [1447, -1552, 1451, -1554, 1476, -1564, 1479, -1564, 1482, -1563, 1484, -1562, 1491, -1554, 1496, -1534, 1486, -1527, 1483, -1527, 1480, -1528, 1453, -1538, 1448, -1541, 1447, -1551] },
  { id: "faister-farmen", name: "Farmbereich von Faister", by: [["faister", "Faister"]], poly: [-940, -1784, -928, -1856, -924, -1860, -916, -1860, -908, -1856, -896, -1808, -896, -1780, -916, -1764, -928, -1764, -940, -1772] },
  { id: "urutox-trading", name: "Tradinghall von Urutox", by: [["urutox", "Urutox"]], poly: [464, -1273, 494, -1273, 494, -1253, 464, -1253] },
  { id: "faister", name: "Eigenes Biom (Faister)", by: [["faister", "Faister"]], poly: [-1052, -1724, -984, -1728, -980, -1728, -964, -1720, -960, -1660, -960, -1656, -968, -1648, -1000, -1640, -1004, -1640, -1020, -1644, -1028, -1648, -1048, -1676, -1052, -1688] },
  { id: "huytastic", name: "Asiatischer Tempel", by: [["huytastic", "Huytastic"]], poly: [-296, -1800, -260, -1852, -248, -1852, -224, -1848, -220, -1840, -212, -1784, -212, -1780, -216, -1772, -228, -1760, -276, -1760, -288, -1768, -296, -1788] },
  { id: "marineford", name: "Marineford", by: [["papaplatte", "Papaplatte"], ["rumathra", "Rumathra"], ["rosemondy", "rosemondy"], ["chefstrobel", "chefstrobel"], ["noway4u", "noway4u"], ["metashi12", "metashi12"], ["justnoah", "justNoah"]], note: "Papaplattes Großprojekt nach One Piece", poly: [1405, -1640, 1398, -1582, 1376, -1528, 1342, -1481, 1298, -1445, 1246, -1423, 1190, -1415, 1134, -1423, 1082, -1445, 1038, -1481, 1004, -1528, 982, -1582, 975, -1640, 982, -1698, 1004, -1752, 1038, -1799, 1082, -1835, 1134, -1857, 1190, -1865, 1246, -1857, 1298, -1835, 1342, -1799, 1376, -1752, 1398, -1698] },
  { id: "kedos", name: "Strandparadies", by: [["kedos", "Kedos"]], poly: [-156, -1516, -152, -1548, -144, -1552, -120, -1556, -112, -1556, -100, -1552, -92, -1548, -72, -1532, -72, -1500, -96, -1472, -100, -1468, -108, -1464, -128, -1464, -156, -1504] },
  { id: "maudado", name: "Schnecken-Base", by: [["maudado", "maudado"]], poly: [-108, -1328, -92, -1380, -84, -1388, -64, -1388, -48, -1372, -44, -1364, -44, -1352, -48, -1336, -52, -1328, -68, -1316, -84, -1308, -100, -1308, -108, -1324] },
  { id: "zombey-rest", name: "Ancient-City-Restaurant", by: [["zombey", "Zombey"]], note: "Unterirdisch", poly: [-236, -1388, -232, -1388, -232, -1384, -236, -1384] },
  { id: "elina", rough: "ort", name: "Mob-Base", by: [["awesomeelina", "AwesomeElina"]], poly: [486, -1496, 481, -1483, 468, -1478, 455, -1483, 450, -1496, 455, -1509, 468, -1514, 481, -1509] },
  { id: "kirche", name: "Kirche", by: [["elquaria", "Elquaria"], ["rosemondy", "rosemondy"]], note: "Hochzeit (20.10.) und Exorzismus (21.10.); daneben Roses Villa", poly: [684, -1488, 685, -1489, 690, -1493, 694, -1496, 700, -1499, 713, -1496, 716, -1493, 718, -1488, 717, -1484, 716, -1481, 712, -1477, 698, -1479, 695, -1480, 688, -1485] },
  { id: "urutox", name: "Zug-Base", by: [["urutox", "Urutox"]], poly: [256, -1228, 280, -1256, 284, -1256, 292, -1252, 300, -1236, 300, -1232, 292, -1224, 276, -1216, 272, -1216, 256, -1220] },
  { id: "oelplattform", name: "Ölbohrplattform (Base von CastCrafter)", by: [["castcrafter", "CastCrafter"]], note: "Heikos Bohrinsel (Jojo)", poly: [1408, -2400, 1592, -2400, 1592, -2214, 1408, -2214] },
  { id: "merle", name: "Inselhaus", by: [["merleperle", "merleperle"]], poly: [1604, -1884, 1608, -1892, 1616, -1900, 1640, -1916, 1644, -1916, 1668, -1912, 1688, -1904, 1692, -1900, 1692, -1896, 1688, -1864, 1672, -1824, 1664, -1816, 1652, -1816, 1604, -1864] },
  { id: "diner", name: "Bastis Diner", by: [["bastighg", "BastiGHG"], ["rotpilz", "Rotpilz"]], note: "Mit Rotpilz' Basis daneben", poly: [1897, -1806, 1957, -1806, 1957, -1745, 1897, -1745] },
  { id: "amerika", name: "Amerika", by: [["rotpilz", "Rotpilz"]], poly: [1904, -1534, 1901, -1520, 1891, -1508, 1877, -1500, 1860, -1497, 1843, -1500, 1829, -1508, 1819, -1520, 1816, -1534, 1819, -1548, 1829, -1560, 1843, -1568, 1860, -1571, 1877, -1568, 1891, -1560, 1901, -1548] },
  { id: "gambo", name: "Klemmbausteinhaus (Gambo)", by: [["gambo", "Gambo"]], poly: [1784, -1284, 1788, -1296, 1804, -1316, 1820, -1316, 1836, -1308, 1852, -1280, 1852, -1276, 1828, -1240, 1824, -1240, 1800, -1248, 1788, -1260, 1784, -1280] },
  { id: "ryole", name: "Loch mit Haus", by: [["ryole", "Ryole"]], poly: [1946, -1321, 1995, -1357, 1997, -1358, 2003, -1358, 2007, -1357, 2010, -1356, 2011, -1355, 2015, -1339, 2016, -1329, 2015, -1324, 2006, -1306, 2005, -1305, 2002, -1303, 1987, -1298, 1980, -1296, 1977, -1296, 1965, -1301, 1957, -1305, 1947, -1315, 1946, -1318] },
  { id: "bergiwood", name: "Bergiwood", by: [["herrbergmann", "HerrBergmann"]], poly: [2002, -1258, 2068, -1264, 2076, -1261, 2083, -1255, 2095, -1208, 2095, -1207, 2092, -1205, 2086, -1202, 2073, -1197, 2070, -1197, 2061, -1198, 2052, -1200, 2022, -1228, 2005, -1253] },
  { id: "fussball", name: "Fußballfeld", by: [], note: "Fußball-Event 12.10.", poly: [2284, -1168, 2288, -1184, 2312, -1184, 2328, -1176, 2328, -1172, 2324, -1140, 2320, -1128, 2304, -1124, 2300, -1124, 2288, -1136, 2284, -1144] },
  { id: "arena", rough: "ort", name: "PvP-Arena", by: [["einholzkopf", "einHolzkopf"]], note: "PvP-Turnier 16.10.", poly: [1980, -1016, 1975, -1003, 1962, -998, 1949, -1003, 1944, -1016, 1949, -1029, 1962, -1034, 1975, -1029] },
  { id: "henkenbergen", name: "Berg-Base", by: [["henkenbergen", "Henkenbergen"]], poly: [3392, -1294, 3393, -1300, 3394, -1302, 3407, -1325, 3410, -1330, 3414, -1334, 3419, -1335, 3422, -1335, 3424, -1334, 3432, -1325, 3427, -1314, 3403, -1283, 3397, -1280, 3395, -1280, 3392, -1291] },
  { id: "aditotoro", name: "Golfresort", by: [["aditotoro", "aditotoro"]], poly: [3473, -1076, 3477, -1090, 3478, -1092, 3493, -1115, 3501, -1121, 3547, -1123, 3564, -1117, 3578, -1089, 3580, -1078, 3576, -1073, 3550, -1066, 3546, -1065, 3473, -1071] },
  { id: "noty", name: "Noty-Express-Lager", by: [["nooreax", "nooreax"], ["dimeax", "Dimeax"], ["norman", "NORMAN"]], poly: [1688, -1114, 1830, -1114, 1830, -995, 1688, -995] },
  { id: "platin", name: "Farmen im Kreis", by: [["platin", "Platin"]], poly: [2116, -993, 2111, -966, 2095, -944, 2073, -928, 2046, -923, 2019, -928, 1997, -944, 1981, -966, 1976, -993, 1981, -1020, 1997, -1042, 2019, -1058, 2046, -1063, 2073, -1058, 2095, -1042, 2111, -1020] },
  { id: "stegi", rough: "form", name: "Tamagotchi", by: [["stegi", "Stegi"]], poly: [1400, -918, 1397, -905, 1390, -893, 1378, -886, 1365, -883, 1352, -886, 1340, -893, 1333, -905, 1330, -918, 1333, -931, 1340, -943, 1352, -950, 1365, -953, 1378, -950, 1390, -943, 1397, -931] },
  { id: "veni", rough: "ort", name: "KI-Rechenzentrum", by: [["veni", "Veni"]], poly: [1617, -797, 1612, -784, 1599, -779, 1586, -784, 1581, -797, 1586, -810, 1599, -815, 1612, -810] },
  { id: "badehaus", rough: "ort", name: "Badehaus", by: [["einholzkopf", "einHolzkopf"]], poly: [2611, -901, 2606, -888, 2593, -883, 2580, -888, 2575, -901, 2580, -914, 2593, -919, 2606, -914] },
  { id: "exsl", name: "Steinstadt mit Burgerladen", by: [["exsl95", "Exsl95"]], poly: [2192, -512, 2204, -548, 2212, -556, 2240, -576, 2288, -576, 2308, -572, 2320, -564, 2328, -556, 2336, -544, 2348, -524, 2348, -504, 2340, -456, 2316, -432, 2300, -424, 2288, -420, 2264, -420, 2244, -424, 2224, -432, 2192, -476] },
  { id: "sintica", rough: "ort", name: "Tempel (Sintica)", by: [["sintica", "Sintica"]], poly: [1237, -403, 1232, -390, 1219, -385, 1206, -390, 1201, -403, 1206, -416, 1219, -421, 1232, -416] },
  { id: "darnassus", name: "Darnassus", by: [["felikah", "Felikah"], ["petrit", "Petrit"]], note: "WoW-Dorf von Felikah", poly: [260, -988, 300, -1048, 304, -1048, 416, -1012, 420, -1008, 420, -1000, 400, -964, 364, -936, 316, -932, 304, -932, 292, -936, 284, -940, 272, -948, 260, -984] },
  { id: "upminaa", name: "Hütte mit Pferdestall", by: [["upminaa", "upminaa"]], poly: [56, -912, 92, -920, 104, -920, 104, -888, 92, -876, 80, -876, 76, -880, 60, -900, 56, -908] },
  { id: "hugo", name: "One Piece (Hugos Wüste)", by: [["letshugo", "LetsHugo"]], note: "Brannte am 15.10., später gesprengt", poly: [58, -822, 98, -846, 142, -838, 158, -806, 178, -778, 162, -748, 138, -732, 98, -728, 68, -736, 48, -766, 46, -798] },
  { id: "blizzor", name: "Vulkan", by: [["blizzor", "Blizzor"]], poly: [-234, -828, -190, -841, -145, -828, -113, -796, -100, -758, -106, -706, -138, -668, -183, -655, -228, -668, -266, -694, -286, -738, -276, -790] },
  { id: "rewi", name: "Verlassene Stadt", by: [["rewinside", "Rewinside"], ["toobad", "TooBad"]], poly: [476, -684, 488, -728, 508, -732, 516, -732, 532, -724, 540, -716, 544, -708, 544, -696, 536, -668, 532, -664, 488, -664, 476, -680] },
  { id: "nessy", name: "Winkelgasse", by: [["dienessyy", "nessyssary"], ["zander", "Zander"]], poly: [776, -412, 804, -452, 808, -452, 832, -440, 836, -432, 836, -424, 824, -376, 820, -372, 796, -372, 776, -376] },
  { id: "earliboy", name: "Haus (earliboy)", by: [["earliboy", "earliboy"]], poly: [1024, -460, 1028, -460, 1052, -456, 1064, -432, 1064, -388, 1028, -388, 1024, -444] },
  { id: "dhalucard", name: "Switch-Haus", by: [["dhalucard", "Dhalucard"]], poly: [1090, -308, 1108, -308, 1108, -290, 1090, -290] },
  { id: "balui", name: "Holzhütte (Balui)", by: [["balui", "Balui"]], poly: [584, -368, 600, -396, 604, -396, 620, -388, 640, -340, 640, -336, 588, -336, 584, -356] },
  { id: "flocke", name: "Turm (Flocke)", by: [["flocke", "Flocke"]], poly: [275, -304, 285, -329, 287, -331, 297, -339, 309, -329, 311, -326, 313, -319, 315, -307, 305, -286, 297, -285, 294, -286, 277, -297, 276, -299, 275, -303] },
  { id: "jo", name: "Hebel-Base", by: [["thejocraft", "TheJoCraft"]], note: "Villager Express (Jojo)", poly: [532, -152, 556, -192, 564, -200, 584, -204, 596, -204, 620, -184, 624, -172, 624, -140, 616, -124, 604, -120, 596, -120, 532, -140] },
  { id: "luke", rough: "ort", name: "Blaue Schafe", by: [["lukeucraft", "LukeUCraft"]], poly: [-173, -47, -179, -33, -193, -27, -207, -33, -213, -47, -207, -61, -193, -67, -179, -61] },
  { id: "spark", name: "Vampirschloss", by: [["sparkofphoenixtv", "sparkofphoenixtv"]], poly: [330, -62, 386, -62, 386, 0, 330, 0] },
  { id: "buehne", name: "Konzertbühne", by: [["balui", "Balui"]], note: "Balui-Konzert 18.10.", poly: [128, -132, 152, -140, 156, -140, 164, -104, 164, -96, 160, -92, 144, -92, 140, -96, 136, -104, 128, -128] },
  { id: "dimeax", rough: "ort", name: "Fliegendes Schiff", by: [["dimeax", "Dimeax"]], poly: [-532, -1399, -539, -1381, -557, -1374, -575, -1381, -582, -1399, -575, -1417, -557, -1424, -539, -1417] },
  { id: "jennyan", rough: "ort", name: "Erstes Haus (JenNyan)", by: [["ijennyan", "JenNyan"]], poly: [-642, -1057, -646, -1046, -657, -1042, -668, -1046, -672, -1057, -668, -1068, -657, -1072, -646, -1068] },
  { id: "gomme", rough: "ort", name: "Haus im Tal", by: [["gommehd", "GommeHD"]], poly: [-309, -1072, -314, -1059, -327, -1054, -340, -1059, -345, -1072, -340, -1085, -327, -1090, -314, -1085] },
  { id: "clym", name: "Mittelalter-Loch", by: [["clym", "Clym"]], poly: [-408, -958, -413, -932, -428, -910, -450, -895, -476, -890, -502, -895, -524, -910, -539, -932, -544, -958, -539, -984, -524, -1006, -502, -1021, -476, -1026, -450, -1021, -428, -1006, -413, -984] },
  { id: "lesley", name: "Haus mit Eisenfarm", by: [["lesleybunny", "LesleyBunny"]], poly: [-924, -708, -900, -748, -888, -748, -852, -716, -852, -712, -860, -704, -884, -684, -892, -680, -896, -680, -924, -700] },
  { id: "tridan", name: "Smaragdstadt-Weg", by: [["tridanyt", "TriDanYT"]], poly: [-823, -660, -700, -660, -700, -540, -823, -540] },
  { id: "paulberger", name: "Paulberger mit Villa", by: [["iicrimax", "iiCrimax"], ["syou", "SYou"]], poly: [-468, -552, -464, -572, -452, -576, -448, -576, -444, -556, -444, -548, -460, -540, -464, -540, -468, -544] },
  { id: "bikini", name: "Bikini Bottom", by: [["annagazanis", "AnnaGazanis"], ["minuself", "MinusElf"]], poly: [-1548, -472, -1536, -524, -1516, -552, -1496, -560, -1480, -560, -1464, -552, -1440, -492, -1440, -484, -1480, -440, -1508, -440, -1524, -448, -1536, -456, -1548, -468] },
  { id: "space", name: "Base von SpaceMitX", by: [["spacemitx", "SpaceMitX"]], note: "Dauerziel: Lager gesprengt 17.10., Sebo 23×", poly: [-680, -396, -652, -412, -648, -412, -648, -392, -664, -372, -668, -372, -676, -380, -680, -392] },
  { id: "ioser", rough: "ort", name: "Hütte (iOser)", by: [["ioser100", "iOser100"]], poly: [-661, 158, -666, 171, -679, 176, -692, 171, -697, 158, -692, 145, -679, 140, -666, 145] },
  { id: "caravas", rough: "ort", name: "Equipment-Base", by: [["caravas", "Caravas"]], poly: [-272, 357, -277, 370, -290, 375, -303, 370, -308, 357, -303, 344, -290, 339, -277, 344] },
  { id: "marcant", name: "Timmy der Wal", by: [["vollmarcant", "Vollmarcant"]], poly: [-520, 636, -488, 596, -484, 596, -480, 624, -480, 628, -492, 640, -520, 640] },
  { id: "fuxel", name: "Japanische Tore", by: [["fuxelbau", "Fuxelbau"]], poly: [-1568, 620, -1528, 612, -1504, 630, -1502, 670, -1516, 700, -1543, 712, -1570, 695, -1580, 655] },
  { id: "festung", name: "Festungs-Endportal", by: [], note: "Treffpunkt zum End-Event 24.10.", poly: [-1240, 1089, -1230, 1085, -1228, 1085, -1217, 1086, -1199, 1091, -1196, 1107, -1203, 1111, -1228, 1114, -1230, 1113, -1235, 1107, -1238, 1099, -1240, 1090] },
  { id: "paleste", name: "Paläste", by: [["anaaja", "anaaja"]], poly: [-584, 1188, -564, 1172, -556, 1172, -544, 1184, -544, 1188, -560, 1200, -564, 1200, -584, 1192] },
  { id: "monte", name: "Montes Haus im Kirschhain", by: [["montanablack88", "MontanaBlack88"]], poly: [-456, 1108, -444, 1100, -440, 1100, -408, 1104, -376, 1128, -376, 1160, -380, 1164, -384, 1164, -412, 1156, -440, 1144, -456, 1128] },
  { id: "matsch", name: "Matsch-Biom", by: [["inoiizy", "inoiizy"]], poly: [-328, 1280, -324, 1256, -304, 1248, -288, 1248, -280, 1284, -280, 1288, -284, 1296, -292, 1296, -328, 1284] },
  { id: "schloss", name: "Schloss Neuschwanstein", by: [["schradin", "Schradin"], ["logo", "Logo"]], note: "Gebaut von Logo für Schradin", poly: [-548, 1384, -540, 1376, -488, 1364, -484, 1364, -436, 1368, -432, 1380, -432, 1384, -436, 1392, -444, 1404, -452, 1408, -500, 1428, -512, 1432, -540, 1432, -548, 1416] },
  { id: "post", name: "Post", by: [["dersterzik", "DerSterzik"]], note: "Sterziks Post (Shop)", poly: [36, 216, 44, 196, 52, 188, 72, 188, 88, 196, 88, 224, 80, 232, 60, 240, 48, 240, 40, 232, 36, 224] },
  { id: "bank", name: "Bank", by: [["rohaze", "Rohaze"]], note: "Rohats Bank", poly: [24, 204, 44, 192, 52, 192, 60, 196, 64, 208, 64, 220, 60, 228, 52, 232, 40, 232, 24, 216] },
  { id: "gustaf", rough: "ort", name: "Klemmbausteinhaus (Gustaf)", by: [["einfachgustaf", "EinfachGustaf"]], poly: [-26, 347, -31, 360, -44, 365, -57, 360, -62, 347, -57, 334, -44, 329, -31, 334] },
  { id: "debitor", name: "Villa mit Pool", by: [["debitorlp", "DebitorLP"]], poly: [117, 378, 224, 378, 224, 540, 117, 540] },
  { id: "rgb", name: "Kornkreis und Hobbit-Höhle", by: [["rgbpixel", "RGBPixel"]], poly: [320, 268, 340, 228, 360, 204, 380, 204, 392, 208, 404, 216, 428, 252, 428, 284, 408, 312, 396, 320, 376, 324, 360, 324, 352, 320, 328, 304, 320, 276] },
  { id: "inka", name: "Inka-Statue", by: [["rohaze", "Rohaze"], ["inoiizy", "inoiizy"]], note: "„Goontempel“", poly: [-20, 596, -4, 592, 4, 592, 32, 616, 32, 620, 28, 632, 20, 640, -4, 640, -12, 636, -16, 620, -20, 600] },
  { id: "fabo", rough: "ort", name: "Pinguin", by: [["fabo", "Fabo"]], poly: [-61, 748, -67, 762, -81, 768, -95, 762, -101, 748, -95, 734, -81, 728, -67, 734] },
  { id: "lars", name: "Bauernhof mit Weizenfeld", by: [["larslp", "LarsLP"]], poly: [430, 648, 458, 605, 475, 585, 500, 605, 505, 660, 515, 700, 512, 742, 440, 745] },
  { id: "tnt", name: "TNT-Loch", by: [["thejocraft", "TheJoCraft"]], note: "100.000-TNT-Sprengung 31.10. (mit TNT-Golem)", poly: [930, 1142, 926, 1166, 915, 1186, 899, 1199, 880, 1204, 861, 1199, 845, 1186, 834, 1166, 830, 1142, 834, 1118, 845, 1098, 861, 1085, 880, 1080, 899, 1085, 915, 1098, 926, 1118] },
  { id: "sebo", name: "Pier", by: [["sebo", "Sebo"]], poly: [-714, 1633, -637, 1633, -637, 1795, -714, 1795] },
  { id: "mango", name: "Pokémon-Stadt", by: [["rvnxmango", "RvNxMango"]], poly: [-350, 1742, -300, 1742, -300, 1712, -290, 1712, -290, 1742, -240, 1745, -238, 1800, -250, 1848, -350, 1848] },
  { id: "bonjwa", name: "Berg mit Trading Hall", by: [["bonjwa", "bonjwa"]], poly: [96, 1740, 100, 1736, 136, 1736, 168, 1752, 172, 1756, 172, 1760, 160, 1776, 152, 1784, 148, 1784, 116, 1760, 96, 1744] },
  { id: "basalt", name: "Basaltdorf", by: [["mahluna", "Mahluna"], ["zombey", "Zombey"]], poly: [-40, 1888, 0, 1852, 4, 1852, 44, 1880, 44, 1884, 40, 1928, 36, 1936, 28, 1944, 12, 1948, -4, 1948, -12, 1944, -16, 1940, -36, 1908, -40, 1892] },
  { id: "chemnitz", name: "Chemnitz", by: [["maxim", "Maxim"]], poly: [388, 1920, 468, 1884, 472, 1884, 476, 1888, 476, 1936, 464, 1948, 400, 1948, 388, 1924] },
  { id: "skate", rough: "ort", name: "Skatehalle", by: [["mooo", "MOOO"]], poly: [-136, 2286, -142, 2300, -156, 2306, -170, 2300, -176, 2286, -170, 2272, -156, 2266, -142, 2272] },
];

/** Mittelpunkt (Schwerpunkt der Ecken) für das Namensschild */
export function buildingCenter(b: Building): [number, number] {
  let x = 0, z = 0;
  const n = b.poly.length / 2;
  for (let i = 0; i < b.poly.length; i += 2) {
    x += b.poly[i];
    z += b.poly[i + 1];
  }
  return [Math.round(x / n), Math.round(z / n)];
}

/** Fläche (für die Reihenfolge der Schilder: große zuerst) */
export function buildingArea(b: Building): number {
  let a = 0;
  for (let i = 0, j = b.poly.length - 2; i < b.poly.length; j = i, i += 2) a += b.poly[j] * b.poly[i + 1] - b.poly[i] * b.poly[j + 1];
  return Math.abs(a) / 2;
}
