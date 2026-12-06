import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { legacyLink } from "../src/server/db/legacy-link";

const { values } = parseArgs({
  options: {
    source: { type: "string" },
    line: { type: "string" },
    remote: { type: "boolean" },
    apply: { type: "boolean" },
    "dry-run": { type: "boolean" },
  },
});
if (!values.source || !values.line || (values.apply && values["dry-run"]))
  throw new Error("Use --source <legacy key> --line <verified LINE User ID> [--remote] [--dry-run | --apply]");
const command = legacyLink(values.source, values.line, !!values.apply);
const raw = execFileSync(
  "bun",
  [
    "x",
    "--no-install",
    "wrangler",
    "d1",
    "execute",
    "RESIN_DB",
    values.remote ? "--remote" : "--local",
    "--json",
    "--command",
    command,
  ],
  { encoding: "utf8" },
);
const result = (JSON.parse(raw) as { results: unknown[] }[])[0]?.results[0];
if (!result) throw new Error("Refused. Check the source and sign in once with a fresh, unused LINE account.");
console.log(values.apply ? "Linked. Sign in again." : "Dry run only.", result);
