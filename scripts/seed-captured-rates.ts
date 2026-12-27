import { readFileSync, writeFileSync } from "node:fs";

import { rateSeedSql } from "./generate-captured-rate-seed";

const file = new URL("./local-seed.sql", import.meta.url);
const original = readFileSync(file, "utf8");
const begin = "-- BEGIN GENERATED CAPTURED RATE ROWS";
const end = "-- END GENERATED CAPTURED RATE ROWS";
const generated = `${begin}\n${rateSeedSql()}\n${end}`;
const pattern = new RegExp(`${begin}[\\s\\S]*?${end}`);
writeFileSync(file, pattern.test(original) ? original.replace(pattern, generated) : `${original.trimEnd()}\n${generated}\n`);
