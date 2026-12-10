import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDatabase } from './client.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function runMigrations() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required to run migrations');
  }

  const migrationsFolder = resolve(__dirname, '../drizzle');
  const conn = createDatabase(databaseUrl);

  try {
    console.log(`[db:migrate] Applying migrations from ${migrationsFolder}...`);
    await migrate(conn.db, { migrationsFolder });
    console.log('[db:migrate] Migrations applied successfully.');
  } finally {
    await conn.close();
  }
}

runMigrations().catch((err) => {
  console.error('[db:migrate] Migration failed:', err);
  process.exit(1);
});
