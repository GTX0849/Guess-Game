// Database access. On Vercel this uses Neon Postgres (DATABASE_URL, added when you
// connect a Neon database to the project). Locally, with no DATABASE_URL, it uses an
// embedded Postgres (PGlite) stored in .data/ so the app runs without any setup.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS teams (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     color TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS people (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     mime TEXT NOT NULL,
     image TEXT NOT NULL,
     used BOOLEAN NOT NULL DEFAULT false,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS scores (
     id TEXT PRIMARY KEY,
     team_id TEXT NOT NULL,
     game TEXT NOT NULL,
     round INTEGER NOT NULL,
     points INTEGER NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS scores_game_idx ON scores (game, round)`,
  `CREATE TABLE IF NOT EXISTS kv (
     key TEXT PRIMARY KEY,
     value JSONB NOT NULL
   )`,
];

let ready;

async function connect() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  let run;
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    run = (text, params = []) => sql.query(text, params);
  } else {
    if (process.env.VERCEL) throw new Error("No database connected. Add a Neon database to this Vercel project.");
    const { PGlite } = await import("@electric-sql/pglite");
    const { mkdirSync } = await import("node:fs");
    const dir = process.env.LOCAL_DB_DIR || "./.data/pg";
    mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir);
    run = async (text, params = []) => (await db.query(text, params)).rows;
  }
  for (const stmt of SCHEMA) await run(stmt);
  return run;
}

/** Run one SQL statement with $1, $2… placeholders. Returns the result rows. */
export async function query(text, params) {
  ready ||= connect().catch((e) => {
    ready = undefined; // let the next request try again
    throw e;
  });
  const run = await ready;
  return run(text, params);
}

export async function getKV(key, fallback) {
  const rows = await query("SELECT value FROM kv WHERE key = $1", [key]);
  return rows.length ? rows[0].value : fallback;
}

export async function setKV(key, value) {
  await query(
    "INSERT INTO kv (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [key, JSON.stringify(value)],
  );
}

export async function delKV(key) {
  await query("DELETE FROM kv WHERE key = $1", [key]);
}
