import { readFileSync, writeFileSync } from "node:fs";

import { CAPTURED_RATE_MASTER_V1 } from "../src/domain/rates";

const file = new URL("./local-seed.sql", import.meta.url);
const original = readFileSync(file, "utf8");
const begin = "-- BEGIN GENERATED CAPTURED RATE ROWS";
const end = "-- END GENERATED CAPTURED RATE ROWS";
const quote = (value: string): string => `'${value.replaceAll("'", "''")}'`;
const rows = [
  ...CAPTURED_RATE_MASTER_V1.domainMastery.map((row) => ["domainMastery", String(row.difficulty), row] as const),
  ...CAPTURED_RATE_MASTER_V1.domainForgery.map((row) => ["domainForgery", String(row.difficulty), row] as const),
  ...CAPTURED_RATE_MASTER_V1.eliteBoss.map((row) => ["eliteBoss", String(row.worldLevel), row] as const),
  ...CAPTURED_RATE_MASTER_V1.weeklyBoss.map((row) => ["weeklyBoss", String(row.adventureRank), row] as const),
];
const generated = `${begin}\n${rows.map(([family, key, row]) => `INSERT INTO captured_rates (id,set_id,family,key,payload) VALUES (${quote(`captured-v1-${family}-${key}`)},'captured-v1',${quote(family)},${quote(key)},${quote(JSON.stringify(row))}) ON CONFLICT(set_id,family,key) DO UPDATE SET payload=excluded.payload;`).join("\n")}\n${end}`;
const pattern = new RegExp(`${begin}[\\s\\S]*?${end}`);
writeFileSync(file, pattern.test(original) ? original.replace(pattern, generated) : `${original.trimEnd()}\n${generated}\n`);
