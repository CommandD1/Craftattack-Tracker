import { PageHead } from "@/components/PageHead";
import "./netz3d.css";
import "./baum.css";
import { Section } from "@/components/Section";
import { Explain } from "@/components/Explain";
import { Library, Tag, MessageCircle, MessagesSquare, Mic, Rocket, Type } from "lucide-react";
import { DataAge } from "@/components/DataAge";
import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { PageSkeleton } from "@/components/Skeletons";
import { CommunityExplorer, type CommunityView } from "@/app/verbindungen/CommunityExplorer";
import { getDailyNetwork } from "@/lib/community/connections";
import { packDaily } from "@/lib/community/dailyNetwork";
import { seasonResolution } from "@/lib/community/explorerFilter";
import { SETTINGS_DEFAULTS } from "@/lib/community/communitySettings";
import { processShared } from "@/lib/core/processShared";
import type { CaMode } from "@/lib/players/onlineSpans";
import type { DailyNetwork } from "@/lib/community/dailyNetwork";
import type { GraphNode } from "@/components/ConnectionGraph";

/** Gruppen-Auflösung der Standard-Einstellungen je Datenmodus, solange sich die Auswertung nicht ändert (höchstens 3 Einträge) */
const resolutions = processShared("verbindungen/resolution", () => new Map<CaMode, { at: string; r: number }>());
function defaultResolution(ca: CaMode, at: string, nodes: GraphNode[], daily: DailyNetwork): number {
  const hit = resolutions.get(ca);
  if (hit?.at === at) return hit.r;
  const r = seasonResolution(nodes, daily, SETTINGS_DEFAULTS);
  resolutions.set(ca, { at, r });
  return r;
}
import { caModeOf } from "@/lib/players/onlineSpans";
import { currentPrefix, getPrefixHistory, type PrefixHistory } from "@/lib/players/prefixHistory";

/** Präfix je Spieler an die Knoten hängen (Gruppen-Karten zeigen, welche Präfixe in einer Netz-Gruppe stecken) */
const withPrefix = (nodes: GraphNode[], h: PrefixHistory | null) =>
  h
    ? nodes.map((n) => {
        const k = currentPrefix(h, n.id);
        return k && h.styles[k] ? { ...n, pf: h.styles[k] } : n;
      })
    : nodes;

export const metadata: Metadata = {
  title: "Verbindungen",
  description: "Wer auf CraftAttack 14 mit wem verbunden ist: Raids, geteilte Chats, Voicechat, Namen im Titel, Chat-Nachrichten, Twitch-Regal und Clantag als Netz, nach Nähe, in Gruppen, als Baum und in 3D.",
};



/** Netz, Nähe und Gruppen auf einer Seite. Öffnet sofort mit Überschrift und Platzhaltern; die Daten werden nachgestreamt. */
export default function Page(props: PageProps<"/verbindungen">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Community" title="Verbindungen" tone="amethyst" />}>
      <Community searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Community({ searchParams }: { searchParams: PageProps<"/verbindungen">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const ca = caModeOf(sp);
  const [all, cur, ph] = await Promise.all([getDailyNetwork(), getDailyNetwork(ca), getPrefixHistory().catch(() => null)]);
  // Frühere Ansichten: „naehe“ heißt jetzt Distanz, „gruppen“ ist das Netz mit eingeschalteten Gruppen
  const view: CommunityView = sp.ansicht === "distanz" || sp.ansicht === "naehe" ? "distanz" : sp.ansicht === "baum" || sp.ansicht === "3d" ? sp.ansicht : "netz";
  const groups = sp.gruppen === "1" || sp.ansicht === "gruppen" ? true : sp.gruppen === "0" ? false : null;
  const focus = typeof sp.spieler === "string" && all.nodes.some((n) => n.id === sp.spieler) ? sp.spieler : "";

  return (
    <>
      <PageHead eyebrow="Community" title="Verbindungen">
        <p className="lead">Wer mit wem verbunden ist – als Netz, nach Distanz, als Baum oder in 3D.</p>
        <ul className="lead-kinds" aria-label="Was als Verbindung zählt">
          <li title="Raids von einem Stream in den anderen">
            <Rocket size={16} aria-hidden /> Raids
          </li>
          <li title="Gemeinsam im geteilten Twitch-Chat (Stream Together)">
            <MessagesSquare size={16} aria-hidden /> Geteilter Chat
          </li>
          <li title="Zeit in derselben Voicechat-Gruppe, gelesen aus den Stream-Aufnahmen">
            <Mic size={16} aria-hidden /> Voicechat
          </li>
          <li title="Nennt den anderen im Streamtitel">
            <Type size={16} aria-hidden /> Titel
          </li>
          <li title="Schreibt im Twitch-Chat des anderen">
            <MessageCircle size={16} aria-hidden /> Chat
          </li>
          <li title="Empfiehlt den anderen im Streamer-Regal auf Twitch">
            <Library size={16} aria-hidden /> Regal
          </li>
          <li title="Tragen im Ingame-Chat dasselbe Präfix">
            <Tag size={16} aria-hidden /> Clantag
          </li>
        </ul>
        <p className="muted">
          <Explain>
            Alle Einstellungen gelten für beide Ansichten, ein ausgewählter Spieler bleibt beim Wechsel ausgewählt. <b>Verbindungen</b>: je enger die
            Verbindung, desto dicker die Linie und desto näher die Köpfe; mit Spieler seine Verbindungen. <b>Distanz</b>: wer allen am nächsten steht; mit Spieler
            alle nach dem kürzesten Weg zu ihm (Raids, Titel, Nachrichten und Twitch-Regal zählen nur in ihre Richtung, geteilter Chat, Voicechat und Clantag für beide). <b>Voicechat</b>: Zeit in derselben Gruppe, gelesen aus den Stream-Aufnahmen; die gibt es nur auf dem Server, sie zählt deshalb in jeder Auswahl unten. <b>Clantag</b>: dasselbe Präfix im Ingame-Chat, mittelstark; bekannt nur von Spielern, deren Ingame-Chat in einem Stream zu lesen war. <b>Gruppen</b>: wer untereinander deutlich enger
            verbunden ist als mit dem Rest (Louvain), benannt nach dem Mitglied mit der meisten Aufmerksamkeit; das sagt nichts über echte Freundschaften.
            <b> Daten</b>: „CraftAttack“ (Standard) zählt nur, was geschah, während mindestens einer der beiden auf CraftAttack online war, „Beide auf CraftAttack“
            nur, während beide gleichzeitig dort waren, „Alles“ alle Twitch-Daten; in Lücken des Trackers gilt niemand als online. Die Auswahl gilt auch für Zuschauer und Raids. Kopf anklicken wählt den Spieler aus, Rechtsklick öffnet sein Profil.
          </Explain>{" "}
          <DataAge at={Math.min(all.at, cur.at)} prefix="Auswertung" hint="wird alle 10 Minuten im Hintergrund neu berechnet" />
        </p>
      </PageHead>
      <Section tone="paper">
        <CommunityExplorer nodes={withPrefix(all.nodes, ph)} initialDaily={packDaily(cur.daily)} initialResolution={defaultResolution(ca, `${all.at}:${cur.at}`, all.nodes, cur.daily)} initialView={view} initialCa={ca} initialFocus={focus} initialGroups={groups} />
      </Section>
    </>
  );
}
