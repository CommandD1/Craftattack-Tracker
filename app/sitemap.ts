import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { getState } from "@/lib/core/store";
import { playerHref } from "@/lib/ui/playerHref";
import { SITE_URL } from "@/lib/ui/site";

/** Hauptseiten und Spielerprofile für Suchmaschinen; Filter-Adressen und einzelne Ereignisse bleiben draußen (robots.ts) */
const PAGES = ["/", "/spieler", "/bestenlisten", "/statistik", "/ereignisse", "/events", "/twitch", "/twitch/clips", "/youtube", "/verbindungen", "/voicechat", "/ingame-chat", "/praefixe", "/treffpunkt", "/quiz", "/rueckblick", "/weltkarte", "/tode", "/fortschritte", "/unterwegs", "/zuschauer", "/raids", "/raids/fluss", "/verbindungen/aktivitaet", "/verbindungen/entwicklung", "/twitch/gemeinsam", "/vergleich", "/spielertypen", "/prognose", "/zeitstrahl", "/graph", "/so-funktionierts", "/neuigkeiten"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const { players } = await getState();
  return [...PAGES, ...Object.keys(players).sort().map(playerHref)].map((path) => ({ url: `${SITE_URL}${path}` }));
}
