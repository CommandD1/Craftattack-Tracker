import assert from "node:assert/strict";
import { test } from "node:test";
import { gapAt, mostlyGap, offlineZeros } from "@/lib/ui/dataGaps";

const MIN = 60_000;
const gaps = [{ from: 100 * MIN, to: 200 * MIN }];

test("gapAt: nur innerhalb der Lücke, die Ränder gehören zu den Messungen", () => {
  assert.equal(gapAt(gaps, 150 * MIN), gaps[0]);
  for (const t of [99, 100, 200, 201]) assert.equal(gapAt(gaps, t * MIN), null);
});

test("mostlyGap: ab der Hälfte des Abstands", () => {
  assert.ok(mostlyGap(gaps, 50 * MIN, 150 * MIN));
  assert.ok(!mostlyGap(gaps, 40 * MIN, 150 * MIN));
  assert.ok(!mostlyGap(gaps, 150 * MIN, 150 * MIN));
  assert.ok(!mostlyGap([], 0, MIN));
});

test("offlineZeros: ohne Lücke steht der Verlauf zwischen den Messungen auf 0", () => {
  assert.deepEqual(offlineZeros(0, 60 * MIN, []), [MIN, 59 * MIN]);
  assert.deepEqual(offlineZeros(0, 4 * MIN, []), []);
});

test("offlineZeros: in einer Datenlücke steht keine 0", () => {
  assert.deepEqual(offlineZeros(0, 300 * MIN, gaps), [MIN, 100 * MIN, 200 * MIN, 299 * MIN]);
  assert.deepEqual(offlineZeros(110 * MIN, 190 * MIN, gaps), []);
  // Reste unter fünf Minuten neben der Lücke zählen nicht
  assert.deepEqual(offlineZeros(97 * MIN, 300 * MIN, gaps), [200 * MIN, 299 * MIN]);
});
