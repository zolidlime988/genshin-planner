import { CAPTURED_RATE_MASTER_V1 } from "../src/domain/rates";

const quote = (value: string): string => `'${value.replaceAll("'", "''")}'`;
const rows = (["domainMastery", "domainForgery", "eliteBoss", "weeklyBoss"] as const).flatMap((family) => CAPTURED_RATE_MASTER_V1[family].map((row) => ({ family, key: "difficulty" in row ? String(row.difficulty) : "worldLevel" in row ? String(row.worldLevel) : String(row.adventureRank), payload: JSON.stringify(row) })));
for (const row of rows) {
  const id = `captured-v1-${row.family}-${row.key}`;
  console.log(`INSERT INTO captured_rates (id,set_id,family,key,payload) VALUES (${quote(id)},'captured-v1',${quote(row.family)},${quote(row.key)},${quote(row.payload)}) ON CONFLICT(set_id,family,key) DO UPDATE SET payload=excluded.payload;`);
}
