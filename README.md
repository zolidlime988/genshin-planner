# Resin Runway

Resin Runway is a React single-page application served by a Cloudflare Worker.

## Getting started

Use Node.js 26 and the Bun version pinned in `package.json`. On a fresh checkout, complete the [local D1 setup](#local-d1-and-provider-data) between these two commands.

```sh
bun install --frozen-lockfile
bun run dev
```

Bun runs the TypeScript seed and provider scripts directly. Vite, Vitest, Wrangler, and the Sites checks still use Node.js.

## Foundation

- `src/` contains the strict TypeScript client and Worker entrypoint.
- `src/worker.ts` owns `/api/*`; the initial `/api/health` endpoint is only a platform probe.
- `wrangler.jsonc` separates the local D1 identity from the production database in `env.production`. Both use Drizzle migrations from `./drizzle`.
- `worker/index.js`, `scripts/prepare-sites-build.mjs`, `.openai/hosting.json`, and `tests/sites-worker.test.mjs` remain the template-owned Sites handoff runtime.

## Local D1 and provider data

Copy `.dev.vars.example` to `.dev.vars` to use the development seed on loopback. The local profile is a regular user with a message preview. Use the CLI for local master sync. Keep `APP_ENV=production` and `DEV_USER_EMAIL` empty on deployed Workers.

For a Cloudflare Tunnel, set `APP_ORIGIN` in `.dev.vars` to the public HTTPS origin with no trailing slash. Vite allows that exact hostname. Preserve the public Host header and use [LINE Login](#line-accounts-and-daily-messages) through the tunnel. The local account remains loopback-only. If the tunnel URL changes, update both `APP_ORIGIN` and the registered LINE callback URL.

Leave the local database ID unchanged. Run `bun run db:migrate:local` and `bun run db:seed:local` for an empty local database. The seed includes Shenhe, Zhongli, Fischl, a queue, inventory, an owned Calamity Queller, requirement/source mappings, WL 0–11, and the V2 and archived V1 rate tables.

`bun run sync:providers --dry-run` validates the Lunaris manifest, stable and prerelease lists, progression details, material metadata, weapon aggregates, and released domain calendars without writing to D1.

Characters automatically checks Lunaris for new names and portraits when opened and periodically while visible. D1 shares successful checks for six hours and keeps the saved catalog if a check fails. New prereleases appear without a plan. The full sync below is still required to verify progression costs.

Planner manages the active queue, Wishlist and Done. Dashboard tasks and forecast dates use the same calendar with a 04:00 server reset. Checking runs spends today's planned Resin and starts a plan. Add actual drops to Inventory separately. Completing a plan copies the character and weapon targets to Current without spending inventory. Undo restores the earlier values, while Reopen keeps the achieved values. Apply the additive D1 migrations before running an updated app.

Weekly boss estimates count both owned and future talent drops from the same verified boss, assuming enough Dream Solvent for 1:1 swaps. Plans share stock in queue order and keep exact matches where possible. The calendar applies the weekly claim limit and shared discounts to the remaining shortage.

Use **Edit inventory** in Planner or Weekly Bosses, or **Edit all drops** from an Inventory card, to replace saved totals for one boss and preview coverage. This leaves weekly claims and Resin untouched. **Record weekly drops** still adds newly received quantities. Only **Confirm upgrade** in Use Materials deducts the displayed inputs for an upgrade. Undo restores the original drops. Dream Solvent itself is assumed available and isn't tracked.

In **Planner → Use Materials**, choose the character, talent or weapon progress you reached in game. Review the cost, including any lower tiers needed for 3:1 crafting. Earlier plans keep their reserved materials. **Confirm upgrade** deducts the ingredients and updates Current together. The target stays in place, even when you reach it. **Undo upgrade** restores the last spend and progress, including after a reload, until the next change to the planner revision. **Edit plan** remains available for corrections that should leave inventory alone.

Run `bun run sync:providers:local` to load the catalog and verified requirement mappings into the local `RESIN_DB`. This command needs no remote database ID. Add `--force` to reimport data when the provider's ETag is unchanged.

**Settings → Master data → Sync now** checks both Lunaris channels in a background workflow. Runs continue after leaving the page. Scheduled checks use the same importer every six hours at minute 17 UTC (01:17, 07:17, 13:17 and 19:17 in Bangkok). Vite dispatches these checks while the local dev server is running. After Worker deployment, Cloudflare Cron Triggers own the schedule; GitHub Actions remains manual-only.

Sync history records the trigger, start time, duration, status, versions, result and committed changes by category, with example names. An unchanged manifest skips catalog downloads once the snapshot uses the current progression rules. If Lunaris announces a patch before its catalogs are available, scheduled runs retry the catalog step. A failed import keeps the previous verified snapshot, inventory and plans. Removed prerelease entries are archived and unverified costs stay unavailable. CLI runs share this history, except read-only dry runs. Lightweight character discovery is independent.

**Weekly Bosses** uses the live [Lunaris monster catalog](https://lunaris.moe/monster/29170101). Master sync matches weekly talent materials to monster reward IDs, falling back to an exact challenge name when reward IDs are missing. Phases with the same name and icon share one claim. New encounters appear in **All bosses** even before a plan needs them. Incomplete matches are retried and retain any previously confirmed source. Sync also backfills original monster icons into R2. Bundled icons cover the first 15 bosses while older saves wait for their first sync.

When a character moves to the live catalog, the importer checks the live Lunaris material quantities by grade against the canonical progression tables. The optional genshin-db character lookup can lag behind a release. The Planner can use verified live costs even while that lookup is empty. Characters and Planner share historical debut patches through 7.3. For later characters, both discovery and full sync preserve the first observed live patch across updates.

## Production checklist

Production runs at [genshin-planner.chinonline.cc](https://genshin-planner.chinonline.cc). The `resin-runway` Worker uses the private `resin-runway-assets` bucket and the `resin-runway` D1 database. The production configuration also binds Images, the notification rate limiter and the Lunaris workflow, and installs both cron schedules.

1. Run the typecheck, lint, unit tests, build and Sites tests. Review pending migrations with `bunx wrangler d1 migrations list RESIN_DB --env production --remote`. Before a schema change, back up production and apply the reviewed migrations.
2. Publish with `bun run deploy:production`. This builds the production Vite server bundle and SPA together. Existing Worker secrets are retained. Keep LINE credentials and the admin identity in Worker secrets. Never upload the local environment file as a whole.
3. Check `/api/health`, confirm anonymous `/api/bootstrap` returns 401, and sign in with LINE. The registered Login callback is `https://genshin-planner.chinonline.cc/api/auth/callback`. The production P.A.I.M.O.N. webhook endpoint is `https://genshin-planner.chinonline.cc/api/line/webhook`. A channel has one delivery endpoint, so changing it directs new events away from the development tunnel.
4. Treat production as the source of truth after cutover. Do not rerun the development seed or replace production with another local snapshot. Browser sessions and OAuth login flows are intentionally environment-specific.

Local demo requirement mappings are explicitly marked `local-demo`. Production requires verified provider records.

### Drop Rate Master V2

[The master](src/domain/rates.ts) feeds both forecasts and the Bosses and Domains tables. No database refresh is required to switch versions. Artifacts and Domains of Blessing are excluded. The version selector keeps the original V1 capture available for comparison, including its inconsistent AR 40 weekly row.

- **Observed** covers the original domain and WL 0–8 boss samples plus the [Japanese wiki's WL 9 observations](https://wikiwiki.jp/genshinwiki/ゲームシステム/征討の花#b13c9fe2). Of 126 runs, 117 yielded three boss materials and nine yielded four. The estimator uses 387/126 materials and 1,039/126 sliver equivalents per 40 Resin. [Ley Lines](https://wikiwiki.jp/genshinwiki/地脈の花芽) at WL 9 cost 20 Resin and yield 60,000 Mora or 110,000–135,000 character XP. WL 10–11 remain inactive.
- **Reference** uses [weekly talent rewards by enemy level](https://genshin-impact.fandom.com/wiki/Loot_System/Material_Drop_Distribution#Weekly_Talent_Level-Up_Materials). The wiki supplies no sample count. [Trounce Domains](https://genshin-impact.fandom.com/wiki/Trounce_Domain) default to Lv. 70, 80 and 90 at AR 40, 45 and 50 respectively, with means of 1, 1.55 and 2.1 drops. Choose a lower unlocked level in Weekly Bosses or select Auto. [Andrius](https://genshin-impact.fandom.com/wiki/Andrius) follows WL 5–9 at Lv. 73, 84, 92, 94 and 104. The last two tiers average 2.4. Unavailable talent tiers block that estimate.
- **My drops** groups the account's recorded talent quantities by boss and the level saved at claim time. A claim with multiple items counts once. Older receipts without a level stay unclassified. Unrecorded and undone claims are excluded. These personal averages never change the forecast.

Confidence labels describe the evidence qualitatively. Observed rows below 300 samples and the less certain Lv. 104 reference are marked limited. Other rows are moderate. The original [Data Gathering archive](https://gensheets.co.uk/genshin-impact-drop-rates/) gives historical context and can differ from the supplied V1 capture. The code never pools these samples.

## Cloudflare runbook

### LINE accounts and daily messages

Use an HTTPS hostname with no trailing slash for `APP_ORIGIN`. Create and publish a LINE Login web channel, then register `<APP_ORIGIN>/api/auth/callback`. Set `LINE_LOGIN_CHANNEL_ID` and store `LINE_LOGIN_CHANNEL_SECRET` as a Worker secret. Only openid and profile scopes are required. Sessions last 30 days. The Worker stores a session hash and discards the provider tokens. Keep request URL logging disabled on the callback.

Keep LINE Login and the Messaging API channel under the **same LINE provider**. [LINE issues the same user ID](https://developers.line.biz/en/tips/2026/06/25/provider-design-basics/) to both channels. Leave the shared Login channel’s Linked LINE Official Account setting alone. Resin Runway authenticates without a bot prompt and uses signed Messaging API events to confirm friendship. Store `LINE_MESSAGING_ACCESS_TOKEN` and `LINE_MESSAGING_CHANNEL_SECRET` as secrets, then verify and enable the webhook at `<APP_ORIGIN>/api/line/webhook`. Enable redelivery. Allow public access to the login flow, webhook, and `/api/line/icons/` on the application origin. Keep the R2 bucket private. Published material PNGs are stored under `brief-icons/`. For a WebP original, the Worker tries the existing Enka PNG feed once per cached version. Unavailable icons are omitted.

Sign in first, then choose **Connect Official Account** in Settings. The Worker checks the bot identity and webhook configuration before showing the bot’s [add-friend link](https://developers.line.biz/en/docs/messaging-api/sharing-bot/). Add or unblock the bot with the same LINE account, then return to Settings or use **Check again**. If you were already friends before signing in or enabling the webhook, block and unblock once to generate a fresh [follow event](https://developers.line.biz/en/docs/messaging-api/receiving-messages/). Unfollow turns off daily delivery. Following again always requires a fresh opt-in after a block.

The card groups up to five tasks by character, prioritizing pending tasks and the task just changed. Its progress bars reflect the full Dashboard, including checked tasks. To load portrait thumbnails, LINE needs to reach `/api/line/portraits/` without a browser session. Each URL is signed for a specific cached PNG and expires after 48 hours. Original portraits stay behind login. The [Cloudflare Images binding](https://developers.cloudflare.com/images/optimization/binding/) converts WebP portraits to PNG on a cache miss. R2 stores the result under `brief-portraits/`. Check Images usage limits before deployment. If conversion is unavailable, the character name and status still appear.

In a one-to-one LINE chat, **Mark task done** records scheduled runs and **Undo task** removes that check. **Empty Resin** pauses today's remaining runs until the 04:00 reset or **Restore Resin**. While the chat is open, each task or Resin tap requests [LINE’s loading animation](https://developers.line.biz/en/docs/messaging-api/use-loading-indicator/). It disappears when the reply arrives or after 20 seconds. If the animation is unavailable, the action still runs. Each tap returns a refreshed card using the [LINE reply API](https://developers.line.biz/en/reference/messaging-api/#send-reply-message). **Mark plan as done** opens the Dashboard for review and explicit confirmation. Inventory drops are always entered separately.

The webhook verifies LINE’s signature and an action signature bound to the recipient, delivery mode, game day, planner revision and requested change. Task signatures also cover runs and cost. Repeated or stale actions cannot change the schedule. If a reply fails after a successful update, the change persists. Daily card actions require an opted-in friend. Test card actions require friendship and expire at the game day reset.

In **Settings → LINE Notifications**, **Test connection** checks whether the Official Account can [read your LINE profile](https://developers.line.biz/en/reference/messaging-api/#get-profile). It sends nothing and leaves friendship and consent unchanged. **Send test notification** pushes one labeled, interactive Morning Brief to the signed-in friend, even with daily messages off. Sending uses the channel's message quota and leaves scheduled deliveries alone. Tapping the task or Resin buttons updates the real Dashboard. The `LINE_TEST_LIMIT` binding [limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) test attempts to one per account per minute at each Cloudflare location. Check the chat to confirm receipt.

Set `ADMIN_ACCOUNT_IDENTIFIER=LINE` and store `ADMIN_ACCOUNT_ID` as the exact provider-scoped User ID, not the public username. No other provider or email is supported yet. Both values must match to view history and run Master sync. Admin status never grants access to another account's game data.

```sh
bun x --no-install wrangler d1 create resin-runway
# Set the real database ID in wrangler.jsonc and provision the configured R2 bucket.
bun x --no-install wrangler secret put LINE_LOGIN_CHANNEL_SECRET
bun x --no-install wrangler secret put LINE_MESSAGING_CHANNEL_SECRET
bun x --no-install wrangler secret put LINE_MESSAGING_ACCESS_TOKEN
bun x --no-install wrangler secret put ADMIN_ACCOUNT_ID
bun x --no-install wrangler d1 migrations apply RESIN_DB --remote
```

The five-minute cron dispatches up to 20 queued requests per tick. Large batches can arrive later than the selected time. Each local date gets one retry key. Transient errors retry within the day, up to four attempts. A quota or rate-limit response stops that day's attempts. Check remaining LINE quota before enabling broad use. Acceptance does not guarantee delivery. Unblocking requires fresh opt-in. The development clock does not send real messages.

### Legacy accounts and backups

Back up the database. Have the intended owner sign in with LINE once, leaving the destination unused. Verify their provider-scoped User ID independently. Run `bun run account:link --source <legacy-user-id> --line <LINE-user-id> --dry-run`. Review the counts, then replace `--dry-run` with `--apply`. The default database is local. Add `--remote` explicitly to operate on production. The command attaches the verified identity to the existing user's primary key, rejects existing activity, and requires a new sign-in. It never grants an admin role. If the destination is already in use, review a portable backup instead.

Settings exports a versioned JSON file. Treat it as private, especially if it contains an Enka UID. Restore accepts files up to 8 MiB and replaces game data after a revision-checked preview. Historical Enka imports cannot be applied again. Notification preferences and request status history are informational in the file. The destination keeps its own identity and subscription. Its next delivery follows the restored display timezone.

For the provider sync workflow, put `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `D1_DATABASE_ID` in the repository or GitHub Environment secrets used by the workflow. The API token needs D1 write access for that database.

For a fresh local database, apply the migrations and seed before syncing the provider catalog.

```sh
bun run db:migrate:local
bun run db:seed:local
bun run sync:providers --dry-run
bun run sync:providers:local
```

The seed includes the captured-rate rows. To inspect their SQL, run `bun run db:seed:rates:sql`.

When invoking Wrangler manually in a restricted shell, set `WRANGLER_LOG_PATH=/private/tmp/resin-wrangler-logs` or use a writable `XDG_STATE_HOME`. To review a deployment bundle locally, run `bun x --no-install wrangler deploy --dry-run`. Remote migrations and syncs require a separate, explicit action.

## Checks

Run `bun run typecheck`, `bun run lint`, `bun run test` (Vitest), `bun run build`, and `bun run test:sites`.


## Browsing characters

Select a card in **Characters** to open its illustrated material guide for level 90 and all three talents at level 10. Each guide uses the character’s own live or prerelease Lunaris version. It shows each material grade and keeps ascension drops separate from talent drops. EXP and the provider’s full-build Mora total appear together. Unavailable or provisional data is labeled. Master sync saves the guides for offline catalog reads. A newly discovered character can show published details before the next full sync.

Planner entries are opt-in. **Add character** adds only the selected character as a farming plan or a Wishlist entry. Viewing a guide or discovering a new character leaves the personal queue and inventory unchanged.
