export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { runsTracker, servesWeb, trackerMode } = await import("./lib/mode");
    console.log(`[tracker] Modus: ${trackerMode()}`);
    if (servesWeb()) {
      // Teure Zwischenspeicher der Spielerseiten vorwärmen, sobald der Server Anfragen annimmt
      const port = process.env.PORT ?? "3000";
      setTimeout(() => {
        fetch(`http://127.0.0.1:${port}/api/warm`, { signal: AbortSignal.timeout(120_000) })
          .then(async (r) => console.log(`[tracker] Zwischenspeicher vorgewärmt (${r.status}, ${(await r.json().catch(() => ({})) as { ms?: number }).ms ?? "?"} ms)`))
          .catch((err: unknown) => console.warn("[tracker] Vorwärmen fehlgeschlagen:", err instanceof Error ? err.message : err));
      }, 15_000);
    }
    if (!runsTracker()) return;
    const { startPolling } = await import("./lib/tracker");
    startPolling();
    const { startTwitchIrc } = await import("./lib/twitchIrc");
    startTwitchIrc();
    // Offizielle Termine: nur der Tracker fragt craftattack.one ab, die Website liest aus der Datenbank
    const { startOfficialEventsSync } = await import("./lib/officialEvents");
    startOfficialEventsSync();
    // Köpfe und Skins neuer Spieler von craftattack.one speichern (die Website selbst wird dort gesperrt)
    const { startImageWarmup } = await import("./lib/imageCache");
    startImageWarmup();
    // Twitch-Verlauf (VODs, Clips) auch rückwirkend, z. B. Streams in Tracker-Lücken
    const { startTwitchHistorySync } = await import("./lib/twitchHistory");
    startTwitchHistorySync();
    // YouTube-Uploads der Teilnehmer (offizielle Data API, nur mit YOUTUBE_API_KEY), auch rückwirkend
    const { startYoutubeSync } = await import("./lib/youtube");
    startYoutubeSync();
    const { startYoutubeDaily } = await import("./lib/youtubeDaily");
    startYoutubeDaily();
    // Fan-Kanäle: einmal am Tag YouTube-Suche nach CraftAttack-Uploads fremder Kanäle (Handprüfung in der Vorschau)
    const { startYoutubeFanSearch } = await import("./lib/youtubeFans");
    startYoutubeFanSearch();
    // Abo-Verlauf der YouTube-Kanäle (stündlich offiziell, alle 6 Std Mixerno-Schätzung), noch ohne Anzeige
    const { startYoutubeSubsTracking } = await import("./lib/youtubeSubs");
    startYoutubeSubsTracking();
    // Voicechat-Sitzungen aus dem VOD-Scan des Videoprojekts (voice-events.json), sobald die Datei neu ist
    const { startVoiceSync } = await import("./lib/voiceChat");
    startVoiceSync();
    // „Gemeinsam streamen“ (Stream Together): live jede Minute, rückwirkend aus allen Clips
    const { startCostreamSync } = await import("./lib/costream");
    startCostreamSync();
    // Gast-Streamer (nicht in der offiziellen Liste): nur Twitch, eigene Tabellen, Vorschau /vorschau/<key>/gaeste
    const { startGuestTracking } = await import("./lib/guests");
    startGuestTracking();
    // Ereignisse und Meilensteine für die Zusatzwerte (platzierte Blöcke, Handel, Angeln, …), auch rückwirkend
    const { startExtraEvents } = await import("./lib/extraEvents");
    startExtraEvents();
    // Follower-Schübe, die live wegen fehlgeschlagener Abfragen fehlten, aus dem Minutenverlauf nachtragen
    const { startFollowerBursts } = await import("./lib/followerBursts");
    startFollowerBursts();
    // Sammel-Sprünge (nach Lücken, veraltete Werte, Zeit offline) markieren, Feeds blenden sie aus
    const { startEventQuality } = await import("./lib/eventQuality");
    startEventQuality();
    // Einmal pro Prozess: alte Verlaufsdaten korrigieren und fehlende AFK-Farm-Ereignisse nachtragen
    // Teure Auswertungen für die Website vorberechnen (Zuschauerwanderung, Netze)
    const { startSnapshotJobs } = await import("./lib/snapshotJobs");
    startSnapshotJobs();
    const { runBackfills } = await import("./lib/backfill");
    runBackfills().catch((err: unknown) => console.error("[tracker] Nachträge fehlgeschlagen:", err));
  }
}
