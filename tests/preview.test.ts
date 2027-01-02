import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { validKeys } from "@/lib/preview/previewKey";
import { PREVIEW_PAGES } from "@/lib/preview/previewPages";

test("Übersicht nennt jede Vorschau-Seite genau einmal", () => {
  const dirs = readdirSync("app/vorschau/[key]", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("/page.tsx")).map((f) => f.slice(0, -"/page.tsx".length));
  assert.deepEqual(PREVIEW_PAGES.map((p) => p.path).sort(), dirs.sort());
});

test("Schlüsselwechsel: der alte gilt bis zu seinem Datum, zu kurze nie", () => {
  const neu = "n".repeat(20), alt = "a".repeat(20), at = (d: string) => Date.parse(`${d}T12:00:00Z`);
  const text = `${neu}\n${alt} 2027-02-01\n`;
  assert.deepEqual(validKeys(text, at("2027-02-01")), [neu, alt]);
  assert.deepEqual(validKeys(text, at("2027-02-02")), [neu]);
  assert.deepEqual(validKeys(`${neu}\n${alt}`, at("2027-01-01")), [neu]);
  assert.deepEqual(validKeys("kurz\nauchkurz 2099-01-01", at("2027-01-01")), []);
  assert.deepEqual(validKeys("", at("2027-01-01")), []);
});
