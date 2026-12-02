import { Pool, type QueryResultRow } from "pg";

// One pool per server process (reused across hot reloads in dev).
const globalForPool = globalThis as unknown as { pramaanPool?: Pool };

export const pool =
  globalForPool.pramaanPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL ?? "postgres://localhost/pramaan",
    max: 5,
  });
if (process.env.NODE_ENV !== "production") globalForPool.pramaanPool = pool;

export async function q<T extends QueryResultRow>(sql: string, params: unknown[] = []) {
  const res = await pool.query<T>(sql, params);
  return res.rows;
}

export type Business = { id: string; slug: string; name: string; about: string; handoff: string };

export async function businessBySlug(slug: string) {
  const [b] = await q<Business>("select id, slug, name, about, handoff from businesses where slug = $1", [slug]);
  return b ?? null;
}
