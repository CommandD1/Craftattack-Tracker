@AGENTS.md

# CraftAttack Tracker – notes for coding agents

The README (German) is the reference for pages, events, env vars and tables. This file is the short map plus the
rules that are easy to get wrong. Details of a feature live in the header comment of its main file – read that
before changing it. UI text, code comments and commit messages are German.

## Architecture

One Next.js 16 app (`cacheComponents`, PPR, React 19, `pg`) in one of three modes via `TRACKER_MODE`
(`lib/core/mode.ts`, enforced in `proxy.ts`):

- `tracker` polls craftattack.one + Twitch/YouTube and WRITES the DB; keeps the full state in memory
  (`lib/core/store.ts`, `getState()`; events capped at 20 000 except `KEEP_IN_MEMORY` types). Background jobs start
  in `instrumentation.ts`.
- `web` only READS the DB and renders pages. `all` does both (local dev).

Tables are created/migrated at startup in `lib/core/db.ts` (`ADD COLUMN IF NOT EXISTS`, never destructive).
Expensive analyses: tracker precomputes them into table `snapshots` (`lib/core/snapshotJobs.ts`,
`lib/core/snapshots.ts`), the website only reads. Smaller expensive queries: `createSwrCache` from
`lib/core/swrCache.ts`. In production `scripts/cached-server.mjs` sits in front of the web build (page cache, max 2
concurrent renders, zero-downtime switch on SIGUSR2). Push to `main` deploys automatically (`scripts/autodeploy.sh`).

## Where things live

Folders: `lib/core` (DB, state, caches, types), `lib/ui` (formats, links, navigation), `lib/tracker` (polling), then
one per topic (`twitch`, `youtube`, `viewers`, `community`, `events`, `players`, `stats`, `voice`, `chat`, `world`,
`guests`, `preview` = hidden pages). Components used by one page live next to it; `components/` is for shared ones.

| Concern | Start here |
| --- | --- |
| Polling, diffing API states into events, AFK/farm detection | `lib/tracker/tracker.ts`, `craftattackFetch.ts`, `backfill.ts`, `extraEvents.ts` |
| Event types, labels, feed thresholds, event detail (`statOf()`: new types need an entry) | `lib/core/types.ts`, `lib/events/events.ts`, `feedThresholds.ts`, `eventDetail.ts` |
| Page data in a request | `loadTracker()` in `lib/core/data.ts` (calls `connection()`, request-only) |
| Big pages: `load<X>()` for all numbers + small section components taking `v` | `app/page.tsx`, `app/twitch/page.tsx`, `app/youtube/page.tsx`, `lib/stats/leaderboardRows.ts` |
| Twitch (API, IRC, VOD/clip history, page, clips, earnings, Stream Together) | `lib/twitch/` |
| YouTube (uploads, CA detection, subs history, daily views, fan channels, revenue estimate) | `lib/youtube/`; channel list `youtubeChannels.ts` (also read by `~/craftattack-stats`) |
| Player names in titles (ID, profile, Twitch, Minecraft name, nicknames) | `lib/players/playerNames.ts`, `playerNamesStore.ts` |
| Voice chat, in-game chat, world map, Treffpunkt (all from the VOD scan, see below) | `lib/voice/`, `lib/chat/`, `lib/world/`, `app/treffpunkt/` |
| Deaths `/tode`, advancements `/fortschritte` | `lib/stats/deaths.ts`, `lib/players/playerAdvancements.ts` |
| Rank forecast `/prognose`, ▲/▼ on `/bestenlisten` | `lib/stats/forecastModel.ts` (pure), `forecast.ts` (hourly snapshot), `forecastList.ts` (single items/Vielfalt on demand) |
| Connections/network weights | `lib/community/connections.ts`, `connectionWeights.ts` |
| Guest streamers (not on the official list; own `guest_*` tables so no statistic counts them) | `lib/guests/` |
| Player profile, grouped by source | `app/spieler/[id]/` (`page.tsx` = order), colours/icons per source `lib/ui/sources.ts` |
| Navigation hubs (URLs never change with the hubs) | `lib/ui/hubs.ts` |
| Selected player across pages (`?spieler=`, localStorage `ac.spieler`) | `lib/ui/selectedPlayer.ts`, `components/PlayerMemory.tsx`, `PlayerPickNav.tsx` |
| Hidden test pages `/vorschau/<key>/…` (key in `~/.config/actracker/vorschau.key`) | `app/vorschau/[key]/`, `previewGate()` in `lib/preview/preview.ts`; overview at `/vorschau/<key>` from `lib/preview/previewPages.ts` (add new pages there); milestones go into `lib/preview/projectTimeline.ts` |
| Visitor changelog `/neuigkeiten` (new views only) | `lib/ui/changelog.ts` |
| Ops | `scripts/` (`deploy.sh`, `autodeploy.sh`, `watchdog.mjs`, `backup.sh` + `RESTORE.md`, `memtest.mjs`, `memwho.mjs`, `systemd/`) |

