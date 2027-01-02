import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PARAMS, prepare, rng, simulate, type SimInput } from "@/lib/stats/forecastModel";

const DAYS = 21;
const line = (id: string, start: number, perDay: number) => prepare({ id, values: [Array.from({ length: DAYS }, (_, d) => start + d * perDay)] }, DAYS);
const input = (players: ReturnType<typeof line>[], over: Partial<SimInput> = {}): SimInput => ({
  players, start: players.map((p) => Float64Array.of(p.level[0][DAYS - 1])), end: DAYS, day0Weekday: 0, firstShare: 1, horizon: 40, runs: 60, par: DEFAULT_PARAMS, ...over,
});

test("prepare: Lücken nach Spielzeit der Tage verteilt, Summe bleibt", () => {
  const p = prepare({ id: "a", values: [[0, 10, 40, 40], [5, null, null, 45]] }, 4);
  assert.deepEqual([...p.gains[0]].slice(1), [10, 30, 0]);
  assert.deepEqual([...p.gains[1]].slice(1), [10, 30, 0]);
  assert.deepEqual([...p.level[1]], [5, 15, 45, 45]);
  assert.equal(p.first, 0);
});

test("prepare: vor dem ersten Stand unbekannt, sinkende Stände ergeben keinen Zuwachs", () => {
  const p = prepare({ id: "a", values: [[null, 100, 90, null]] }, 4);
  assert.ok(Number.isNaN(p.level[0][0]) && Number.isNaN(p.gains[0][1]));
  assert.equal(p.gains[0][2], 0);
  assert.ok(Number.isNaN(p.gains[0][3]));
  assert.equal(p.first, 1);
});

test("rng: gleicher Startwert, gleiche Folge, Werte in [0, 1)", () => {
  const a = rng(7), b = rng(7);
  for (let i = 0; i < 1000; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});

test("simulate: gleichmäßiger Zuwachs wird fortgeschrieben, der Schnellere überholt", async () => {
  // Stand heute: a 1200 (+10 je Tag), b 1105 (+30 je Tag) → b holt je Tag 20 auf und ist am fünften Tag vorbei
  const { results } = await simulate(input([line("a", 1000, 10), line("b", 505, 30)]));
  const [a, b] = results[0];
  assert.deepEqual([a?.rank, b?.rank, b?.above, a?.below], [1, 2, "a", "b"]);
  assert.ok(Math.abs(b!.value7[1] - (1105 + 7 * 30)) < 1, `Stand nach 7 Tagen: ${b!.value7[1]}`);
  assert.deepEqual([b!.up!.p, b!.upWho, a!.downWho], [1, "a", "b"]);
  assert.ok(b!.up!.mid >= 4 && b!.up!.mid <= 6, `überholt nach ${b!.up!.mid} Tagen`);
  assert.deepEqual([a!.rank30[1], b!.rank30[1]], [2, 1]);
});

test("simulate: wiederholbar; ohne Startstand keine Prognose", async () => {
  const inp = input([line("a", 1000, 10), line("b", 500, 30)]);
  assert.deepEqual(await simulate(inp), await simulate(inp));
  const { results } = await simulate({ ...inp, start: [inp.start[0], Float64Array.of(NaN)] });
  assert.equal(results[0][1], null);
});
