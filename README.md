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
- `wrangler.jsonc` reserves the `RESIN_DB` D1 binding with a non-deployable placeholder ID until Task 3 provisions the database; its `migrations_dir` matches Drizzle Kit's `./drizzle` output.
- `worker/index.js`, `scripts/prepare-sites-build.mjs`, `.openai/hosting.json`, and `tests/sites-worker.test.mjs` remain the template-owned Sites handoff runtime.

## Local D1 and provider data

Copy `.dev.vars.example` to `.dev.vars` for the explicit development seed identity. `APP_ENV=development` is only for Miniflare/local runs; deployed configuration must remain `APP_ENV=production` and set Cloudflare Access `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, and `ACCESS_ALLOWED_EMAIL` as secrets. All API routes require Access except the intentionally public `/api/health` liveness probe.

After creating a D1 database, replace the placeholder `database_id` in `wrangler.jsonc`, then run `bun run db:migrate:local` and `bun run db:seed:local` for an empty local database. The seed includes Shenhe, Zhongli, Fischl, a queue, inventory, an owned Calamity Queller, requirement/source mappings, WL 0–11, and the immutable non-artifact/non-Blessing captured rate fixture.

`bun run sync:providers --dry-run` validates the Lunaris manifest, stable and prerelease lists, progression details, material metadata, weapon aggregates, and released domain calendars without writing to D1.

Characters automatically checks Lunaris for new names and portraits when opened and periodically while visible. D1 shares successful checks for six hours and keeps the saved catalog if a check fails. New prereleases appear without a plan. The full sync below is still required to verify progression costs.

Planner manages the active queue, Wishlist and Done. Dashboard tasks and forecast dates use the same calendar with a 04:00 server reset. Checking runs spends today's planned Resin and starts a plan. Add actual drops to Inventory separately. Completing a plan copies the character and weapon targets to Current without spending inventory. Undo restores the earlier values, while Reopen keeps the achieved values. Apply the additive D1 migrations before running an updated app.

Run `bun run sync:providers:local` to load the catalog and verified requirement mappings into the local `RESIN_DB`. This command needs no remote database ID. Add `--force` to reimport data when the provider's ETag is unchanged.

**Settings → Master data → Sync now** checks both Lunaris channels in a background workflow. Runs continue after leaving the page. Scheduled checks use the same importer every six hours at minute 17 UTC (01:17, 07:17, 13:17 and 19:17 in Bangkok). Vite dispatches these checks while the local dev server is running. After Worker deployment, Cloudflare Cron Triggers own the schedule; GitHub Actions remains manual-only.

Sync history records the trigger, start time, duration, status, versions, result and committed changes by category, with example names. An unchanged manifest skips catalog downloads. A failed import keeps the previous verified snapshot, inventory and plans. Removed prerelease entries are archived and unverified costs stay unavailable. CLI runs share this history, except read-only dry runs. Lightweight character discovery is independent.

## Production checklist

1. Create the D1 database, replace the placeholder binding ID in `wrangler.jsonc`, and apply migrations with `bun run db:migrate:local` first. Use the corresponding Wrangler `--remote` migration command only after reviewing its SQL.
2. Configure Cloudflare Access before deployment. Store `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, and `ACCESS_ALLOWED_EMAIL` as Wrangler secrets; keep `APP_ENV=production`. The Worker verifies the signed `Cf-Access-Jwt-Assertion` against the Access JWKS and additionally compares the email allow-list value. `/api/health` is the sole public liveness route.
3. Add GitHub repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `D1_DATABASE_ID`. The sync job promotes a snapshot after staging validation succeeds. On failure it records `last_error` and preserves the active snapshot.
4. Run `bun run sync:providers --dry-run` before enabling cloud sync. It performs provider reads only. This repository intentionally has no deployment script invocation in the checks.

Captured rates are immutable fixture-owned data, exclude artifacts and Blessing, and keep WL 9–11 inactive. Local demo requirement mappings are explicitly marked `local-demo`; production activation does not substitute those mappings for an unverified provider record.

## Cloudflare runbook

Create a Cloudflare Access self-hosted application for the production Worker hostname. Add an **Allow** policy for the exact personal email configured below, set its session policy as appropriate, and copy the application's Audience (AUD) tag plus the team domain. The Worker validates `Cf-Access-Jwt-Assertion` against `https://<team-domain>/cdn-cgi/access/certs`, with issuer and audience verification before the separate allowed-email check; it never trusts raw Access identity headers.

```sh
bun x --no-install wrangler d1 create resin-runway
# replace wrangler.jsonc d1_databases[0].database_id with the returned ID
bun x --no-install wrangler secret put ACCESS_TEAM_DOMAIN
bun x --no-install wrangler secret put ACCESS_AUD
bun x --no-install wrangler secret put ACCESS_ALLOWED_EMAIL
bun x --no-install wrangler d1 migrations apply RESIN_DB --remote
```

For the provider sync workflow, put `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `D1_DATABASE_ID` in the repository or GitHub Environment secrets used by the workflow. The API token needs D1 write access for that database. The workflow does not need Access secrets.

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
