import { syncCli } from "./master-sync-cli";

const flag = (argument: string, variable: string) => process.argv.includes(argument) || process.env[variable] === "true";
const local = flag("--local","SYNC_LOCAL");
const target = local ? process.env.LOCAL_D1_DATABASE : process.env.D1_DATABASE_ID;
try {
  const result = await syncCli({ local, dryRun: flag("--dry-run","SYNC_DRY_RUN"), force: flag("--force","SYNC_FORCE"),
    ...(target ? { target } : {}), ...(process.env.LOCAL_D1_PERSIST_TO ? { persistTo: process.env.LOCAL_D1_PERSIST_TO } : {}),
    ...(process.env.LUNARIS_MANIFEST_URL ? { url: process.env.LUNARIS_MANIFEST_URL } : {}) });
  console.log(JSON.stringify(result));
} catch (error) {
  console.error("Provider sync failed.", error instanceof Error ? error.message : "Unknown error");
  process.exitCode = 1;
}
