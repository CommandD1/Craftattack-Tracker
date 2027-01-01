/**
 * Bauwerke auf der Weltkarte (Ebene „Bauwerke“). Namen, Erbauer und Hinweise vom Nutzer (1.1.2027).
 * Umrisse ungefähr, einmal berechnet: entweder aus der Kartenlandschaft (bebaute Fläche zusammenhängend um den Ort:
 * Turm, Startinsel, Tradinghalle, AoT-Stadt) oder aus den Laufwegen der Spieler (Felder 4 × 4 Blöcke mit mindestens
 * 20 s Aufenthalt, ohne Wasser, konvexe Hülle). Skript: Scratchpad bauwerke.py + bw/seg.mjs, Stand 1.1.2027.
 */
export type Building = {
  id: string;
  name: string;
  /** [Spieler-ID, Name] */
  by: [string, string][];
  /** Gruppe statt einzelner Erbauer */
  group?: string;
  note?: string;
  /** Umriss [x, z, x, z, …] */
  poly: number[];
};

export const BUILDINGS: Building[] = [
  { id: "spawn", name: "Spawnplattform", by: [], note: "Start mit der Elytra", poly: [72, -24, 76, -24, 108, -8, 120, 4, 120, 36, 112, 44, 108, 44, 92, 40, 84, 36, 80, 32, 76, 20, 72, -20] },
  { id: "tradinghalle", name: "Villager-Tradinghalle", by: [["pumi", "Pumi"], ["thejocraft", "TheJoCraft"], ["logo", "Logo"]], note: "Vor allem von Pumi, mit Hilfe von TheJoCraft und Logo", poly: [-54, 101, -50, 86, -48, 84, -6, 58, 13, 48, 17, 47, 24, 46, 28, 47, 40, 53, 60, 64, 69, 69, 102, 95, 103, 96, 104, 101, 104, 125, 103, 130, 102, 134, 99, 143, 93, 155, 91, 158, 88, 162, 84, 167, 79, 172, 74, 176, 70, 179, 67, 181, 59, 185, 52, 188, 49, 189, 37, 192, 13, 192, 8, 191, 4, 190, -5, 187, -17, 181, -20, 179, -24, 176, -29, 172, -34, 167, -38, 162, -41, 158, -43, 155, -49, 143, -52, 134, -53, 130, -54, 125] },
  { id: "turm", name: "Turm mit Uhrwerk", by: [["pumi", "Pumi"], ["thejocraft", "TheJoCraft"]], note: "Turm von Pumi, Uhrwerk von TheJoCraft", poly: [-254, 117, -252, 107, -248, 101, -247, 100, -238, 97, -234, 96, -221, 102, -217, 112, -216, 115, -221, 126, -222, 127, -225, 129, -234, 131, -242, 130, -245, 129, -251, 126, -252, 125] },
  { id: "titanen-trading", name: "Tradinghalle der Titanen", by: [], group: "Titanen", note: "Drumherum Farmen der Titanen", poly: [56, 824, 68, 792, 72, 788, 116, 764, 144, 764, 160, 772, 184, 820, 184, 824, 172, 864, 164, 872, 136, 888, 104, 896, 92, 896, 72, 880, 64, 864, 56, 844] },
  { id: "titanen-farmen", name: "Farmbereich der Titanen", by: [], group: "Titanen", poly: [-8, 896, 0, 820, 36, 820, 48, 824, 64, 832, 72, 840, 88, 892, 88, 908, 80, 924, 52, 952, 44, 956, 28, 960, 16, 960, 0, 944, -8, 924] },
  { id: "aot-stadt", name: "Attack-on-Titan-Stadt", by: [], poly: [-102, 1546, -81, 1233, -78, 1220, -76, 1213, -26, 1091, -25, 1089, -22, 1086, -8, 1076, 0, 1071, 6, 1068, 114, 1044, 120, 1043, 136, 1042, 164, 1044, 169, 1045, 177, 1047, 184, 1049, 196, 1053, 206, 1057, 213, 1060, 225, 1066, 234, 1071, 242, 1076, 248, 1080, 260, 1089, 265, 1093, 273, 1100, 286, 1113, 293, 1121, 297, 1126, 306, 1138, 310, 1144, 315, 1152, 320, 1161, 326, 1173, 329, 1180, 333, 1190, 337, 1202, 339, 1209, 341, 1217, 344, 1232, 345, 1239, 346, 1248, 346, 1290, 341, 1485, 340, 1494, 339, 1501, 336, 1516, 334, 1524, 332, 1531, 328, 1543, 324, 1553, 321, 1560, 315, 1572, 311, 1579, -33, 1642, -36, 1640, -44, 1633, -51, 1626, -84, 1584, -91, 1572, -98, 1557, -102, 1548] },
  { id: "zarbex-haus", name: "Haus von Zarbex", by: [["zarbex", "Zarbex"]], poly: [-656, 972, -628, 936, -596, 928, -592, 928, -568, 932, -560, 972, -560, 976, -568, 992, -600, 1004, -604, 1004, -612, 1000, -656, 976] },
  { id: "tankstelle", name: "Halloween-Tankstelle", by: [["zarbex", "Zarbex"]], note: "Bauprojekt von Zarbex", poly: [-680, 800, -660, 792, -644, 792, -640, 796, -620, 824, -620, 828, -636, 840, -644, 844, -656, 844, -680, 824] },
  { id: "atlantis", name: "Amphitheater in Atlantis", by: [["crocodileandy", "Crocodileandy"]], note: "Atlantis ist die Base von Crocodileandy. Hier war die Talentshow, gesungen haben Mahluna und Balui", poly: [-620, -44, -612, -44, -584, -32, -572, -24, -564, -4, -564, 0, -576, 0, -600, -4, -620, -40] },
  { id: "weihnachtsdorf", name: "Weihnachtsdorf", by: [["champ-creations", "Champ_Creations"], ["pumi", "Pumi"]], poly: [-1396, 1596, -1384, 1588, -1368, 1588, -1356, 1592, -1352, 1596, -1332, 1620, -1332, 1624, -1344, 1648, -1376, 1680, -1380, 1680, -1396, 1660] },
  { id: "ghg-trading", name: "Villager-Tradinghall (GHG)", by: [["ryole", "Ryole"], ["merleperle", "Merleperle"]], note: "Auch von anderen GHG-Mitgliedern genutzt", poly: [1820, -1036, 1824, -1048, 1828, -1052, 1852, -1056, 1856, -1056, 1880, -1052, 1884, -1044, 1884, -1040, 1848, -1020, 1840, -1016, 1836, -1016, 1824, -1020, 1820, -1032] },
  { id: "startinsel", name: "Startinsel mit Mine", by: [], group: "Marienefordbauer", poly: [1447, -1552, 1451, -1554, 1476, -1564, 1479, -1564, 1482, -1563, 1484, -1562, 1491, -1554, 1496, -1534, 1486, -1527, 1483, -1527, 1480, -1528, 1453, -1538, 1448, -1541, 1447, -1551] },
  { id: "faister-farmen", name: "Farmbereich von Faister", by: [["faister", "Faister"]], poly: [-940, -1784, -928, -1856, -924, -1860, -916, -1860, -908, -1856, -896, -1808, -896, -1780, -916, -1764, -928, -1764, -940, -1772] },
  { id: "urutox-trading", name: "Tradinghall von Urutox", by: [["urutox", "Urutox"]], poly: [444, -1280, 452, -1304, 464, -1316, 472, -1320, 476, -1320, 500, -1304, 544, -1268, 544, -1260, 472, -1212, 464, -1212, 448, -1228, 444, -1236] },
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
