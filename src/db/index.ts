import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  __twiggyPool?: Pool;
};

function createPool(): Pool {
  const connectionString =
    process.env.DATABASE_URL ??
    "postgresql://postgres:postgres@localhost:5432/twiggy_genie";

  const isLocal =
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1");

  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });
}

export const pool = globalForDb.__twiggyPool ?? createPool();
if (process.env.NODE_ENV !== "production") {
  globalForDb.__twiggyPool = pool;
}

export const db = drizzle(pool, { schema });
export type Database = typeof db;
