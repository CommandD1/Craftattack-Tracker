// Handy-Prüfung: Höhe, Breite, DOM-Größe und HTML-Gewicht (in KB, dahinter der RSC-Anteil) der öffentlichen Seiten auf einem 390 px breiten Bildschirm.
// Von Hand vor größeren Umbauten, gegen einen Production-Build (nicht im Dauerbetrieb):
//   node scripts/handy.mjs http://127.0.0.1:3000            alle Seiten aus der Sitemap plus YouTube
//   node scripts/handy.mjs http://127.0.0.1:3000 /tode …    nur diese
// Playwright ist keine Abhängigkeit: PLAYWRIGHT_DIR = Ordner eines Projekts, in dem es installiert ist.
// Endet mit 1, wenn eine Seite über einer Grenze liegt. Grenzen stehen auch in CLAUDE.md.
import { createRequire } from "node:module";
import path from "node:path";

const LIMITS = { height: 6000, dom: 5000, html: 600 };
/** Textseiten zum Durchlesen: dürfen höher sein */
const LONG = ["/so-funktionierts", "/neuigkeiten"];
const WIDTH = 390;
const EXTRA = ["/youtube/videos", "/youtube/creator", "/youtube/streams", "/youtube/reaktionen", "/youtube/fans"];

const [base, ...given] = process.argv.slice(2);
if (!base) {
  console.error("Aufruf: node scripts/handy.mjs <Adresse> [/seite …]");
  process.exit(2);
}
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? process.cwd(), "package.json"))("playwright");

async function allPages() {
  const xml = await (await fetch(`${base}/sitemap.xml`)).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  // ein Profil steht für alle
  const profile = paths.find((p) => p.startsWith("/spieler/"));
  return [...paths.filter((p) => !p.startsWith("/spieler/")), ...EXTRA, ...(profile ? [profile] : [])];
}

const browser = await chromium.launch();
// Seiten ohne „headless“ im Namen abrufen, sonst bremst der vorgeschaltete Cache wie bei Crawlern
const context = await browser.newContext({ userAgent: "actracker-check", viewport: { width: WIDTH, height: 844 }, isMobile: true, hasTouch: true });
let over = 0;
for (const url of given.length ? given : await allPages()) {
  const page = await context.newPage();
  try {
    const res = await page.goto(base + url, { waitUntil: "load", timeout: 45_000 });
    const body = await res.text();
    const html = Math.round(Buffer.byteLength(body) / 1024);
    const rsc = Math.round([...body.matchAll(/self\.__next_f\.push\((.*?)\)<\/script>/gs)].reduce((s, m) => s + Buffer.byteLength(m[1]), 0) / 1024);
    // ShowMore kürzt erst nach dem Messen; verzögerte Abschnitte kommen beim Herunterscrollen
    await page.waitForTimeout(1500);
    for (let i = 0; i < 12; i++) {
      await page.evaluate(() => scrollBy(0, 900));
      await page.waitForTimeout(80);
    }
    const r = await page.evaluate(() => ({ height: document.documentElement.scrollHeight, width: document.documentElement.scrollWidth, dom: document.querySelectorAll("*").length }));
    const bad = [r.height > LIMITS.height && !LONG.includes(url) && "zu hoch", r.width > WIDTH && "zu breit", r.dom > LIMITS.dom && "zu viele Elemente", html > LIMITS.html && "zu schwer"].filter(Boolean);
    if (bad.length) over++;
    console.log(`${bad.length ? "✗" : "✓"} ${url.padEnd(28)} ${String(r.height).padStart(6)} px  ${String(r.dom).padStart(5)} El.  ${String(html).padStart(4)} KB (RSC ${rsc})  ${r.width} breit${bad.length ? `  ${bad.join(", ")}` : ""}`);
  } catch (e) {
    over++;
    console.log(`✗ ${url.padEnd(28)} ${e.message.split("\n")[0]}`);
  }
  await page.close();
}
await browser.close();
console.log(over ? `${over} über der Grenze` : "alles in den Grenzen");
process.exit(over ? 1 : 0);
