import { getPlatformProxy } from "wrangler";
import { r2AssetStore } from "../src/server/assets/store";
import { syncCli } from "./master-sync-cli";

const flag = (argument: string, variable: string) => process.argv.includes(argument) || process.env[variable] === "true";
const local = flag("--local","SYNC_LOCAL");
const dryRun = flag("--dry-run","SYNC_DRY_RUN");
const target = local ? process.env.LOCAL_D1_DATABASE : process.env.D1_DATABASE_ID;
const persistTo = process.env.LOCAL_D1_PERSIST_TO;
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>> | null = null;
try {
  if (local && !dryRun) {
    proxy = await getPlatformProxy<Env>({ persist: persistTo ? { path: persistTo } : true });
  }
  const assets = proxy?.env.RESIN_ASSETS ? r2AssetStore(proxy.env.RESIN_ASSETS) : undefined;
  const result = await syncCli({
    local, dryRun, force: flag("--force","SYNC_FORCE"),
    ...(target ? { target } : {}), ...(persistTo ? { persistTo } : {}),
    ...(process.env.LUNARIS_MANIFEST_URL ? { url: process.env.LUNARIS_MANIFEST_URL } : {}),
  }, assets ? { assets } : {});
  console.log(JSON.stringify(result));
} catch (error) {
  console.error("Provider sync failed.", error instanceof Error ? error.message : "Unknown error");
  process.exitCode = 1;
} finally {
  await proxy?.dispose();
}
