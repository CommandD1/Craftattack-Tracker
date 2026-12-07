@AGENTS.md

# CraftAttack Tracker – notes for coding agents

The README (German) is the reference for pages, captured events, env vars and tables. This file is the short map
and the rules that are easy to get wrong. UI text, code comments and commit messages are German; keep it that way.

## Architecture in one paragraph

One Next.js 16 app (`cacheComponents`, PPR, React 19, `pg`), started in one of three modes via `TRACKER_MODE`
(`lib/mode.ts`, enforced in `proxy.ts`): `tracker` polls craftattack.one + Twitch and WRITES the DB, `web` only
READS the DB and renders pages, `all` does both (local dev). The tracker keeps the full state in memory
(`lib/store.ts`: `getState()`, events capped at 20 000 except the rare types in `KEEP_IN_MEMORY`) and persists to
Postgres; tables are created/migrated at startup in `lib/db.ts` (`ADD COLUMN IF NOT EXISTS`, never destructive).
Expensive analyses are precomputed by the tracker every ~10 min into table `snapshots` (`lib/snapshotJobs.ts`,
`lib/snapshots.ts`) and only read by the website; smaller expensive queries use `lib/swrCache.ts`
(single-flight + stale-while-revalidate). In production `scripts/cached-server.mjs` sits in front of the web build
(page cache, max 2 concurrent renders, zero-downtime version switch on SIGUSR2).

## Where things live

