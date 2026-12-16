/**
 * Twitch-Streamer-Regal („My Streamer Shelf“): Kanäle, die ein Streamer auf seiner Kanal-Startseite empfiehlt.
 * Liest das Regal aller Teilnehmer und Gäste über die öffentliche Twitch-GQL-Schnittstelle (wie der Web-Client,
 * ohne Anmeldung) und speichert einen Schnappschuss in twitch_shelf. Nur Lesen bei Twitch, 25 Kanäle je Anfrage,
 * 1 s Pause. `team`: der Empfohlene ist im selben Twitch-Team (oft Management, das Twitch automatisch einsetzt);
 * Teams über die offizielle Helix-API (TWITCH_CLIENT_ID/SECRET), Mitglieder über GQL. Täglich in scan-daily.sh:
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
await client.query(`ALTER TABLE twitch_shelf ADD COLUMN IF NOT EXISTS team boolean NOT NULL DEFAULT false`);

async function gql(body) {
  const res = await fetch(GQL_URL, {
    method: "POST",
    headers: { "Client-ID": GQL_CLIENT_ID, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Twitch GQL HTTP ${res.status}`);
  return res.json();
}

/** Teams je Kanal (Helix), Mitglieder je Team (GQL); ohne Zugangsdaten keine Teams */
async function teamMates(logins) {
  const id = process.env.TWITCH_CLIENT_ID;
  const secret = process.env.TWITCH_CLIENT_SECRET;
  const mates = new Map();
  if (!id || !secret) return mates;
  const tok = await fetch(`https://id.twitch.tv/oauth2/token?client_id=${id}&client_secret=${secret}&grant_type=client_credentials`, { method: "POST" }).then((r) => r.json());
  const helix = (path) =>
    fetch(`https://api.twitch.tv/helix/${path}`, { headers: { "Client-Id": id, Authorization: `Bearer ${tok.access_token}` }, signal: AbortSignal.timeout(20_000) }).then((r) =>
      r.ok ? r.json() : Promise.reject(new Error(`Helix ${path.split("?")[0]} HTTP ${r.status}`)),
    );
  const ids = new Map();
  for (let i = 0; i < logins.length; i += 100) {
    const q = logins.slice(i, i + 100).map((l) => `login=${l}`).join("&");
    for (const u of (await helix(`users?${q}`)).data ?? []) ids.set(u.login, u.id);
  }
  const teamsOf = new Map();
  const allTeams = new Set();
  for (const l of logins) {
    if (!ids.has(l)) continue;
    const t = ((await helix(`teams/channel?broadcaster_id=${ids.get(l)}`)).data ?? []).map((x) => x.team_name);
    teamsOf.set(l, t);
    for (const n of t) allTeams.add(n);
  }
  const members = new Map();
  for (const n of allTeams) {
    const out = await gql({ query: `{ team(name: "${n}") { members(first: 100) { edges { node { login } } } } }` });
    members.set(n, new Set((out?.data?.team?.members?.edges ?? []).map((e) => e.node.login.toLowerCase())));
    await new Promise((r) => setTimeout(r, 300));
  }
  for (const [l, t] of teamsOf) mates.set(l, new Set(t.flatMap((n) => [...(members.get(n) ?? [])])));
  return mates;
}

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
let teamRows = 0;
const shelves = new Map();
for (let i = 0; i < list.length; i += BATCH) {
  const part = list.slice(i, i + BATCH);
  const body = part.map((l) => ({
    query: `{ user(login: "${l}") { login channel { home { shelves { streamerShelf { edges { node { login } } } } } } } }`,
  }));
  const out = await gql(body);
  for (let k = 0; k < part.length; k++) {
    const edges = out[k]?.data?.user?.channel?.home?.shelves?.streamerShelf?.edges;
    if (!Array.isArray(edges)) {
      missing++;
      continue;
    }
    const targets = edges.map((e) => e?.node?.login?.toLowerCase()).filter(Boolean);
    if (targets.length) shelves.set(part[k], targets);
  }
  await new Promise((r) => setTimeout(r, PAUSE_MS));
}
const mates = await teamMates([...shelves.keys()]).catch((e) => {
  console.warn(`[regal] Teams nicht geladen: ${e.message}`);
  return new Map();
});
for (const [login, targets] of shelves) {
  let pos = 0;
  for (const t of targets) {
    const team = mates.get(login)?.has(t) ?? false;
    await client.query(`INSERT INTO twitch_shelf (at, login, pos, target, team) VALUES ($1, $2, $3, $4, $5)`, [at, login, pos++, t, team]);
    rows++;
    if (team) teamRows++;
  }
}
console.log(`[regal] ${list.length} Kanäle, ${rows} Empfehlungen (${teamRows} im selben Team), ${missing} ohne Antwort`);
await client.end();
