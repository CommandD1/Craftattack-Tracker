import "server-only";
import { getDb } from "./db";
import type { PlayerNames } from "./playerNames";
import { loadPlayerNames } from "./playerNamesStore";
import { YOUTUBE_CHANNELS } from "./youtubeChannels";

/** Daten für /vorschau/<key>/namen: Teilnehmer mit Twitch, YouTube-Kanälen und gepflegten Namen, dazu Fan-Titel */
export interface NamesPlayer {
  id: string;
  name: string;
  login: string | null;
  channels: { id: string; title: string; handle: string | null }[];
}
export interface NamesPageData {
  people: NamesPlayer[];
  names: PlayerNames;
  /** Titel aller gespeicherten Fan-Uploads (für Treffer und das Testfeld, im Browser gerechnet) */
  titles: string[];
}

export async function getNamesPage(): Promise<NamesPageData> {
  const db = await getDb();
  const [people, handles, titles, names] = await Promise.all([
    db.query<{ id: string; name: string; twitch_login: string | null }>(`SELECT id, name, twitch_login FROM players WHERE tracked_seconds > 0 ORDER BY lower(name)`),
    db.query<{ id: string; handle: string | null }>(`SELECT id, handle FROM youtube_channels`),
    db.query<{ title: string }>(`SELECT title FROM youtube_fan_videos ORDER BY views DESC`),
    loadPlayerNames(),
  ]);
  const handle = new Map(handles.rows.map((r) => [r.id, r.handle]));
  return {
    people: people.rows.map((p) => ({
      id: p.id,
      name: p.name,
      login: p.twitch_login,
      channels: YOUTUBE_CHANNELS.filter((c) => c.player === p.id).map((c) => ({ id: c.id, title: c.title, handle: handle.get(c.id) ?? null })),
    })),
    names,
    titles: titles.rows.map((t) => t.title),
  };
}
