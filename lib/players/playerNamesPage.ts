import "server-only";
import { getDb } from "../core/db";
import type { PlayerNames } from "./playerNames";
import { loadPeople, loadPlayerNames } from "./playerNamesStore";
import { YOUTUBE_CHANNELS } from "../youtube/youtubeChannels";

/** Daten für /vorschau/<key>/namen: Teilnehmer mit Twitch, YouTube-Kanälen und gepflegten Namen, dazu Fan-Titel */
export interface NamesPlayer {
  id: string;
  /** Profilname auf craftattack.one */
  name: string;
  login: string | null;
  /** Ingame-Name (Minecraft) */
  mc: string | null;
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
    loadPeople(),
    db.query<{ id: string; handle: string | null }>(`SELECT id, handle FROM youtube_channels`),
    db.query<{ title: string }>(`SELECT title FROM youtube_fan_videos ORDER BY views DESC`),
    loadPlayerNames(),
  ]);
  const handle = new Map(handles.rows.map((r) => [r.id, r.handle]));
  return {
    people: people.map((p) => ({
      id: p.id,
      name: p.name,
      login: p.login,
      mc: p.mc,
      channels: YOUTUBE_CHANNELS.filter((c) => c.player === p.id).map((c) => ({ id: c.id, title: c.title, handle: handle.get(c.id) ?? null })),
    })),
    names,
    titles: titles.rows.map((t) => t.title),
  };
}
