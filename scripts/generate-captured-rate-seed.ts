import { rateSets } from "../src/domain/rate-sets";
import { WORLD_LEVEL_MASTER_V2 } from "../src/domain/rates";

const quote = (value: string): string => `'${value.replaceAll("'", "''")}'`;

export function rateSeedSql() {
  const statements = rateSets.flatMap((set) => {
    const id = `captured-${set.version}`;
    const payload = JSON.stringify({
      kind: set.version === "v1" ? "CAPTURED_RATE_MASTER_V1" : "DROP_RATE_MASTER_V2",
      artifactsExcluded: true, blessingExcluded: true,
    });
    return [
      `INSERT OR IGNORE INTO captured_rate_sets (id,version,source,payload,immutable,captured_at) VALUES (${quote(id)},${quote(set.version)},${quote(set.source)},${quote(payload)},1,${quote(set.capturedAt)});`,
      ...set.rows.map(({ family, key, payload }) =>
        `INSERT INTO captured_rates (id,set_id,family,key,payload) VALUES (${quote(`${id}-${family}-${key}`)},${quote(id)},${quote(family)},${quote(key)},${quote(payload)}) ON CONFLICT(set_id,family,key) DO UPDATE SET payload=excluded.payload;`),
    ];
  });
  const levels = WORLD_LEVEL_MASTER_V2.map(({ worldLevel, active }) => `(${worldLevel},${Number(active)},'captured-v2')`);
  statements.push(`INSERT INTO world_levels (world_level,active,source_stamp) VALUES ${levels.join(",")} ON CONFLICT(world_level) DO UPDATE SET active=excluded.active,source_stamp=excluded.source_stamp;`);
  return statements.join("\n");
}

if (import.meta.main) console.log(rateSeedSql());
