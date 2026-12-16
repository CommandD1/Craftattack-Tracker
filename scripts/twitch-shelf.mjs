/**
 * Twitch-Streamer-Regal („My Streamer Shelf“): Kanäle, die ein Streamer auf seiner Kanal-Startseite empfiehlt.
 * Liest das Regal aller Teilnehmer und Gäste über die öffentliche Twitch-GQL-Schnittstelle (wie der Web-Client,
 * ohne Anmeldung) und speichert einen Schnappschuss in twitch_shelf. Nur Lesen bei Twitch, 25 Kanäle je Anfrage,
 * 1 s Pause. Läuft von Hand:
 *   DATABASE_URL=… node scripts/twitch-shelf.mjs
 */
import pg from "pg";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const GQL_URL = "https://gql.twitch.tv/gql";
const GQL_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const BATCH = 25;
const PAUSE_MS = 1000;
const LOGIN = /^[a-z0-9_]{1,25}$/;

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query(`
  CREATE TABLE IF NOT EXISTS twitch_shelf (
    at       timestamptz NOT NULL,
    login    text NOT NULL,
    pos      int NOT NULL,
    target   text NOT NULL,
    PRIMARY KEY (at, login, pos)
  )`);

const logins = new Set(
  (await client.query(`SELECT lower(twitch_login) AS l FROM players WHERE twitch_login IS NOT NULL`)).rows.map((r) => r.l),
);
try {
  const file = JSON.parse(await readFile(join(process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review"), "guests.json"), "utf8"));
  for (const g of file.guests ?? []) if (g.login) logins.add(String(g.login).toLowerCase());
} catch {
  /* ohne Gästeliste nur Teilnehmer */
}
const list = [...logins].filter((l) => LOGIN.test(l)).sort();
const at = new Date();
let rows = 0;
let missing = 0;
for (let i = 0; i < list.length; i += BATCH) {
  const part = list.slice(i, i + BATCH);
  const body = part.map((l) => ({
    query: `{ user(login: "${l}") { login channel { home { shelves { streamerShelf { edges { node { login } } } } } } } }`,
  }));
  const res = await fetch(GQL_URL, {
    method: "POST",
    headers: { "Client-ID": GQL_CLIENT_ID, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Twitch GQL HTTP ${res.status}`);
  const out = await res.json();
  for (let k = 0; k < part.length; k++) {
    const edges = out[k]?.data?.user?.channel?.home?.shelves?.streamerShelf?.edges;
    if (!Array.isArray(edges)) {
      missing++;
      continue;
    }
    let pos = 0;
    for (const e of edges) {
      const t = e?.node?.login;
      if (!t) continue;
      await client.query(`INSERT INTO twitch_shelf (at, login, pos, target) VALUES ($1, $2, $3, $4)`, [at, part[k], pos++, t.toLowerCase()]);
      rows++;
    }
  }
  await new Promise((r) => setTimeout(r, PAUSE_MS));
}
console.log(`[regal] ${list.length} Kanäle, ${rows} Empfehlungen, ${missing} ohne Antwort`);
await client.end();