Shared building blocks – use them instead of new markup: `PageHead`, `PageTabs`, `Section`, `Fig`, `DataTable`
(`first` = rest behind `RevealRows`), `AsTable` (keyboard way into a canvas/SVG chart), `Board` + `BoardPlace`,
`Seg`/`SegLinks`, `Explain`, `Fold`, `ShowMore`, `useFirstN`, `Defer` in `components/`; charts with hundreds of shapes:
send numbers only and draw in the client (`app/raids/raidNetzCanvas.ts`, `app/youtube/ScatterDots.tsx`); formats in `lib/ui/format.ts` and
`lib/ui/dateFormats.ts`; Berlin days/hours in `lib/core/berlin.ts` (server re-export `days.ts`); own `Intl.DateTimeFormat` is a lint error; profile links `playerHref()`; hidden-page POST routes
`previewPost()` in `lib/preview/previewRoute.ts`. Global CSS: `app/globals.css` imports `app/styles/*.css` in order
(later wins on equal specificity).

## Data from the VOD scan (`~/craftattack-stats`)

The recap-video project scans stream recordings and writes files into `FACE_REVIEW_DIR` (`lib/core/reviewDir.ts`,
default `~/craftattack-stats/review`), mostly from its daily `scripts/chat/scan-daily.sh`. The tracker turns them
into events, re-reading a file when it changes and taking back what a newer file drops:

- `voice-events.json` → `voice_session`, `voice_first` (`lib/voice/voiceChat.ts`)
- `chat-deaths-public.json`, `chat-advancements-public.json` → cause for death events without feed message,
  own events `chatdeath-…` / `chatadv-…` (`lib/chat/chatScanEvents.ts`; English client text → German in
  `lib/stats/chatDeath.ts`)

Pages read the rest directly (in-game chat days, world map, voice summaries, guest scan, short clips, …).

## Rules that bite

- Background code (tracker jobs, snapshot jobs, anything from `instrumentation.ts`) uses `getState()`, never
  `loadTracker()` / `connection()` (lint error in `lib/tracker`, `lib/guests`, `snapshotJobs.ts`).
- Only the tracker fetches craftattack.one. Respect the backoff in `lib/tracker/craftattackFetch.ts`; never work
  around blocks.
- Memory is tight (website 320 MB old space behind `cached-server.mjs`, tracker and `npm start` 280): no whole tables per request; precompute into `snapshots` or use
  `createSwrCache`. Every module-level cache needs a bound (fixed keys or eviction) – a hand-rolled `Map` keyed by
  player/URL/param crashed the site (PR #188). `lib/` is bundled twice (pages and route handlers/instrumentation), so a
  plain module cache exists twice: wrap it in `processShared()` (`lib/core/processShared.ts`). `cached-server.mjs` restarts on a high heap; that hides leaks, it
  doesn't fix them.
- No `Date.now()` directly in render (React purity lint): use a module-level `nowMs()` like `app/tode/page.tsx`.
- AFK detection changed → bump `AFK_HISTORY_VERSION` in `lib/tracker/backfill.ts`, test the rebuild on a DB copy.
- `player_history.extra_stats`: only append to `EXTRA_HISTORY_KEYS` in `lib/players/playerStats.ts`, never reorder.
- New cookies, storage keys or third-party requests → update `cookie.md` and `app/datenschutz/page.tsx` (`npm test` checks storage keys).
- Data is never invented: gap filling only records what was observed.
- Tooltips: `title` for a name or one short sentence (shown at once by `components/layout/InstantTips.tsx`: mouse, keyboard
  focus, tap, Esc), `data-name` on player heads (`Head`), `Explain` for explanations with content. No further tooltip component.
- Charts over time: tracker outages are dashed with a tooltip (`components/DataGaps.tsx`, `lib/ui/dataGaps.ts`); offline is
  not a gap, viewers are 0 then. Values the tracker doesn't measure (subs, YouTube) pass `tracked={false}`.
- Privacy: viewer chat is never public (only player→player messages on `/treffpunkt`); fan channels and clippers
  only as sums; world map positions are public (shown on stream; `PUBLIC_DELAY_DAYS` = 0); vorschau/share keys never in code.

## Verify before a PR

```bash
npm ci                      # in a fresh worktree; symlinked node_modules break Turbopack
rm -rf .next*/types && npx next typegen
npx tsc --noEmit            # any error blocks the merge
npm run lint
npm test                    # node --test, tests/*.test.ts (pure functions, no database)
# Touches pages, lib/ or caches: memory test against a production build (~10 min)
npx next build && DATABASE_URL=… node scripts/memtest.mjs   # exit 1 = over budget or growing
DATABASE_URL=… node scripts/memwho.mjs                       # heap per page/cache when over budget
# New or longer page: phone height, width and DOM size (needs playwright, PLAYWRIGHT_DIR=<project that has it>)
node scripts/handy.mjs http://127.0.0.1:3000 [/page …]        # exit 1 = over a limit
```

Limits on a phone (390 px wide): page ≤ 6,000 px high, ≤ 5,000 DOM elements, ≤ 600 KB HTML, never wider than the screen. Over the limit:
split with `PageTabs`, start tables with `DataTable first`, lists with `useFirstN`.

Running locally needs only `DATABASE_URL` (`?sslmode=disable` for a local Postgres). Check UI changes visually in
a browser, not just by type-checking.
