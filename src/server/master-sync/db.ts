export type Value = string | number | null;
export type Command = { sql: string; values: Value[] };
export const sql = (query: string, ...values: Value[]): Command => ({ sql: query, values });
export interface MasterDB {
  rows<T>(command: Command): Promise<T[]>;
  write(commands: Command[]): Promise<void>;
}
export function d1MasterDB(db: D1Database): MasterDB {
  const prepare = (cmd: Command) => db.prepare(cmd.sql).bind(...cmd.values);
  return {
    rows: async <T>(cmd: Command) => (await prepare(cmd).all<T>()).results,
    write: async (commands) => { if (commands.length) await db.batch(commands.map(prepare)); },
  };
}
