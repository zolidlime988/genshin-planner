# Resin Runway

Resin Runway is a React single-page application served by a Cloudflare Worker.

## Foundation

- `src/` contains the strict TypeScript client and Worker entrypoint.
- `src/worker.ts` owns `/api/*`; the initial `/api/health` endpoint is only a platform probe.
- `wrangler.jsonc` reserves the `RESIN_DB` D1 binding with a non-deployable placeholder ID until Task 3 provisions the database; its `migrations_dir` matches Drizzle Kit's `./drizzle` output.
- `worker/index.js`, `scripts/prepare-sites-build.mjs`, `.openai/hosting.json`, and `tests/sites-worker.test.mjs` remain the template-owned Sites handoff runtime.

## Local D1 and provider data

Copy `.dev.vars.example` to `.dev.vars` for the explicit development seed identity. `APP_ENV=development` is only for Miniflare/local runs; deployed configuration must remain `APP_ENV=production` and set Cloudflare Access `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, and `ACCESS_ALLOWED_EMAIL` as secrets. All API routes require Access except the intentionally public `/api/health` liveness probe.

After creating a D1 database, replace the placeholder `database_id` in `wrangler.jsonc`, then run `npm run db:migrate:local` and `npm run db:seed:local` for an empty local database. The seed includes Shenhe, Zhongli, Fischl, a queue, inventory, an owned Calamity Queller, requirement/source mappings, WL 0–11, and the immutable non-artifact/non-Blessing captured rate fixture.

`npm run sync:providers -- --dry-run` fetches and validates the Lunaris manifest, stable/prerelease lists, progression details, material metadata, weapon aggregates, and released domain calendars without a write. Run `npm run sync:providers:local` to hydrate the complete catalog plus every verified released requirement/source mapping into the local `RESIN_DB`; add `-- --force` when you intentionally need to bypass unchanged ETag validators. It never writes to remote D1 and does not require `D1_DATABASE_ID`. The scheduled workflow runs every six hours and needs repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `D1_DATABASE_ID`. It reads ETag/Last-Modified from D1, stages all rows, promotes stable numeric IDs without replacing plan foreign keys, archives removed prerelease rows, and leaves the active snapshot intact on failure. A detail, aggregate, material, or genshin-db enrichment failure remains catalog-searchable with a placeholder badge; it never creates an active estimable requirement set.

## Production checklist

1. Create the D1 database, replace the placeholder binding ID in `wrangler.jsonc`, and apply migrations with `npm run db:migrate:local` first. Use the corresponding Wrangler `--remote` migration command only after reviewing its SQL.
2. Configure Cloudflare Access before deployment. Store `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, and `ACCESS_ALLOWED_EMAIL` as Wrangler secrets; keep `APP_ENV=production`. The Worker verifies the signed `Cf-Access-Jwt-Assertion` against the Access JWKS and additionally compares the email allow-list value. `/api/health` is the sole public liveness route.
3. Add GitHub repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `D1_DATABASE_ID`. The scheduled job only promotes after staging validation; an importer failure records `last_error` and preserves the active snapshot.
4. Run `npm run sync:providers -- --dry-run` before enabling cloud sync. It performs provider reads only. This repository intentionally has no deployment script invocation in the checks.

Captured rates are immutable fixture-owned data, exclude artifacts and Blessing, and keep WL 9–11 inactive. Local demo requirement mappings are explicitly marked `local-demo`; production activation does not substitute those mappings for an unverified provider record.

## Cloudflare runbook

Create a Cloudflare Access self-hosted application for the production Worker hostname. Add an **Allow** policy for the exact personal email configured below, set its session policy as appropriate, and copy the application's Audience (AUD) tag plus the team domain. The Worker validates `Cf-Access-Jwt-Assertion` against `https://<team-domain>/cdn-cgi/access/certs`, with issuer and audience verification before the separate allowed-email check; it never trusts raw Access identity headers.

```sh
wrangler d1 create resin-runway
# replace wrangler.jsonc d1_databases[0].database_id with the returned ID
wrangler secret put ACCESS_TEAM_DOMAIN
wrangler secret put ACCESS_AUD
wrangler secret put ACCESS_ALLOWED_EMAIL
wrangler d1 migrations apply RESIN_DB --remote
```

For the scheduled GitHub workflow, put `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `D1_DATABASE_ID` in the repository or GitHub Environment secrets used by the workflow. The API token needs D1 write access for that database. The workflow does not need Access secrets.

For a clean local database, run the generated full captured-rate payload before the final seed (the normal seed script already performs both steps):

```sh
npm run db:migrate:local
npm run db:seed:rates:sql > /private/tmp/resin-captured-rates.sql
npm run db:seed:local
npm run sync:providers -- --dry-run
npm run sync:providers:local
```

All Wrangler commands in `package.json` set `WRANGLER_LOG_PATH=/private/tmp/resin-wrangler-logs`; if invoking Wrangler manually in a restricted shell, set that variable too (or an equivalent writable `XDG_STATE_HOME`) to avoid the macOS Preferences log path. A deploy review can be built with `wrangler deploy --dry-run`; this project runbook intentionally does **not** execute deployment, commits, or cloud writes beyond an explicitly chosen remote migration/sync.

## Checks

Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:sites`. Wrangler-backed scripts set `WRANGLER_LOG_PATH=/private/tmp/resin-wrangler-logs` so sandboxed local runs do not need to write to the macOS preferences directory.
