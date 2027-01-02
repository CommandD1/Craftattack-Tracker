import assert from "node:assert/strict";
import { test } from "node:test";
import { berlinDay, berlinHour, nextBerlinMidnight, splitByBerlinDay } from "@/lib/core/berlin";
import { berlinHourOf, berlinSlot, dayKey, dayStart, isValidDay, shiftDay } from "@/lib/core/days";

const H = 3600_000;
const at = (iso: string) => Date.parse(iso);

test("Tag wechselt um Mitternacht in Berlin, nicht in UTC", () => {
  assert.equal(dayKey(at("2026-12-07T22:59:59Z")), "2026-12-07");
  assert.equal(dayKey(at("2026-12-07T23:00:00Z")), "2026-12-08");
  assert.equal(dayKey(at("2026-07-07T21:59:59Z")), "2026-07-07");
  assert.equal(dayKey(at("2026-07-07T22:00:00Z")), "2026-07-08");
  assert.equal(dayKey(at("2026-12-31T23:30:00Z")), "2027-01-01");
});

test("Zeitumstellung: Tage mit 23 und 25 Stunden", () => {
  assert.equal(dayStart("2026-03-29"), at("2026-03-28T23:00:00Z"));
  assert.equal(dayStart("2026-03-30") - dayStart("2026-03-29"), 23 * H);
  assert.equal(dayStart("2026-10-25"), at("2026-10-24T22:00:00Z"));
  assert.equal(dayStart("2026-10-26") - dayStart("2026-10-25"), 25 * H);
  // 2 Uhr gibt es im März nicht, im Oktober zweimal
  assert.deepEqual(["00:30", "01:30"].map((t) => berlinHourOf(at(`2026-03-29T${t}:00Z`))), [1, 3]);
  assert.deepEqual(["00:30", "01:30"].map((t) => berlinHourOf(at(`2026-10-25T${t}:00Z`))), [2, 2]);
});

test("dayStart, shiftDay und nextBerlinMidnight passen für jeden Tag zweier Jahre zusammen", () => {
  let day = "2026-01-01";
  for (let i = 0; i < 730; i++) {
    const a = dayStart(day), next = shiftDay(day, 1);
    assert.equal(dayKey(a), day);
    assert.notEqual(dayKey(a - 1), day);
    assert.equal(berlinHourOf(a), 0);
    assert.equal(shiftDay(next, -1), day);
    assert.equal(nextBerlinMidnight(a), dayStart(next), day);
    assert.equal(nextBerlinMidnight(dayStart(next) - 1), dayStart(next), day);
    day = next;
  }
  assert.equal(day, "2028-01-01");
});

test("dayKey und berlinDay liefern dasselbe", () => {
  for (let t = at("2026-01-01T00:30:00Z"); t < at("2027-01-01T00:00:00Z"); t += H) assert.equal(dayKey(t), berlinDay(t));
});

test("Zeitraum wird an jeder Mitternacht geteilt, ohne Zeit zu verlieren", () => {
  const from = at("2026-10-24T18:00:00Z"), to = at("2026-10-26T05:00:00Z");
  const parts: [string, number][] = [];
  splitByBerlinDay(from, to, (day, a, b) => parts.push([day, (b - a) / H]));
  assert.deepEqual(parts, [["2026-10-24", 4], ["2026-10-25", 25], ["2026-10-26", 6]]);
});

test("Wochentag und Stunde, Prüfung von Tagesangaben", () => {
  assert.deepEqual(berlinSlot(at("2026-12-06T23:30:00Z")), { day: "2026-12-07", dow: 0, hour: 0 });
  assert.deepEqual(berlinSlot(at("2026-12-06T22:30:00Z")), { day: "2026-12-06", dow: 6, hour: 23 });
  assert.ok(isValidDay("2026-12-07"));
  for (const bad of ["2026-13-01", "7.12.2026", "", null, 20261207]) assert.ok(!isValidDay(bad), String(bad));
});

test("Stunden sind Zahlen (das deutsche Format liefert „14 Uhr“)", () => {
  const day = dayStart("2026-12-07");
  assert.deepEqual(Array.from({ length: 24 }, (_, h) => berlinHour(day + h * H + 1)), Array.from({ length: 24 }, (_, h) => h));
});
