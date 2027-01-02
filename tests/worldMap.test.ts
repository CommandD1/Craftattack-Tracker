import assert from "node:assert/strict";
import { test } from "node:test";
import { buildingAt, clipAt } from "@/app/weltkarte/layers";
import { BUILDINGS, buildingArea, buildingCenter } from "@/lib/world/buildings";
import type { ClipPin } from "@/lib/world/worldClips";

test("Bauwerke: eindeutige Kennung, mindestens drei Ecken, Fläche größer 0", () => {
  assert.equal(new Set(BUILDINGS.map((b) => b.id)).size, BUILDINGS.length);
  for (const b of BUILDINGS) {
    assert.ok(b.poly.length >= 6 && b.poly.length % 2 === 0 && b.poly.every(Number.isFinite), b.id);
    assert.ok(buildingArea(b) > 0, b.id);
  }
});

test("buildingAt: die Mitte trifft das Bauwerk oder ein kleineres darin", () => {
  let same = 0;
  BUILDINGS.forEach((b, i) => {
    const [x, z] = buildingCenter(b), hit = buildingAt([], 0, 0, x, z);
    if (hit === i) same++;
    else if (hit >= 0) assert.ok(buildingArea(BUILDINGS[hit]) < buildingArea(b), `${b.id} → ${BUILDINGS[hit].id}`);
  });
  assert.ok(same > BUILDINGS.length * 0.8, `${same} von ${BUILDINGS.length}`);
  assert.equal(buildingAt([], 0, 0, 1e6, 1e6), -1);
});

test("buildingAt: das Schild geht vor", () => {
  const [x, z] = buildingCenter(BUILDINGS[0]);
  assert.equal(buildingAt([{ i: 3, x: 10, y: 10, w: 50, h: 20 }], 30, 20, x, z), 3);
});

test("clipAt: Kästchen mit etwas Rand, bei Überlappung der zuletzt gezeichnete", () => {
  const clip = (x: number, z: number): ClipPin => ["c", "p", 0, x, z, 0, 0, 0, ""];
  const clips = [clip(0, 0), clip(2, 0), clip(500, 0)], view = { x: 0, z: 0, k: 1 };
  const hit = (px: number, shown = [0, 1, 2]) => clipAt(clips, shown, view, 200, 100, px, 50);
  assert.equal(hit(100), 1);
  assert.equal(hit(100, [0, 2]), 0);
  assert.equal(hit(107, [0]), 0);
  assert.equal(hit(108, [0]), -1);
});