| Concern | Files |
| --- | --- |
| Polling, diffing API states into events, AFK/farm detection | `lib/tracker.ts`, `lib/craftattackFetch.ts`, `lib/backfill.ts` |
| Event types, labels, feed thresholds | `lib/types.ts`, `lib/events.ts`, `lib/extraEvents.ts`, `lib/feedThresholds.ts` |
| Twitch API / IRC / VOD+clip history | `lib/twitch.ts`, `lib/twitchIrc.ts`, `lib/twitchHistory.ts`, `scripts/vod-chat.mjs` |
| YouTube uploads (Data API v3, `YOUTUBE_API_KEY`, tracker only; channel list = only self-linked channels, no fan channels) → events `youtube_video`, `youtube_short`, `youtube_stream_start`, `youtube_stream_end` (`where: "youtube"`), profile section | `lib/youtube.ts`, `lib/youtubeChannels.ts`, `lib/youtubeStats.ts`; YouTube livestreams as fallback recording (Twitch first, `momentLink()` in `lib/events.ts`, `lib/youtubeLive.ts`, red bars in `/zeitstrahl`); public page `/youtube` (own hub YouTube, `?spieler=` = one creator; `lib/youtubePage.ts` loads all CA14 uploads once per 15 min, the page computes everything; `lib/youtubeInsights.ts`: uploads per day vs Twitch, CraftAttack bonus, live time on both platforms; premieres count as videos, old `/vorschau/<key>/youtube` redirects; CA detection: title, explicit season 14 in the description, a non-boilerplate „Craft Attack“ line in the description from season start on (`desc_ca`, `applyExtraCa`), and hand review of uploads naming other participants at `/vorschau/<key>/youtube-pruefung` → `FACE_REVIEW_DIR/youtube-ca-review.json`, `lib/youtubeCaReview.ts`; the tracker applies the file within 2 min); fan channels (not participants): daily YouTube search for CA uploads since season start (`lib/youtubeFans.ts`, ≈ 2,200 units/day; finds only a fraction, so `crawlFanChannels()` also reads the upload list of every known fan channel, hourly with a unit budget, cursor `uploads_at`/`uploads_until` in `youtube_fan_channels`) → `youtube_fan_channels`/`youtube_fan_videos`, hand review at `/vorschau/<key>/fan-pruefung` → `FACE_REVIEW_DIR/youtube-fan-review.json` (`lib/youtubeFanReview.ts`), not shown publicly yet; safe clip → fan upload pairs (clip link in description, audio fingerprint from the laptop run `scripts/youtube/audio-plan.mjs`/`audio-job.mjs` (method `ton`; candidates = linked clips, clips of named streamers 14 days back and all clip moments of all streamers 4 days back, `audio_moments`; goal is the moment in the VOD, not the single clip), or ORB image match of the 3 YouTube frames vs. clip thumbnail with a clear margin) from `~/craftattack-stats/scripts/youtube/match-shorts.mjs` → `FACE_REVIEW_DIR/short-clips.json`, page `/vorschau/<key>/short-clips` (`lib/shortClips.ts`; uploads without a safe pair (`open` from `audio-plan.mjs --export`) get hand review there → `FACE_REVIEW_DIR/short-clips-review.json` (`lib/shortClipReview.ts`, hand-entered clips show up at once as method `hand`); `/api/yt-thumb/<id>?f=sd1|sd2|sd3` = YouTube auto frames); participant names in titles (fan uploads, CA review of own uploads) = ID, profile name, Twitch login, in-game (Minecraft) name from `feed_items` (`loadPeople()`; profile name ≠ in-game name, e.g. SpaceMitX = SpaceX), automatic short forms and hand-kept nicknames/abbreviations from `FACE_REVIEW_DIR/player-names.json`, edited at `/vorschau/<key>/namen` (`lib/playerNames.ts` pure matcher, `lib/playerNamesStore.ts`; ambiguous words count for nobody; the tracker re-tags all stored fan titles within 2 min of a change, `refreshFanPlayers()` in `lib/youtubeFans.ts`); daily view state of every upload (participants, fans, guests; fan and participant uploads refreshed right after midnight Berlin) → `youtube_video_daily` (`lib/youtubeDaily.ts`), basis for views per day; subscriber history `lib/youtubeSubs.ts` → `youtube_channel_history` (official API hourly, rounded to 3 digits; Mixerno estimate every 6 h in `est_*`; recorded since 30.11.2026; shown with the vidIQ backfill `FACE_REVIEW_DIR/youtube-subs.json` from `scripts/youtube/vidiq-history.mjs` + `export-subs.mjs` in ~/craftattack-stats via `lib/youtubeSubsView.ts`, section „Abozuwachs“ in `app/youtube/SubsSection.tsx`) |
| Voicechat (Simple Voice Chat, from the recap-video VOD scan, not an API) → events `voice_session`, `voice_first` (`where: "server"`, partner in `meta.with`/`meta.withId`), profile section, public page `/voicechat` (Community hub) | `lib/voiceChat.ts` (tracker reads `FACE_REVIEW_DIR/voice-events.json` every 30 min, stable ids = player+start / pair, meta updated in place, deletes events missing from a newer file; `getVoiceProfile()`); pair time per day from `meta.with`+`meta.withMin` → link kind `voice` (`voiceSeconds`, 0.05 P/h; 0.25 drowned everything else) in `lib/connections.ts`/`lib/connectionWeights.ts`, `lib/voiceSummary.ts`, `app/voicechat/`; group timeline = view `?ansicht=voicechat` of `/zeitstrahl` (calendar day 0–24 h, online time as background, click opens VOD; `lib/voiceGantt.ts`, `app/zeitstrahl/VoiceView.tsx`, data `voice-public/` from `scripts/chat/export-voice-public.mjs` = game days 06–06, no conflicts, group colours computed in the export; old `/voicechat/zeitstrahl` redirects); conflicts/quality stay on the hidden `/vorschau/<key>/voicechat` pages |
| Twitch page `/twitch` (gap fill: „on server“ in tracker gaps = VOD scan `FACE_REVIEW_DIR/gap-presence.json` from `~/craftattack-stats/scripts/chat/export-gap-presence.mjs` (scan-all.mjs --plan-gaps), else online right before and after the gap (sessions), else CA title where Minecraft data is missing too; `?tag=` = one day with gaps shaded; hub Twitch with Zuschauer and Raids, replaces `/live` → redirect; `?spieler=` = one streamer): live cards `components/LiveStreams.tsx`, stream hours/viewer hours per player and hour from `player_history` (`lib/twitchPage.ts`, incremental SWR, first run ~7 s), CA streams + subs/earnings from `getAllEarningStreams()` in `lib/earnings.ts`; Twitch records and charts moved here from `/statistik` (shared cards `components/StatCards.tsx`); reuses `app/youtube/youtube.css` via `--src` colour | `app/twitch/`, `lib/twitchPage.ts` |
| Twitch clips `/twitch/clips` (tab in hub Twitch, `?spieler=`): moments = clips of one stream ≤ 90 s apart, ranked by distinct clippers (bots excluded), shared moments across ≥ 3 streams, streamer table, clipper rankings; computed per request key in an SWR cache from `twitch_clips.on_server` | `lib/clipStats.ts`, `app/twitch/clips/` |
| Player profile `/spieler/<id>` grouped by data source: tiles `SourcesSection` (jump to `#quelle-<key>`), bands `SourceBand` per source (Server, Twitch, YouTube, Community, then Chronik), `StatsSection part="server"|"twitch"`; one colour/icon per source in `lib/sources.ts`, CSS `[data-src]` sets `--src` | `app/spieler/[id]/page.tsx`, `components/SourceBand.tsx`, `lib/sources.ts` |
| Navigation: six hubs Chronik, Spieler, Server, Twitch, YouTube, Community (source hubs coloured via `src`, same order as the profile sections); URLs never change with the hubs; `?ca=` kept between `CA_FILTER_PAGES` | `lib/hubs.ts`, `components/NavLinks.tsx`, footer `components/SiteFooter.tsx` |
| Guest streamers (play on CraftAttack but missing from the official player list, e.g. JJCrash): Twitch only, own tables `guest_samples` (live minute), `guest_followers`, `guest_vods`, `guest_clips`, `guest_irc` (raids in, subs, gifts, bits via a separate anonymous IRC socket) so no participant statistic counts them; YouTube of guests with a channel id (`youtube` in guests.json): uploads every 15 min, running livestreams every 2 min → `guest_yt_videos`, `guest_yt_live` (`lib/guestsYoutube.ts`); list in `FACE_REVIEW_DIR/guests.json` (default JJCrash; `dismissed` = rejected suggestions); hourly discovery `discoverGuests()` scans all German Minecraft streams for CA titles of unknown channels → `guest_candidates`, accepted/rejected by hand on the page (`gaeste/daten` route, `saveGuestDecision()`), copycat servers flagged by title; „on CA“ only from the stream title; skin, voice chat and in-game chat from the VOD scan (`~/craftattack-stats/scripts/chat/guests.mjs`, ids `gast-<login>`, fields `mc`/`seen`/`vods` in guests.json; `export-guests.mjs` → `FACE_REVIEW_DIR/guest-scan.json`, `lib/guestScan.ts`); public voice exports leave guests out; hidden page `/vorschau/<key>/gaeste` | `lib/guests.ts` (tracker), `lib/guestList.ts`, `lib/guestsView.ts`, `app/vorschau/[key]/gaeste/` |
| „Gemeinsam streamen“ (Stream Together, via Twitch-Web-GQL) | `lib/costream.ts` → `costream_sessions`, `twitch_clips.costream_*` |
| Page data entry point | `lib/data.ts` → `loadTracker()` (calls `connection()`, so request-only) |
| Page structure: big pages = `load<X>()` (all numbers) + small section components that take `v`; keep it that way instead of one huge function | `app/page.tsx`, `app/twitch/page.tsx`, `app/youtube/page.tsx`, `app/ereignis/[id]/page.tsx`, rows of `/bestenlisten` in `lib/leaderboardRows.ts` |
| Shared formats and constants, don't redefine per file | `lib/format.ts` (numbers), `lib/dateFormats.ts` (dates), `lib/chartScale.ts`, `lib/reviewDir.ts` (`REVIEW_DIR`), `lib/season.ts` |
| Day boundaries (Europe/Berlin) | `lib/berlin.ts`, `dayKey` in `lib/analytics.ts` |
| Big analyses | `lib/analytics.ts`, `lib/viewerMigration.ts`, `lib/viewerFlowCore.ts`, `lib/network.ts`, `lib/groups.ts`, `lib/rhythmCore.ts` |
| Startup jobs (warm caches, official events, heads/skins, Twitch history) | `instrumentation.ts` |
| Event detail page `/ereignis/<id>`, raid analysis `/raids` | `app/ereignis/[id]`, `app/raids`, `components/detail/`, `lib/eventDetail.ts` (`statOf()`: new event types need an entry or get no chart), `lib/eventPair.ts`, `lib/raidAnalysis.ts` |
| Player comparison `/vergleich?a=<id>&b=<id>` (hub Spieler; links via `compareHref()` from profile, Verbindungen, Zuschauer, Graph, event detail) | `app/vergleich/`, `lib/playerCompare.ts`, shared third parties `lib/thirdParties.ts` (audience overlap precomputed as snapshot `audience-overlap:server`; voice chat pairs from `voice-pairs.json` of the VOD scan via `loadVoicePairs()` in `lib/voiceSummary.ts`, empty without the file), `lib/compareHref.ts` |
| Selected player shared across pages (`?spieler=`: set = remember, empty = forget, missing = restore; localStorage `ac.spieler`) | `lib/selectedPlayer.ts`, `components/PlayerMemory.tsx`, `components/PlayerPickNav.tsx`; used by `/zeitstrahl`, `/verbindungen` (`CommunityExplorer`), `/zuschauer?ansicht=streamer`, `/youtube`, `/twitch`, `/statistik` (player view: own charts + records), `/events` (events with the player on the participant list) |
| Hidden test pages (`/vorschau/<key>/…`, key in `~/.config/actracker/vorschau.key`) | `app/vorschau/[key]/` with `previewGate()` from `lib/preview.ts` – try new features here before going public; `/vorschau/<key>/gesichter` (face labeling), `/vorschau/<key>/voicechat` (voice group stats; `/voicechat/zeitstrahl` = per-day timeline of voice groups with hand corrections, `?spieler=<id>` = one player + his partners, start view = player picker → `voice-fixes.json`, `lib/voiceDays.ts`, data from `scripts/chat/export-voice-days.mjs`) and `/vorschau/<key>/chat` (in-game chat cleanup, OCR names → players; `/chat/fortschritte` = advancements in chat: EN/DE titles (language = streamer client), player match, feed comparison, focus list, `?spieler=` = advancement tree like the profile (`AdvancementBoard` with chat state „C“, `PlayerAdvancements.tsx`), data `FACE_REVIEW_DIR/chat-advancements.json` (public subset missing from the feed, ≥ 2 streams: `chat-advancements-public.json`, read by `lib/playerAdvancements.ts` for profile, comparison, recap) from `~/craftattack-stats/scripts/chat/advancements.mjs`, `lib/chatAdvancements.ts`); `/vorschau/<key>/projekt` (interactive project map, live numbers, PR timeline: `lib/projectMap.ts`, `lib/projectTimeline.ts` – append new milestones there) and `/vorschau/<key>/projekt/code` (code in three levels: area map, flow of one page/function down to its tables, full network; area rules by file path in `areas.ts`, new `lib/` files land in „Spieler und Listen“ unless listed there; generated by hand with `scripts/code-graph.mjs` → `FACE_REVIEW_DIR/code-graph.json`/`.src`) for the recap-video VOD scan (`lib/faceReview.ts`, `lib/voiceSummary.ts`, `lib/chatReview.ts`, files in `FACE_REVIEW_DIR`, default `~/craftattack-stats/review`) |
| Ops scripts | `scripts/deploy.sh`, `scripts/autodeploy.sh` (push to main → live), `scripts/cached-server.mjs`, `scripts/watchdog.mjs`, `scripts/heap-report.mjs` (heap via IPC), `scripts/memtest.mjs` (memory test), `scripts/backup.sh` (+ `RESTORE.md`), `scripts/systemd/` |
| Dormant estimate mode (`/schaetzung`, `CA_ESTIMATE=1`) | `lib/estimateMode.ts`, `scripts/estimate.mjs` – shut down, kept for reuse |

