import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const files = ["app", "components", "lib"].flatMap((d) => readdirSync(d, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => `${d}/${f}`));

/** Alle Schlüssel, unter denen die Seite im Browser speichert; Konstanten werden in derselben Datei aufgelöst */
function keysInCode() {
  const keys = new Map<string, string>();
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const [, arg] of src.matchAll(/(?:local|session)Storage\.setItem\(\s*([^,]+),/g)) {
      const name = arg.trim();
      const key = name.match(/^["'`]([^"'`$]+)["'`]$/)?.[1] ?? src.match(new RegExp(`const ${name.replace(/\W/g, "\\$&")}\\s*=\\s*["'\`]([^"'\`$]+)["'\`]`))?.[1];
      assert.ok(key, `${f}: Schlüssel „${name}“ als festen Text oder Konstante in derselben Datei schreiben, damit er geprüft werden kann`);
      keys.set(key, f);
    }
  }
  return keys;
}

test("Jeder Speicher-Schlüssel steht in cookie.md und in der Datenschutzerklärung", () => {
  const keys = keysInCode();
  assert.ok(keys.size >= 10, `nur ${keys.size} Schlüssel gefunden`);
  for (const [name, text] of [["cookie.md", readFileSync("cookie.md", "utf8")], ["Datenschutz", readFileSync("app/datenschutz/page.tsx", "utf8")]]) {
    const missing = [...keys].filter(([k]) => !text.includes(k)).map(([k, f]) => `${k} (${f})`);
    assert.deepEqual(missing, [], `fehlt in ${name}`);
  }
});

test("Die Seite selbst setzt keine Cookies (so steht es in cookie.md)", () => {
  for (const f of files) assert.doesNotMatch(readFileSync(f, "utf8"), /document\.cookie\s*=|cookies\(\)[^;]*\.set\(|["']set-cookie["']/i, f);
});
