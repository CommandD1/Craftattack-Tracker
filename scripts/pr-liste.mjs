// Liste aller gemergten Änderungen aus Git für die Projektseite (Vorschau): lib/preview/projectPrs.json
// Läuft in CI vor jedem Build. Ohne vollständige Git-Geschichte (flacher Checkout) bleibt die vorhandene Datei stehen.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = new URL("../lib/preview/projectPrs.json", import.meta.url);
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 32e6 });
const list = git("log", "--merges", "--first-parent", "--format=%aI%x1f%s%x1f%b%x1e")
  .split("\x1e")
  .map((r) => r.trim().split("\x1f"))
  .flatMap(([at, subject, body]) => {
    const pr = Number(subject?.match(/^Merge pull request #(\d+)/)?.[1]);
    const title = body?.split("\n")[0].trim();
    return pr && title ? [{ at, pr, title }] : [];
  })
  .reverse();
const old = JSON.parse(readFileSync(FILE, "utf8"));
if (list.length < old.length) console.log(`PR-Liste: nur ${list.length} statt ${old.length} im Git, Datei bleibt`);
else {
  writeFileSync(FILE, `[\n${list.map((x) => JSON.stringify(x)).join(",\n")}\n]\n`);
  console.log(`PR-Liste: ${list.length} Änderungen bis ${list.at(-1)?.at}`);
}