## Rules that bite

- Background code (tracker jobs, snapshot jobs, anything started from `instrumentation.ts`) must use `getState()`,
  never `loadTracker()` / `connection()`; those only work inside a request.
- The website must not fetch craftattack.one itself; only the tracker does (official events, heads and skins are
  copied into the DB). Respect the backoff in `lib/craftattackFetch.ts`; never add workarounds for blocks.
- Memory is tight (`--max-old-space-size=280`): don't load whole tables per request. Precompute into `snapshots`
  or wrap in `createSwrCache`, and keep new in-memory series compact.
- Every module-level cache (Map, object, array that outlives a request) needs an upper bound: a fixed key set, or
  size/idle eviction. `createSwrCache` evicts by itself (48 entries, 30 min unread); a hand-rolled `new Map()` keyed by
  player, URL, time range or query param does not, and filled the heap until the site crashed (22.11.2026, PR #188).
  `WeakMap` keyed by a per-request object caches nothing.
- Production guard: `scripts/cached-server.mjs` restarts Next.js without downtime when the heap stays above 85 % for
  2 min; `scripts/watchdog.mjs` pushes a warning on repeated restarts or an out-of-memory crash. That hides a leak
  from visitors, it does not fix it.
- Changes to AFK detection: bump `AFK_HISTORY_VERSION` in `lib/backfill.ts` so events are rebuilt from history,
  and test the rebuild on a copy of the DB first.
- Adding columns to `player_history.extra_stats` = append to the order in `lib/playerStats.ts`, never reorder.
- New cookies, browser storage keys or third-party requests → update `cookie.md` (basis for the privacy policy).
- Data never invented: VOD/IRC gap filling only records what was actually observed.

## Verify before a PR

```bash
npm ci                      # in a fresh worktree; symlinked node_modules break Turbopack
rm -rf .next*/types && npx next typegen
npx tsc --noEmit            # any error blocks the merge
npm run lint
# Touches pages, lib/ or caches: memory test against a production build (~10 min, see header of the script)
npx next build && DATABASE_URL=… node scripts/memtest.mjs   # exit 1 = heap budget exceeded or grows per round
# Over budget? Heap after GC page by page shows which page/cache keeps what:
DATABASE_URL=… node scripts/memwho.mjs
```

Running locally needs only `DATABASE_URL` (add `?sslmode=disable` for a local Postgres without TLS). Check UI
changes visually in a browser, not just by type-checking.
