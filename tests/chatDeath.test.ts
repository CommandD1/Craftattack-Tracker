import assert from "node:assert/strict";
import { test } from "node:test";
import { chatDeathGerman, resolveKiller } from "@/lib/stats/chatDeath";

const players = new Map([["BlockBauer", "p1"], ["Mia_07", "p2"]]);
const de = (t: string, reads = 1) => chatDeathGerman(t, players, reads)?.message ?? null;

test("einfache Ursachen und Monster werden übersetzt", () => {
  assert.equal(de("drowned"), "ertrank");
  assert.equal(de("fell from a high place"), "fiel aus zu großer Höhe");
  assert.equal(de("was slain by Zombie"), "wurde von Zombie erschlagen");
  assert.equal(de("was shot by Skeleton"), "wurde von Skelett erschossen");
  assert.equal(de("was blown up by Creeper"), "wurde von Creeper in die Luft gesprengt");
});

test("Lesefehler der Texterkennung", () => {
  assert.equal(de("was slain bu Hither Skeleton"), "wurde von Witherskelett erschlagen");
  assert.equal(de("wag im algd, by Drowned"), "wurde von Ertrunkener getötet");
});

test("Spieler als Täter, auch verlesen, mit Waffe", () => {
  const r = chatDeathGerman("was slain by BlockBaver using [Klinge]", players, 1);
  assert.equal(r?.message, "wurde von BlockBauer mit [Klinge] erschlagen");
  assert.deepEqual(r?.killer, { name: "BlockBauer", playerId: "p1", mob: false });
});

test("Zusatz „while fighting“ und „while trying to escape“", () => {
  assert.equal(de("drowned uhile trying to escape Guardian"), "ertrank auf der Flucht vor Wächter");
  assert.equal(de("hit the ground too hard while fighting Mia_07"), "ist zu hart aufgeschlagen im Kampf gegen Mia_07");
});

test("Unbekannte Namen zählen erst, wenn sie mehrfach gleich gelesen wurden", () => {
  assert.equal(de("was slain by Klaus"), null);
  assert.equal(de("was slain by Klaus", 3), "wurde von Klaus erschlagen");
  assert.equal(resolveKiller("  ", players, true), null);
});

test("Deutsches bleibt, Unlesbares ergibt nichts", () => {
  assert.equal(de("ertrank."), "ertrank");
  assert.equal(de("ertrank §$%"), null);
  assert.equal(de("hat eine Kiste geöffnet"), null);
});
