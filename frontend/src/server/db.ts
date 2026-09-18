import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import postgres from "postgres";

export const root = resolve(process.cwd(), "..");
if (!process.env.VERCEL && existsSync(resolve(root, ".env"))) process.loadEnvFile(resolve(root, ".env"));
const url = process.env.SO_DATABASE_URL ?? "sqlite:///data/silent_orchestra.db";
const pg = /^postgres(ql)?(\+psycopg2)?:\/\//.test(url)
  ? postgres(url.replace("+psycopg2:", ":"), { prepare: false, idle_timeout: 20 })
  : null;
let sqlite: DatabaseSync;
let ready: Promise<unknown> | undefined;
const schema = (file: string) => readFileSync(resolve(process.cwd(), "src/server", file), "utf8");

async function initialize() {
  if (pg) {
    await pg.begin(async (sql) => {
      await sql`select pg_advisory_xact_lock(735921)`;
      await sql.unsafe(schema("postgres.sql")).simple();
      await ensureDemo(new DB(sql));
    });
    return;
  }
  if (process.env.VERCEL || !url.startsWith("sqlite:///")) throw Error("Configure SO_DATABASE_URL");
  const path = resolve(root, url.slice("sqlite:///".length));
  mkdirSync(dirname(path), { recursive: true });
  sqlite = new DatabaseSync(path, { timeout: 5000 });
  sqlite.exec(schema("sqlite.sql").replace(/CREATE (TABLE|INDEX|VIEW) /g, "CREATE $1 IF NOT EXISTS "));
  sqlite.exec(schema("guards.sql"));
  await ensureDemo(new DB());
}

type Value = string | number | boolean | null | object;
export type Row = Record<string, any>;
export class DB {
  constructor(private sql?: postgres.TransactionSql) {}
  async all(query: string, ...params: Value[]): Promise<Row[]> {
    if (this.sql) {
      const args = params.map((v) =>
        v !== null && typeof v === "object" ? this.sql!.json(v as postgres.JSONValue) : v,
      );
      let i = 0;
      return await this.sql.unsafe(
        query.replace(/\?/g, () => "$" + ++i),
        args,
      );
    }
    const args = params.map((v) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v));
    const rows: Row[] = sqlite
      .prepare(query)
      .all(...args.map((v) => (typeof v === "boolean" ? Number(v) : v)));
    for (const row of rows) {
      for (const key of ["parameters", "gesture_embedding"]) if (key in row) row[key] = JSON.parse(row[key]);
      for (const key of ["auto_execute", "frame_stored"]) if (key in row) row[key] = Boolean(row[key]);
      for (const key in row) if (key.endsWith("_at") && row[key]) row[key] = row[key].replace(" ", "T") + "Z";
    }
    return rows;
  }
  async one(query: string, ...params: Value[]): Promise<Row | null> {
    return (await this.all(query, ...params))[0] ?? null;
  }
  async required(query: string, ...params: Value[]) {
    const row = await this.one(query, ...params);
    if (!row) throw Error("Expected database row");
    return row;
  }
  // Only server-defined columns are passed here.
  save(table: string, fields: Row, id?: string) {
    const keys = Object.keys(fields);
    if (id)
      return this.required(
        `UPDATE ${table} SET ${keys.map((k) => k + "=?")} WHERE id=? RETURNING *`,
        ...Object.values(fields),
        id,
      );
    return this.required(
      `INSERT INTO ${table}(id,${keys}) VALUES(?,${keys.map(() => "?")}) RETURNING *`,
      crypto.randomUUID(),
      ...Object.values(fields),
    );
  }
}

export const stamp = (ms = Date.now()) =>
  pg ? new Date(ms).toISOString() : new Date(ms).toISOString().replace("T", " ").replace("Z", "000");
export const demoId = "demo-user";
export async function ensureDemo(db: DB) {
  await db.all(
    "INSERT INTO users(id,name,created_at) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING",
    demoId,
    "수영",
    stamp(),
  );
}
let queue = Promise.resolve();
export async function transaction(work: (db: DB) => Promise<unknown>) {
  await (ready ??= initialize().catch((e) => {
    ready = undefined;
    throw e;
  }));
  if (pg)
    return pg.begin(async (sql) => {
      await sql`select pg_advisory_xact_lock(735921)`;
      return await work(new DB(sql));
    });
  // Serialize async handlers sharing a single SQLite connection.
  const result = queue.then(async () => {
    sqlite.exec("BEGIN IMMEDIATE");
    try {
      const data = await work(new DB());
      sqlite.exec("COMMIT");
      return data;
    } catch (e) {
      sqlite.exec("ROLLBACK");
      throw e;
    }
  });
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}
